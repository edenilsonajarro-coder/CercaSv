create or replace function public.cercasv_transition_courier_work_session(
  p_action text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_session public.courier_work_sessions%rowtype;
  v_now timestamptz := now();
  v_reason text := nullif(trim(coalesce(p_reason,'')),'');
  v_active_assignments integer := 0;
begin
  perform public.cercasv_require_active_account();
  if not exists(select 1 from public.perfiles p where p.id=v_uid and 'repartidor'=any(coalesce(p.roles,array[]::text[]))) then
    raise exception 'Esta función solo está disponible para repartidores.';
  end if;
  if p_action not in ('pause','resume','end') then raise exception 'Acción no válida.'; end if;
  if p_action in ('pause','end') and v_reason is null then raise exception 'Debes indicar un motivo.'; end if;
  select * into v_session from public.courier_work_sessions where courier_id=v_uid and ended_at is null for update;
  if not found then raise exception 'No hay una jornada abierta.'; end if;
  if p_action='pause' then
    if v_session.status <> 'active' then raise exception 'La jornada no está activa.'; end if;
    update public.courier_work_sessions set status='paused',
      total_active_seconds=total_active_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint),
      state_changed_at=v_now,last_reason=v_reason,updated_at=v_now where id=v_session.id returning * into v_session;
    insert into public.courier_work_events(session_id,courier_id,event_type,reason) values(v_session.id,v_uid,'paused',v_reason);
    update public.courier_presence set is_online=true,is_available=false,updated_at=v_now,last_seen=v_now where user_id=v_uid;
  elsif p_action='resume' then
    if v_session.status <> 'paused' then raise exception 'La jornada no está en pausa.'; end if;
    update public.courier_work_sessions set status='active',
      total_pause_seconds=total_pause_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint),
      state_changed_at=v_now,last_reason=null,updated_at=v_now where id=v_session.id returning * into v_session;
    insert into public.courier_work_events(session_id,courier_id,event_type) values(v_session.id,v_uid,'resumed');
    update public.courier_presence set is_online=true,is_available=true,updated_at=v_now,last_seen=v_now where user_id=v_uid;
  else
    select count(*) into v_active_assignments from public.delivery_assignments
    where courier_id=v_uid and status in ('assigned','accepted','picked_up');
    if v_active_assignments>0 then
      raise exception 'No puedes finalizar la jornada mientras tengas entregas pendientes. Resuelve o transfiere tus asignaciones primero.';
    end if;
    if v_session.status='active' then
      update public.courier_work_sessions set total_active_seconds=total_active_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint) where id=v_session.id;
    elsif v_session.status='paused' then
      update public.courier_work_sessions set total_pause_seconds=total_pause_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint) where id=v_session.id;
    end if;
    update public.courier_work_sessions set status='ended',ended_at=v_now,state_changed_at=v_now,last_reason=v_reason,updated_at=v_now where id=v_session.id returning * into v_session;
    insert into public.courier_work_events(session_id,courier_id,event_type,reason) values(v_session.id,v_uid,'ended',v_reason);
    update public.courier_presence set is_online=false,is_available=false,updated_at=v_now,last_seen=v_now where user_id=v_uid;
  end if;
  return jsonb_build_object('session_id',v_session.id,'status',v_session.status,'started_at',v_session.started_at,'ended_at',v_session.ended_at,'state_changed_at',v_session.state_changed_at,'total_active_seconds',v_session.total_active_seconds,'total_pause_seconds',v_session.total_pause_seconds,'last_reason',v_session.last_reason);
end;
$function$;

