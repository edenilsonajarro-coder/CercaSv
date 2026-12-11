create unique index if not exists uq_delivery_assignments_one_active_per_order
on public.delivery_assignments(order_id)
where status in ('assigned','accepted','picked_up');

create or replace function public.cercasv_assign_delivery(
  p_order_id uuid,
  p_courier_email text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_order public.pedidos%rowtype;
  v_courier_id uuid;
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into v_order
  from public.pedidos
  where id = p_order_id
  for update;

  if not found
     or not public.cercasv_has_business_role(v_order.negocio_id, array['owner','admin','operator','orders']) then
    raise exception 'Pedido no encontrado o no tienes permiso para asignarlo';
  end if;

  if v_order.metodo_entrega <> 'delivery'
     or v_order.estado not in ('preparando','en_camino') then
    raise exception 'Solo puedes asignar pedidos delivery que estén preparando o en camino';
  end if;

  if length(trim(coalesce(p_courier_email,''))) < 5
     or length(trim(p_courier_email)) > 254 then
    raise exception 'Correo de repartidor no válido';
  end if;

  select p.id into v_courier_id
  from public.perfiles p
  where lower(trim(p.correo)) = lower(trim(p_courier_email))
  limit 1;

  if v_courier_id is null then
    raise exception 'No existe una cuenta con ese correo';
  end if;

  if exists (
    select 1 from public.delivery_assignments da
    where da.order_id = p_order_id
      and da.status in ('assigned','accepted','picked_up')
  ) then
    raise exception 'Este pedido ya tiene un repartidor asignado';
  end if;

  insert into public.delivery_assignments(
    business_id, order_id, courier_id, assigned_by, status
  ) values (
    v_order.negocio_id, v_order.id, v_courier_id, auth.uid(), 'assigned'
  )
  returning id into v_assignment_id;

  insert into public.audit_logs(
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_order.negocio_id, auth.uid(), 'delivery_assigned',
    'delivery_assignment', v_assignment_id::text,
    jsonb_build_object('order_id', v_order.id, 'courier_id', v_courier_id)
  );

  return v_assignment_id;
end;
$function$;

revoke all on function public.cercasv_assign_delivery(uuid,text) from public, anon;
grant execute on function public.cercasv_assign_delivery(uuid,text) to authenticated;
