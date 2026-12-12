-- Membership-aware access layer for existing CercaSV tables.
-- Additive: preserves legacy owner/admin policies and all existing records.

create or replace function public.cercasv_has_business_role(p_business_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = p_business_id
      and bm.user_id = auth.uid()
      and bm.active = true
      and bm.role = any(p_roles)
  );
$$;
revoke all on function public.cercasv_has_business_role(uuid,text[]) from public, anon;
grant execute on function public.cercasv_has_business_role(uuid,text[]) to authenticated;

create policy "Business members can view assigned businesses"
on public.negocios for select to authenticated
using (public.cercasv_has_business_role(id, array['owner','admin','operator','inventory','orders','finance']));

create policy "Business managers can update assigned businesses"
on public.negocios for update to authenticated
using (public.cercasv_has_business_role(id, array['owner','admin']))
with check (public.cercasv_has_business_role(id, array['owner','admin']));

create policy "Business members manage assigned products"
on public.productos for all to authenticated
using (public.cercasv_has_business_role(negocio_id, array['owner','admin','operator','inventory']))
with check (public.cercasv_has_business_role(negocio_id, array['owner','admin','operator','inventory']));

create policy "Business members view assigned orders"
on public.pedidos for select to authenticated
using (public.cercasv_has_business_role(negocio_id, array['owner','admin','operator','orders','finance']));

create policy "Business members view assigned order details"
on public.detalle_pedido for select to authenticated
using (exists (
  select 1 from public.pedidos p
  where p.id = detalle_pedido.pedido_id
    and public.cercasv_has_business_role(p.negocio_id, array['owner','admin','operator','orders','finance'])
));

create or replace function public.actualizar_estado_pedido(p_pedido_id uuid, p_nuevo_estado text)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_order public.pedidos%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  select * into v_order from public.pedidos where id=p_pedido_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.cercasv_has_business_role(v_order.negocio_id, array['owner','admin','operator','orders']) then
    raise exception 'No tienes permiso para gestionar pedidos de este negocio';
  end if;

  if p_nuevo_estado='cancelado' then
    v_allowed := v_order.estado in ('recibido','aceptado','preparando');
  elsif v_order.metodo_entrega='delivery' then
    v_allowed := (v_order.estado='recibido' and p_nuevo_estado='aceptado')
      or (v_order.estado='aceptado' and p_nuevo_estado='preparando')
      or (v_order.estado='preparando' and p_nuevo_estado='en_camino')
      or (v_order.estado='en_camino' and p_nuevo_estado='entregado');
  elsif v_order.metodo_entrega='recogida' then
    v_allowed := (v_order.estado='recibido' and p_nuevo_estado='aceptado')
      or (v_order.estado='aceptado' and p_nuevo_estado='preparando')
      or (v_order.estado='preparando' and p_nuevo_estado='listo_recoger');
  elsif v_order.metodo_entrega='encomienda' then
    v_allowed := (v_order.estado='recibido' and p_nuevo_estado='aceptado')
      or (v_order.estado='costo_acordado' and p_nuevo_estado='despachado');
  end if;
  if not v_allowed then raise exception 'Este cambio no corresponde al método de entrega o al estado actual'; end if;
  if v_order.metodo_entrega='encomienda' and p_nuevo_estado='despachado' and v_order.estado_envio<>'confirmado' then
    raise exception 'El comprador debe confirmar primero el costo de la encomienda';
  end if;

  update public.pedidos set estado=p_nuevo_estado, actualizado_en=now() where id=p_pedido_id;
  if p_nuevo_estado='cancelado' then
    update public.productos p set stock=p.stock+d.cantidad, activo=true
    from public.detalle_pedido d
    where d.pedido_id=p_pedido_id and d.producto_id=p.id;
  end if;
end
$function$;

create or replace function public.cotizar_encomienda(p_pedido_id uuid, p_empresa text, p_costo numeric)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_order public.pedidos%rowtype;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  select p.* into v_order
  from public.pedidos p
  where p.id=p_pedido_id
  for update;
  if not found or not public.cercasv_has_business_role(v_order.negocio_id, array['owner','admin','operator','orders']) then
    raise exception 'Pedido no encontrado o no tienes permiso para gestionarlo';
  end if;
  if v_order.metodo_entrega<>'encomienda' then raise exception 'Este pedido no es por encomienda'; end if;
  if v_order.estado<>'aceptado' then raise exception 'Primero debes aceptar el pedido antes de cotizar'; end if;
  if v_order.estado_envio not in ('pendiente_cotizacion','pendiente_confirmacion') then raise exception 'Este pedido ya tiene una cotización confirmada'; end if;
  if length(trim(coalesce(p_empresa,'')))<2 or length(trim(p_empresa))>100 then raise exception 'Indica la empresa de encomienda'; end if;
  if p_costo is null or p_costo<0 or p_costo>500 then raise exception 'El costo de encomienda no es válido'; end if;
  update public.pedidos
  set empresa_encomienda=trim(p_empresa), costo_envio=round(p_costo,2),
      total=subtotal+round(p_costo,2), estado_envio='pendiente_confirmacion', actualizado_en=now()
  where id=p_pedido_id;
end
$function$;

revoke all on function public.actualizar_estado_pedido(uuid,text) from public, anon;
grant execute on function public.actualizar_estado_pedido(uuid,text) to authenticated;
revoke all on function public.cotizar_encomienda(uuid,text,numeric) from public, anon;
grant execute on function public.cotizar_encomienda(uuid,text,numeric) to authenticated;