create or replace function public.cercasv_update_delivery_assignment(
  p_assignment_id uuid,p_new_status text,p_notes text default null,p_confirmation_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_assignment public.delivery_assignments%rowtype;
  v_order public.pedidos%rowtype;
  v_allowed boolean := false;
  v_code text;
  v_failed_attempts integer;
  v_locked_until timestamptz;
  v_mode text;
  v_fleet_size integer := 0;
begin
  perform public.cercasv_require_active_account();
  select * into v_assignment from public.delivery_assignments where id=p_assignment_id for update;
  if not found or v_assignment.courier_id<>auth.uid() then raise exception 'Reparto no encontrado o no asignado a tu cuenta'; end if;
  select * into v_order from public.pedidos where id=v_assignment.order_id and negocio_id=v_assignment.business_id for update;
  if not found then raise exception 'No se encontró el pedido asociado'; end if;
  if p_new_status='accepted' then
    v_allowed:=v_assignment.status='assigned' and v_order.metodo_entrega='delivery' and v_order.estado in ('aceptado','preparando','listo_recoger','en_camino');
  elsif p_new_status='rejected' then
    v_allowed:=v_assignment.status in ('assigned','accepted') and v_order.metodo_entrega='delivery' and v_order.estado in ('preparando','listo_recoger','en_camino');
    if v_allowed then
      select b.delivery_dispatch_mode into v_mode from public.negocios b where b.id=v_assignment.business_id;
      select count(distinct p.id)::integer into v_fleet_size
      from public.perfiles p
      left join lateral(select r.status from public.rider_applications r where r.user_id=p.id order by r.updated_at desc limit 1) ra on true
      where (
        (((ra.status='approved' and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
          or (p.id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid and p.rol='admin' and 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
          and v_mode in ('open','mixed'))
        or (not (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
          and exists(select 1 from public.business_memberships bm where bm.business_id=v_assignment.business_id and bm.user_id=p.id and bm.active=true and bm.role='courier')
          and v_mode in ('team','mixed'))
      );
      if v_fleet_size<=1 then raise exception 'Eres el único repartidor de esta flota. No puedes rechazar el pedido; si existe un problema, reporta una incidencia para que administración intervenga.'; end if;
    end if;
  elsif p_new_status='picked_up' then
    v_allowed:=v_assignment.status='accepted' and v_order.metodo_entrega='delivery' and v_order.estado='listo_recoger';
  elsif p_new_status='delivered' then
    v_allowed:=v_assignment.status='picked_up' and v_order.metodo_entrega='delivery' and v_order.estado='en_camino';
  elsif p_new_status='incident' then
    v_allowed:=v_assignment.status in ('assigned','accepted','picked_up');
  end if;
  if not v_allowed then raise exception 'No puedes realizar ese cambio desde el estado actual'; end if;
  if p_new_status in ('rejected','incident') and nullif(trim(coalesce(p_notes,'')),'') is null then raise exception 'Debes indicar el motivo'; end if;
  if p_notes is not null and length(trim(p_notes))>1000 then raise exception 'La nota no puede superar 1000 caracteres'; end if;
  if p_new_status='delivered' then
    select code,failed_attempts,locked_until into v_code,v_failed_attempts,v_locked_until
    from public.delivery_confirmation_codes where order_id=v_order.id and buyer_id=v_order.comprador_id and confirmed_at is null for update;
    if v_code is null then return false; end if;
    if v_locked_until is not null and v_locked_until>now() then return false; end if;
    if nullif(trim(p_confirmation_code),'') is null or trim(p_confirmation_code) !~ '^[0-9]{6}$' or trim(p_confirmation_code)<>v_code then
      update public.delivery_confirmation_codes set failed_attempts=failed_attempts+1,
        locked_until=case when failed_attempts+1>=5 then now()+interval '15 minutes' else null end where order_id=v_order.id;
      return false;
    end if;
    update public.delivery_confirmation_codes set confirmed_at=now(),failed_attempts=0,locked_until=null
    where order_id=v_order.id and confirmed_at is null;
  end if;
  update public.delivery_assignments set status=p_new_status,notes=coalesce(nullif(trim(p_notes),''),notes),updated_at=now() where id=p_assignment_id;
  if p_new_status='picked_up' then
    update public.pedidos set estado='en_camino',actualizado_en=now() where id=v_order.id and estado='listo_recoger';
  elsif p_new_status='delivered' then
    update public.pedidos set estado='entregado',actualizado_en=now() where id=v_order.id and estado='en_camino';
  end if;
  insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
  values(v_assignment.business_id,auth.uid(),'delivery_assignment_'||p_new_status,'delivery_assignment',p_assignment_id::text,
    jsonb_build_object('order_id',v_assignment.order_id,'notes',nullif(trim(p_notes),''),'confirmation_validated',p_new_status='delivered'));
  return true;
end;
$function$;

create or replace function public.cercasv_set_order_tracking(
  p_order_id uuid,p_tracking_type text,p_action text default 'update',
  p_latitude double precision default null,p_longitude double precision default null,p_accuracy_m double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pedidos%rowtype;
  v_rows integer := 0;
begin
  perform public.cercasv_require_active_account();
  if p_tracking_type not in ('delivery','pickup') then raise exception 'Tipo de seguimiento no válido'; end if;
  if p_action not in ('update','arrived','stop') then raise exception 'Acción de seguimiento no válida'; end if;
  select * into v_order from public.pedidos where id=p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if p_action='stop' then
    update public.order_tracking set status='ended',latitude=null,longitude=null,accuracy_m=null,
      ended_at=pg_catalog.now(),updated_at=pg_catalog.now(),expires_at=pg_catalog.now()
    where order_id=p_order_id and actor_id=auth.uid() and tracking_type=p_tracking_type and status='active';
    return pg_catalog.jsonb_build_object('status','ended','order_id',p_order_id);
  end if;
  if p_tracking_type='delivery' then
    if v_order.metodo_entrega<>'delivery' or v_order.estado<>'en_camino'
      or not exists(select 1 from public.delivery_assignments da where da.order_id=p_order_id and da.courier_id=auth.uid() and da.status='picked_up') then
      raise exception 'Solo el repartidor asignado con el pedido en camino puede compartir su ubicación';
    end if;
  else
    if v_order.comprador_id<>auth.uid() or v_order.metodo_entrega<>'recogida' or v_order.estado<>'listo_recoger' then
      raise exception 'Solo el comprador puede compartir su ubicación cuando el pedido está listo para recoger';
    end if;
  end if;
  if p_action='arrived' then
    if p_tracking_type<>'pickup' then raise exception 'La confirmación de llegada solo aplica a recogidas en tienda'; end if;
    update public.order_tracking set status='arrived',latitude=null,longitude=null,accuracy_m=null,
      ended_at=pg_catalog.now(),updated_at=pg_catalog.now(),expires_at=pg_catalog.now()
    where order_id=p_order_id and actor_id=auth.uid() and tracking_type='pickup' and status='active';
    if not found then raise exception 'No hay un seguimiento activo para confirmar llegada'; end if;
    return pg_catalog.jsonb_build_object('status','arrived','order_id',p_order_id);
  end if;
  if p_latitude is null or p_longitude is null or p_latitude < -90 or p_latitude > 90 or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Coordenadas GPS no válidas';
  end if;
  if p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 10000) then raise exception 'Precisión GPS no válida'; end if;
  insert into public.order_tracking(order_id,tracking_type,actor_id,latitude,longitude,accuracy_m,status,started_at,updated_at,expires_at,ended_at)
  values(p_order_id,p_tracking_type,auth.uid(),p_latitude,p_longitude,p_accuracy_m,'active',pg_catalog.now(),pg_catalog.now(),pg_catalog.now()+interval '2 minutes',null)
  on conflict(order_id) do update
  set tracking_type=excluded.tracking_type,actor_id=excluded.actor_id,latitude=excluded.latitude,longitude=excluded.longitude,
      accuracy_m=excluded.accuracy_m,status='active',
      started_at=case when public.order_tracking.status in ('ended','arrived') or public.order_tracking.expires_at<=pg_catalog.now()
        then pg_catalog.now() else public.order_tracking.started_at end,
      updated_at=pg_catalog.now(),expires_at=pg_catalog.now()+interval '2 minutes',ended_at=null
  where public.order_tracking.tracking_type=excluded.tracking_type
    and (public.order_tracking.actor_id=auth.uid() or public.order_tracking.status<>'active' or public.order_tracking.expires_at<=pg_catalog.now());
  get diagnostics v_rows=row_count;
  if v_rows=0 then raise exception 'Este pedido ya tiene un seguimiento activo desde otro dispositivo'; end if;
  return pg_catalog.jsonb_build_object('status','active','order_id',p_order_id,'expires_at',pg_catalog.now()+interval '2 minutes');
end;
$function$;