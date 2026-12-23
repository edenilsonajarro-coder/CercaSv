-- Prevent a sole courier from rejecting a delivery assignment.
-- The same fleet-size rule is enforced in the UI helper and in the mutation RPC.

create or replace function public.cercasv_can_reject_delivery(p_assignment_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_assignment public.delivery_assignments%rowtype;
 v_mode text;
 v_fleet_size integer := 0;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 select * into v_assignment from public.delivery_assignments
 where id=p_assignment_id and courier_id=auth.uid();
 if not found then raise exception 'Reparto no encontrado o no asignado a tu cuenta'; end if;
 if v_assignment.status not in ('assigned','accepted') then return false; end if;
 select b.delivery_dispatch_mode into v_mode
 from public.negocios b where b.id=v_assignment.business_id;
 if v_mode is null then return false; end if;
 select count(distinct p.id)::integer into v_fleet_size
 from public.perfiles p
 left join lateral (
  select r.status from public.rider_applications r
  where r.user_id=p.id order by r.updated_at desc limit 1
 ) ra on true
 where (
  (
   (
    (ra.status='approved' and
     (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
    or (p.id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid
        and p.rol='admin' and 'repartidor'=any(coalesce(p.roles,array[]::text[])))
   ) and v_mode in ('open','mixed')
  )
  or
  (
   not (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
   and exists (
    select 1 from public.business_memberships bm
    where bm.business_id=v_assignment.business_id and bm.user_id=p.id
      and bm.active=true and bm.role='courier'
   ) and v_mode in ('team','mixed')
  )
 );
 return v_fleet_size > 1;
end;
$function$;

revoke all on function public.cercasv_can_reject_delivery(uuid) from public, anon;
grant execute on function public.cercasv_can_reject_delivery(uuid) to authenticated;

create or replace function public.cercasv_update_delivery_assignment(
 p_assignment_id uuid,
 p_new_status text,
 p_notes text default null,
 p_confirmation_code text default null
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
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
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 select * into v_assignment from public.delivery_assignments
 where id=p_assignment_id for update;
 if not found or v_assignment.courier_id<>auth.uid() then
  raise exception 'Reparto no encontrado o no asignado a tu cuenta';
 end if;
 select * into v_order from public.pedidos
 where id=v_assignment.order_id and negocio_id=v_assignment.business_id for update;
 if not found then raise exception 'No se encontró el pedido asociado'; end if;

 if p_new_status='accepted' then
  v_allowed:=v_assignment.status='assigned'
   and v_order.metodo_entrega='delivery'
   and v_order.estado in ('aceptado','preparando','en_camino');
 elsif p_new_status='rejected' then
  v_allowed:=v_assignment.status in ('assigned','accepted')
   and v_order.metodo_entrega='delivery'
   and v_order.estado in ('preparando','en_camino');
  if v_allowed then
   select b.delivery_dispatch_mode into v_mode from public.negocios b
   where b.id=v_assignment.business_id;
   select count(distinct p.id)::integer into v_fleet_size
   from public.perfiles p
   left join lateral (
    select r.status from public.rider_applications r
    where r.user_id=p.id order by r.updated_at desc limit 1
   ) ra on true
   where (
    (
     (
      (ra.status='approved' and
       (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
      or (p.id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid
          and p.rol='admin' and 'repartidor'=any(coalesce(p.roles,array[]::text[])))
     ) and v_mode in ('open','mixed')
    )
    or
    (
     not (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
     and exists (
      select 1 from public.business_memberships bm
      where bm.business_id=v_assignment.business_id and bm.user_id=p.id
       and bm.active=true and bm.role='courier'
     ) and v_mode in ('team','mixed')
    )
   );
   if v_fleet_size<=1 then
    raise exception 'Eres el único repartidor de esta flota. No puedes rechazar el pedido; si existe un problema, reporta una incidencia para que administración intervenga.';
   end if;
  end if;
 elsif p_new_status='picked_up' then
  v_allowed:=v_assignment.status='accepted'
   and v_order.metodo_entrega='delivery' and v_order.estado='en_camino';
 elsif p_new_status='delivered' then
  v_allowed:=v_assignment.status='picked_up'
   and v_order.metodo_entrega='delivery' and v_order.estado='en_camino';
 elsif p_new_status='incident' then
  v_allowed:=v_assignment.status in ('assigned','accepted','picked_up');
 end if;
 if not v_allowed then raise exception 'No puedes realizar ese cambio desde el estado actual'; end if;
 if p_new_status in ('rejected','incident')
  and nullif(trim(coalesce(p_notes,'')),'') is null then
  raise exception 'Debes indicar el motivo';
 end if;
 if p_notes is not null and length(trim(p_notes))>1000 then
  raise exception 'La nota no puede superar 1000 caracteres';
 end if;
 if p_new_status='delivered' then
  select code,failed_attempts,locked_until into v_code,v_failed_attempts,v_locked_until
  from public.delivery_confirmation_codes
  where order_id=v_order.id and buyer_id=v_order.comprador_id and confirmed_at is null
  for update;
  if v_code is null then return false; end if;
  if v_locked_until is not null and v_locked_until>now() then return false; end if;
  if nullif(trim(p_confirmation_code),'') is null
   or trim(p_confirmation_code) !~ '^[0-9]{6}$'
   or trim(p_confirmation_code)<>v_code then
   update public.delivery_confirmation_codes
   set failed_attempts=failed_attempts+1,
    locked_until=case when failed_attempts+1>=5 then now()+interval '15 minutes' else null end
   where order_id=v_order.id;
   return false;
  end if;
  update public.delivery_confirmation_codes
  set confirmed_at=now(),failed_attempts=0,locked_until=null
  where order_id=v_order.id and confirmed_at is null;
 end if;
 update public.delivery_assignments
 set status=p_new_status,
  notes=coalesce(nullif(trim(p_notes),''),notes),
  updated_at=now()
 where id=p_assignment_id;
 if p_new_status='delivered' then
  update public.pedidos set estado='entregado',actualizado_en=now()
  where id=v_order.id and estado='en_camino';
 end if;
 insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
 values(v_assignment.business_id,auth.uid(),'delivery_assignment_'||p_new_status,
  'delivery_assignment',p_assignment_id::text,
  jsonb_build_object('order_id',v_assignment.order_id,
   'notes',nullif(trim(p_notes),''),'confirmation_validated',p_new_status='delivered'));
 return true;
end;
$function$;
