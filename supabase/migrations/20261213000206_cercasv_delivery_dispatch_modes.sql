-- CercaSV: business dispatch modes (private team, open network, mixed fallback).
alter table public.negocios
  add column if not exists delivery_dispatch_mode text not null default 'open';

alter table public.negocios
  drop constraint if exists negocios_delivery_dispatch_mode_check;

alter table public.negocios
  add constraint negocios_delivery_dispatch_mode_check
  check (delivery_dispatch_mode = any (array['team','open','mixed']::text[]));

-- Preserve private-team behavior for any existing business that already has an active courier.
update public.negocios n
set delivery_dispatch_mode = case
  when exists (
    select 1 from public.business_memberships bm
    where bm.business_id = n.id and bm.active = true and bm.role = 'courier'
  ) then 'team'
  else 'open'
end;

alter table public.delivery_offers
  add column if not exists public_after timestamptz;

-- Team-only offers stay private. Open offers are public immediately.
-- Mixed offers go to the business team first, then to the network after five minutes.
update public.delivery_offers o
set public_after = case
  when n.delivery_dispatch_mode = 'open' then o.created_at
  when n.delivery_dispatch_mode = 'mixed' then o.created_at + interval '5 minutes'
  else null
end
from public.negocios n
where n.id = o.business_id and o.status = 'open';

drop policy if exists delivery_offers_read_managers_or_eligible_couriers
  on public.delivery_offers;

create policy delivery_offers_read_managers_or_eligible_couriers
  on public.delivery_offers for select to authenticated
  using (
    public.cercasv_is_admin()
    or public.cercasv_has_business_role(
      business_id, array['owner','admin','operator','orders']::text[]
    )
    or (
      status = 'open'
      and exists (
        select 1
        from public.perfiles pf
        join public.courier_presence cp on cp.user_id = pf.id
        join public.negocios n on n.id = delivery_offers.business_id
        where pf.id = (select auth.uid())
          and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
          and cp.is_available = true
          and (
            n.delivery_dispatch_mode = 'open'
            or (
              n.delivery_dispatch_mode = 'team'
              and exists (
                select 1 from public.business_memberships bm
                where bm.business_id = delivery_offers.business_id
                  and bm.user_id = pf.id
                  and bm.active = true
                  and bm.role = 'courier'
              )
            )
            or (
              n.delivery_dispatch_mode = 'mixed'
              and (
                exists (
                  select 1 from public.business_memberships bm
                  where bm.business_id = delivery_offers.business_id
                    and bm.user_id = pf.id
                    and bm.active = true
                    and bm.role = 'courier'
                )
                or (delivery_offers.public_after is not null and now() >= delivery_offers.public_after)
              )
            )
          )
      )
    )
  );

create or replace function private.cercasv_publish_delivery_offer(
  p_order_id uuid,
  p_estimated_distance_km numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pedidos%rowtype;
  v_business public.negocios%rowtype;
  v_offer_id uuid;
  v_items jsonb;
  v_item_count integer;
  v_public_after timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into v_order
  from public.pedidos
  where id = p_order_id
  for update;

  if not found
     or not (
       public.cercasv_is_admin()
       or public.cercasv_has_business_role(
         v_order.negocio_id, array['owner','admin','operator','orders']::text[]
       )
     ) then
    raise exception 'Pedido no encontrado o no tienes permiso para publicar el reparto';
  end if;

  if v_order.metodo_entrega <> 'delivery'
     or v_order.estado <> 'preparando' then
    raise exception 'Solo puedes buscar repartidor para pedidos delivery en preparación';
  end if;

  if p_estimated_distance_km is not null
     and (p_estimated_distance_km < 0 or p_estimated_distance_km > 500) then
    raise exception 'La distancia estimada no es válida';
  end if;

  if exists (
    select 1 from public.delivery_assignments da
    where da.order_id = p_order_id
      and da.status in ('assigned','accepted','picked_up')
  ) then
    raise exception 'Este pedido ya tiene un repartidor asignado';
  end if;

  select id into v_offer_id
  from public.delivery_offers
  where order_id = p_order_id and status = 'open'
  limit 1;

  if v_offer_id is not null then
    return v_offer_id;
  end if;

  select * into v_business
  from public.negocios
  where id = v_order.negocio_id;

  v_public_after := case
    when v_business.delivery_dispatch_mode = 'open' then now()
    when v_business.delivery_dispatch_mode = 'mixed' then now() + interval '5 minutes'
    else null
  end;

  select
    count(*)::integer,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'nombre', d.nombre_producto,
          'cantidad', d.cantidad,
          'unidad', d.unidad_medida
        )
        order by d.id
      ),
      '[]'::jsonb
    )
  into v_item_count, v_items
  from public.detalle_pedido d
  where d.pedido_id = p_order_id;

  insert into public.delivery_offers (
    business_id, order_id, business_name,
    pickup_address, pickup_municipio, pickup_departamento,
    pickup_latitude, pickup_longitude,
    destination_municipio, destination_departamento, destination_colonia,
    estimated_distance_km, delivery_fee, item_count, items_summary,
    created_by, public_after
  ) values (
    v_order.negocio_id, v_order.id, v_business.nombre,
    v_business.direccion_texto, v_business.municipio, v_business.departamento,
    v_business.latitud, v_business.longitud,
    v_order.municipio, v_order.departamento, v_order.colonia,
    p_estimated_distance_km, v_order.costo_envio, v_item_count, v_items,
    auth.uid(), v_public_after
  )
  returning id into v_offer_id;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_order.negocio_id, auth.uid(), 'delivery_offer_published',
    'delivery_offer', v_offer_id::text,
    jsonb_build_object(
      'order_id', v_order.id,
      'dispatch_mode', v_business.delivery_dispatch_mode,
      'public_after', v_public_after
    )
  );

  return v_offer_id;
