-- Courier access is intentionally limited to assigned delivery data.
create policy "Assigned couriers view their orders"
on public.pedidos
for select to authenticated
using (
  exists (
    select 1 from public.delivery_assignments da
    where da.order_id = pedidos.id
      and da.courier_id = (select auth.uid())
  )
);

create policy "Assigned couriers view order items"
on public.detalle_pedido
for select to authenticated
using (
  exists (
    select 1
    from public.delivery_assignments da
    where da.order_id = detalle_pedido.pedido_id
      and da.courier_id = (select auth.uid())
  )
);

create or replace view public.courier_delivery_orders
with (security_invoker = true)
as
select
  da.id as assignment_id,
  da.business_id,
  da.order_id,
  da.status as assignment_status,
  da.assigned_at,
  da.updated_at as assignment_updated_at,
  da.notes as assignment_notes,
  p.estado as order_status,
  p.metodo_entrega,
  p.nombre_receptor,
  p.telefono_receptor,
  p.departamento,
  p.municipio,
  p.colonia,
  p.direccion_texto,
  p.referencias,
  p.notas_comprador,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'nombre_producto', d.nombre_producto,
        'cantidad', d.cantidad
      )
    ) filter (where d.id is not null),
    '[]'::jsonb
  ) as items
from public.delivery_assignments da
join public.pedidos p on p.id = da.order_id
left join public.detalle_pedido d on d.pedido_id = p.id
where da.courier_id = (select auth.uid())
group by da.id, p.id;

grant select on public.courier_delivery_orders to authenticated;

create or replace function public.cercasv_update_delivery_assignment(
  p_assignment_id uuid,
  p_new_status text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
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

revoke all on function public.cercasv_update_delivery_assignment(uuid,text,text) from public, anon;
grant execute on function public.cercasv_update_delivery_assignment(uuid,text,text) to authenticated;
