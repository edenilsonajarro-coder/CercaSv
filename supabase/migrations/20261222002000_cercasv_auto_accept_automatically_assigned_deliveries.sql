-- Auto-accept only assignments created by the automatic courier selection flow.
-- Manual seller-selected assignments keep the existing explicit courier acceptance.

create or replace function public.cercasv_auto_assign_delivery(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_order public.pedidos%rowtype;
 v_mode text;
 v_candidate record;
 v_assignment uuid;
 v_fleet text;
begin
 if auth.uid() is null then
  raise exception 'Debes iniciar sesión';
 end if;

 select * into v_order
 from public.pedidos
 where id=p_order_id
 for update;

 if not found or not public.cercasv_has_business_role(
  v_order.negocio_id,array['owner','admin','operator','orders']
 ) then
  raise exception 'Pedido no encontrado o no tienes permiso para asignarlo';
 end if;

 if v_order.metodo_entrega<>'delivery' or v_order.estado not in ('preparando','en_camino') then
  raise exception 'Solo puedes asignar pedidos a domicilio en preparación o en camino';
 end if;

 if exists(select 1 from public.delivery_assignments da
  where da.order_id=p_order_id and da.status in ('assigned','accepted','picked_up','incident')) then
  raise exception 'Este pedido ya tiene un repartidor asignado';
 end if;

 select delivery_dispatch_mode into v_mode
 from public.negocios where id=v_order.negocio_id;
 if v_mode is null then raise exception 'No se encontró la configuración de reparto del negocio'; end if;

 for v_candidate in
  select cp.user_id,
   case when (
    (ra.status='approved'
      and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
    or (p.id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid
      and p.rol='admin' and 'repartidor'=any(coalesce(p.roles,array[]::text[])))
   ) then 'platform' else 'business' end as fleet_type
  from public.courier_presence cp
  join public.perfiles p on p.id=cp.user_id
  left join lateral(
   select r.status from public.rider_applications r
   where r.user_id=p.id order by r.updated_at desc limit 1
  ) ra on true
  where cp.is_online=true and cp.is_available=true
    and cp.last_seen>now()-interval '90 seconds'
    and (
     (
      ((ra.status='approved'
       and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
       or (p.id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid
        and p.rol='admin' and 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
      and v_mode in ('open','mixed')
     )
     or (
      not (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
      and exists(select 1 from public.business_memberships bm
       where bm.business_id=v_order.negocio_id and bm.user_id=p.id
        and bm.active=true and bm.role='courier')
      and v_mode in ('team','mixed')
     )
    )
    and not exists(select 1 from public.delivery_assignments da
     where da.courier_id=cp.user_id
      and da.status in ('assigned','accepted','picked_up','incident'))
  order by
   case when (
    not (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
    and exists(select 1 from public.business_memberships bm
     where bm.business_id=v_order.negocio_id and bm.user_id=p.id
      and bm.active=true and bm.role='courier')
   ) then 0 else 1 end,
   cp.last_seen desc,
   p.nombre_completo
  for update of cp skip locked
 loop
  if exists(select 1 from public.delivery_assignments da
    where da.courier_id=v_candidate.user_id
     and da.status in ('assigned','accepted','picked_up','incident')) then
   continue;
  end if;

  v_fleet:=v_candidate.fleet_type;
  insert into public.delivery_assignments(
   business_id,order_id,courier_id,assigned_by,status
  ) values(
   v_order.negocio_id,v_order.id,v_candidate.user_id,auth.uid(),'accepted'
  ) returning id into v_assignment;

  insert into public.audit_logs(
   business_id,actor_id,action,entity_type,entity_id,details
  ) values(
   v_order.negocio_id,auth.uid(),'delivery_auto_assigned_accepted',
   'delivery_assignment',v_assignment::text,
   jsonb_build_object(
    'order_id',v_order.id,'courier_id',v_candidate.user_id,
    'fleet_type',v_fleet,'strategy','available_fresh_presence',
    'acceptance','automatic'
   )
  );
  return v_assignment;
 end loop;

 raise exception 'No hay repartidores conectados, disponibles y libres en este momento';
end;
$function$;

create or replace function public.cercasv_update_delivery_assignment(
 p_assignment_id uuid,
 p_new_status text,
 p_notes text default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_assignment public.delivery_assignments%rowtype;
  v_order public.pedidos%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into v_assignment
  from public.delivery_assignments
  where id = p_assignment_id
  for update;

  if not found or v_assignment.courier_id <> auth.uid() then
    raise exception 'Reparto no encontrado o no asignado a tu cuenta';
  end if;

  select * into v_order
  from public.pedidos
  where id = v_assignment.order_id
    and negocio_id = v_assignment.business_id
  for update;

  if not found then
    raise exception 'No se encontró el pedido asociado';
  end if;

  if p_new_status = 'accepted' then
    v_allowed := v_assignment.status = 'assigned'
      and v_order.metodo_entrega = 'delivery'
      and v_order.estado in ('aceptado','preparando','en_camino');
  elsif p_new_status = 'rejected' then
    v_allowed := v_assignment.status in ('assigned','accepted')
      and v_order.metodo_entrega = 'delivery'
      and v_order.estado in ('preparando','en_camino');
  elsif p_new_status = 'picked_up' then
    v_allowed := v_assignment.status = 'accepted'
      and v_order.metodo_entrega = 'delivery'
      and v_order.estado = 'en_camino';
  elsif p_new_status = 'delivered' then
    v_allowed := v_assignment.status = 'picked_up'
      and v_order.metodo_entrega = 'delivery'
      and v_order.estado = 'en_camino';
  elsif p_new_status = 'incident' then
    v_allowed := v_assignment.status in ('assigned','accepted','picked_up');
  end if;

  if not v_allowed then
    raise exception 'No puedes realizar ese cambio desde el estado actual';
  end if;

  if p_new_status in ('rejected','incident')
     and nullif(trim(coalesce(p_notes,'')), '') is null then
    raise exception 'Debes indicar el motivo';
  end if;

  if p_notes is not null and length(trim(p_notes)) > 1000 then
    raise exception 'La nota no puede superar 1000 caracteres';
  end if;

  update public.delivery_assignments
  set status = p_new_status,
      notes = coalesce(nullif(trim(p_notes), ''), notes),
      updated_at = now()
  where id = p_assignment_id;

  if p_new_status = 'delivered' then
    update public.pedidos
    set estado = 'entregado', actualizado_en = now()
    where id = v_order.id and estado = 'en_camino';
  end if;

  insert into public.audit_logs(
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_assignment.business_id,
    auth.uid(),
    'delivery_assignment_' || p_new_status,
    'delivery_assignment',
    p_assignment_id::text,
    jsonb_build_object('order_id', v_assignment.order_id, 'notes', nullif(trim(p_notes), ''))
  );
end;
$function$;
