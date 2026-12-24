create or replace function public.cancelar_pedido_comprador(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pedidos%rowtype;
  v_detail record;
begin
  perform public.cercasv_require_active_account();

  select * into v_order from public.pedidos
  where id=p_pedido_id and comprador_id=auth.uid() for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if v_order.estado <> 'recibido' then
    raise exception 'Solo puedes cancelar pedidos recién recibidos';
  end if;

  perform set_config('cercasv.inventory_movement_type','cancellation',true);
  perform set_config('cercasv.inventory_reference_type','pedido',true);
  perform set_config('cercasv.inventory_reference_id',v_order.id::text,true);

  for v_detail in
    select producto_id,cantidad from public.detalle_pedido
    where pedido_id=v_order.id and producto_id is not null
  loop
    update public.productos set stock=stock+v_detail.cantidad
    where id=v_detail.producto_id and negocio_id=v_order.negocio_id;
  end loop;

  update public.pedidos set estado='cancelado',actualizado_en=now()
  where id=v_order.id;
end;
$function$;

create or replace function public.confirmar_costo_encomienda(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.cercasv_require_active_account();

  update public.pedidos
  set estado_envio='confirmado',estado='costo_acordado',actualizado_en=now()
  where id=p_pedido_id
    and comprador_id=auth.uid()
    and metodo_entrega='encomienda'
    and estado='aceptado'
    and estado_envio='pendiente_confirmacion'
    and empresa_encomienda is not null;

  if not found then
    raise exception 'No hay una cotización pendiente para confirmar';
  end if;
end;
$function$;

create or replace function public.confirmar_recepcion_pedido(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pedidos%rowtype;
  v_new_status text;
begin
  perform public.cercasv_require_active_account();

  select * into v_order from public.pedidos
  where id=p_pedido_id and comprador_id=auth.uid() for update;
  if not found then raise exception 'Pedido no encontrado'; end if;

  if v_order.metodo_entrega='recogida' and v_order.estado='listo_recoger' then
    v_new_status:='recogido';
  elsif v_order.metodo_entrega='encomienda' and v_order.estado='despachado' then
    v_new_status:='recibido_comprador';
  else
    raise exception 'Este pedido aún no está listo para confirmar su recepción';
  end if;

  update public.pedidos set estado=v_new_status,actualizado_en=now()
  where id=p_pedido_id;
end;
$function$;

create or replace function public.cercasv_set_courier_presence(
  p_is_online boolean,
  p_is_available boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid:=auth.uid();
begin
  perform public.cercasv_require_active_account();

  if not exists(select 1 from public.perfiles p where p.id=v_user and (
    p.rol='repartidor'
    or 'repartidor'=any(coalesce(p.roles,array[]::text[]))
    or exists(
      select 1 from public.business_memberships bm
      where bm.user_id=v_user and bm.active and bm.role='courier'
    )
  )) then
    raise exception 'Tu cuenta no está habilitada como repartidor';
  end if;

  insert into public.courier_presence(user_id,is_online,is_available,last_seen,updated_at)
  values(v_user,p_is_online,p_is_online and p_is_available,now(),now())
  on conflict(user_id) do update
  set is_online=excluded.is_online,
      is_available=excluded.is_available,
      last_seen=now(),
      updated_at=now();
end;
$function$;

create or replace function public.cercasv_start_courier_work_session()
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_session public.courier_work_sessions%rowtype;
begin
  perform public.cercasv_require_active_account();

  if not exists(
    select 1 from public.perfiles p
    where p.id=v_uid and 'repartidor'=any(coalesce(p.roles,array[]::text[]))
  ) then
    raise exception 'Esta función solo está disponible para repartidores.';
  end if;

  select * into v_session
  from public.courier_work_sessions
  where courier_id=v_uid and ended_at is null
  for update;

  if not found then
    insert into public.courier_work_sessions(courier_id)
    values(v_uid) returning * into v_session;
    insert into public.courier_work_events(session_id,courier_id,event_type)
    values(v_session.id,v_uid,'started');
  end if;

  update public.courier_presence
  set is_online=true,
      is_available=(v_session.status='active'),
      updated_at=now(),
      last_seen=now()
  where user_id=v_uid;

  return jsonb_build_object(
    'session_id',v_session.id,'status',v_session.status,
    'started_at',v_session.started_at,'state_changed_at',v_session.state_changed_at,
    'total_active_seconds',v_session.total_active_seconds,
    'total_pause_seconds',v_session.total_pause_seconds,
    'last_reason',v_session.last_reason
  );
end;
$function$;