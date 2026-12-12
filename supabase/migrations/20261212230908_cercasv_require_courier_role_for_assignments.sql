-- Only accounts explicitly granted the courier role may receive delivery assignments.
CREATE OR REPLACE FUNCTION public.cercasv_assign_delivery(p_order_id uuid, p_courier_email text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_order public.pedidos%rowtype;
  v_courier_id uuid;
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into v_order from public.pedidos where id = p_order_id for update;
  if not found or not public.cercasv_has_business_role(v_order.negocio_id, array['owner','admin','operator','orders']) then
    raise exception 'Pedido no encontrado o no tienes permiso para asignarlo';
  end if;
  if v_order.metodo_entrega <> 'delivery' or v_order.estado not in ('preparando','en_camino') then
    raise exception 'Solo puedes asignar pedidos delivery que estén preparando o en camino';
  end if;
  if length(trim(coalesce(p_courier_email,''))) < 5 or length(trim(p_courier_email)) > 254 then
    raise exception 'Correo de repartidor no válido';
  end if;

  select p.id into v_courier_id from public.perfiles p
  where lower(trim(p.correo)) = lower(trim(p_courier_email))
    and (p.rol = 'repartidor' or 'repartidor' = any(coalesce(p.roles, array[]::text[])))
  limit 1;
  if v_courier_id is null then
    raise exception 'La cuenta indicada no tiene el rol de repartidor';
  end if;

  if exists (select 1 from public.delivery_assignments da where da.order_id = p_order_id and da.status in ('assigned','accepted','picked_up')) then
    raise exception 'Este pedido ya tiene un repartidor asignado';
  end if;

  insert into public.delivery_assignments(business_id, order_id, courier_id, assigned_by, status)
  values (v_order.negocio_id, v_order.id, v_courier_id, auth.uid(), 'assigned')
  returning id into v_assignment_id;

  insert into public.audit_logs(business_id, actor_id, action, entity_type, entity_id, details)
  values (v_order.negocio_id, auth.uid(), 'delivery_assigned', 'delivery_assignment', v_assignment_id::text,
    jsonb_build_object('order_id', v_order.id, 'courier_id', v_courier_id));
  return v_assignment_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cercasv_reassign_delivery(
  p_order_id uuid, p_courier_email text, p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_order public.pedidos%rowtype;
  v_previous public.delivery_assignments%rowtype;
  v_courier_id uuid;
  v_new_assignment_id uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;

  select * into v_order from public.pedidos where id = p_order_id for update;
  if not found or not public.cercasv_has_business_role(v_order.negocio_id, array['owner','admin','operator','orders']) then
    raise exception 'Pedido no encontrado o no tienes permiso para reasignarlo';
  end if;
  if v_order.metodo_entrega <> 'delivery' or v_order.estado not in ('preparando','en_camino') then
    raise exception 'Solo puedes reasignar pedidos delivery en preparación o en camino';
  end if;

  select * into v_previous from public.delivery_assignments
  where order_id = p_order_id and status in ('assigned','accepted','picked_up')
  order by assigned_at desc limit 1 for update;
  if not found then raise exception 'Este pedido no tiene una asignación activa para reasignar'; end if;
  if v_previous.status = 'picked_up' then
    raise exception 'El repartidor ya recogió el pedido. Coordina la entrega antes de cambiarlo';
  end if;
  if length(trim(coalesce(p_courier_email,''))) < 5 or length(trim(p_courier_email)) > 254 then
    raise exception 'Correo de repartidor no válido';
  end if;
  if p_notes is not null and length(trim(p_notes)) > 1000 then
    raise exception 'La nota no puede superar 1000 caracteres';
  end if;

  select p.id into v_courier_id from public.perfiles p
  where lower(trim(p.correo)) = lower(trim(p_courier_email))
    and (p.rol = 'repartidor' or 'repartidor' = any(coalesce(p.roles, array[]::text[])))
  limit 1;
  if v_courier_id is null then
    raise exception 'La cuenta indicada no tiene el rol de repartidor';
  end if;
  if v_courier_id = v_previous.courier_id then
    raise exception 'Selecciona una cuenta distinta al repartidor actual';
  end if;

  update public.delivery_assignments set status = 'cancelled', updated_at = now() where id = v_previous.id;
  insert into public.delivery_assignments(business_id, order_id, courier_id, assigned_by, status, notes)
  values (v_order.negocio_id, v_order.id, v_courier_id, auth.uid(), 'assigned', nullif(trim(p_notes), ''))
  returning id into v_new_assignment_id;

  insert into public.audit_logs(business_id, actor_id, action, entity_type, entity_id, details)
  values (v_order.negocio_id, auth.uid(), 'delivery_reassigned', 'delivery_assignment', v_new_assignment_id::text,
    jsonb_build_object('order_id', v_order.id, 'previous_assignment_id', v_previous.id,
      'previous_courier_id', v_previous.courier_id, 'new_courier_id', v_courier_id,
      'notes', nullif(trim(p_notes), '')));
  return v_new_assignment_id;
end;
$function$;
