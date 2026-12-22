-- Notify the courier when the business resolves a delivery incident.
create or replace function public.cercasv_resolve_delivery_incident(
  p_assignment_id uuid,
  p_resolution_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment public.delivery_assignments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if nullif(trim(coalesce(p_resolution_note, '')), '') is null then
    raise exception 'Debes confirmar cómo se resolvió la incidencia';
  end if;
  if length(trim(p_resolution_note)) > 1000 then
    raise exception 'La nota no puede superar 1000 caracteres';
  end if;

  select * into v_assignment
  from public.delivery_assignments
  where id = p_assignment_id
  for update;

  if not found or not public.cercasv_has_business_role(
    v_assignment.business_id,
    array['owner', 'admin', 'operator', 'orders']
  ) then
    raise exception 'Incidencia no encontrada o sin permiso para resolverla';
  end if;
  if v_assignment.status <> 'incident' then
    raise exception 'La asignación ya no tiene una incidencia pendiente';
  end if;

  update public.delivery_assignments
  set status = 'cancelled',
      notes = left(coalesce(notes || E'\\n', '') || 'Resolución: ' || trim(p_resolution_note), 1000),
      updated_at = now()
  where id = p_assignment_id;

  insert into public.audit_logs(
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_assignment.business_id,
    auth.uid(),
    'delivery_incident_resolved',
    'delivery_assignment',
    p_assignment_id::text,
    jsonb_build_object(
      'order_id', v_assignment.order_id,
      'courier_id', v_assignment.courier_id,
      'resolution', trim(p_resolution_note)
    )
  );

  insert into public.notificaciones(usuario_id, pedido_id, tipo, titulo, mensaje)
  values (
    v_assignment.courier_id,
    v_assignment.order_id,
    'pedido_incidencia_reparto_resuelta',
    'Incidencia de reparto resuelta',
    'El negocio revisó la incidencia y cerró esta asignación. Consulta Mis pedidos para ver el estado actualizado.'
  );
end;
$function$;

revoke all on function public.cercasv_resolve_delivery_incident(uuid, text) from public, anon;
grant execute on function public.cercasv_resolve_delivery_incident(uuid, text) to authenticated;
