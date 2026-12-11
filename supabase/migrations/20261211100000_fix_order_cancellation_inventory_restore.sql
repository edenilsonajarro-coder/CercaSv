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
    raise exception 'El comprador debe confirmar primero el costo de la encomienda'; end if;
  update public.pedidos set estado=p_nuevo_estado, actualizado_en=now() where id=p_pedido_id;
  if p_nuevo_estado='cancelado' then
    update public.productos p set stock=p.stock+d.cantidad
    from public.detalle_pedido d
    where d.pedido_id=p_pedido_id and d.producto_id=p.id and p.negocio_id=v_order.negocio_id;
  end if;
end
$function$;

create or replace function public.cancelar_pedido_comprador(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
 v_order public.pedidos%rowtype;
 v_detail record;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 select * into v_order from public.pedidos where id=p_pedido_id and comprador_id=auth.uid() for update;
 if not found then raise exception 'Pedido no encontrado'; end if;
 if v_order.estado <> 'recibido' then raise exception 'Solo puedes cancelar pedidos recién recibidos'; end if;
 for v_detail in select producto_id,cantidad from public.detalle_pedido
   where pedido_id=v_order.id and producto_id is not null
 loop
   update public.productos set stock=stock+v_detail.cantidad
   where id=v_detail.producto_id and negocio_id=v_order.negocio_id;
 end loop;
 update public.pedidos set estado='cancelado', actualizado_en=now() where id=v_order.id;
end;
$function$;