end;
$function$;

create or replace function private.cercasv_claim_delivery_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_offer public.delivery_offers%rowtype;
  v_order public.pedidos%rowtype;
  v_dispatch_mode text;
  v_is_business_courier boolean;
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if not exists (
    select 1
    from public.perfiles pf
    join public.courier_presence cp on cp.user_id = pf.id
    where pf.id = auth.uid()
      and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
      and cp.is_available = true
  ) then
    raise exception 'Activa tu disponibilidad y verifica que tu cuenta tenga rol de repartidor';
  end if;

  select * into v_offer
  from public.delivery_offers
  where id = p_offer_id;

  if not found or v_offer.status <> 'open' then
    raise exception 'Esta entrega ya no está disponible';
  end if;

  -- Serialize all competing claims against the same order.
  select * into v_order
  from public.pedidos
  where id = v_offer.order_id
  for update;

  if not found
     or v_order.metodo_entrega <> 'delivery'
     or v_order.estado <> 'preparando' then
    raise exception 'El pedido ya no está disponible para reparto';
  end if;

  select n.delivery_dispatch_mode into v_dispatch_mode
  from public.negocios n
  where n.id = v_offer.business_id;

  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = v_offer.business_id
      and bm.user_id = auth.uid()
      and bm.active = true
      and bm.role = 'courier'
  ) into v_is_business_courier;

  if v_dispatch_mode = 'team' and not v_is_business_courier then
    raise exception 'Este negocio solo acepta repartidores de su propio equipo';
  end if;

  if v_dispatch_mode = 'mixed'
     and not v_is_business_courier
     and (v_offer.public_after is null or now() < v_offer.public_after) then
    raise exception 'Primero se dará prioridad al equipo de repartidores del negocio';
  end if;

  update public.delivery_offers
  set status = 'claimed',
      claimed_by = auth.uid(),
      claimed_at = now(),
      updated_at = now()
  where id = p_offer_id
    and status = 'open'
  returning * into v_offer;

  if not found then
    raise exception 'Otro repartidor ya aceptó esta entrega';
  end if;

  insert into public.delivery_assignments (
    business_id, order_id, courier_id, assigned_by, status
  ) values (
    v_offer.business_id, v_offer.order_id, auth.uid(), auth.uid(), 'accepted'
  )
  returning id into v_assignment_id;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_offer.business_id, auth.uid(), 'delivery_claimed',
    'delivery_assignment', v_assignment_id::text,
    jsonb_build_object('order_id', v_offer.order_id, 'offer_id', v_offer.id)
  );

  return v_assignment_id;
end;
$function$;

revoke all on function private.cercasv_publish_delivery_offer(uuid, numeric) from public, anon;
revoke all on function private.cercasv_claim_delivery_offer(uuid) from public, anon;
grant execute on function private.cercasv_publish_delivery_offer(uuid, numeric) to authenticated;
grant execute on function private.cercasv_claim_delivery_offer(uuid) to authenticated;
