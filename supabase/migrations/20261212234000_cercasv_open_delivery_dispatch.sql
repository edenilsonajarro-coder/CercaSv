-- CercaSV: open delivery dispatch with safe pre-claim summaries.
-- Reuses delivery_assignments and keeps full destination data behind the assigned-courier view.

-- A courier must be explicitly enabled for each business.
alter table public.business_memberships
  drop constraint if exists business_memberships_role_check;

alter table public.business_memberships
  add constraint business_memberships_role_check
  check (role = any (array[
    'owner','admin','operator','inventory','orders','finance','courier'
  ]::text[]));

create table if not exists public.courier_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_available boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.courier_presence enable row level security;
revoke all on table public.courier_presence from anon, authenticated;
grant select, insert, update on table public.courier_presence to authenticated;

drop policy if exists courier_presence_read_own on public.courier_presence;
create policy courier_presence_read_own
  on public.courier_presence for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists courier_presence_insert_own on public.courier_presence;
create policy courier_presence_insert_own
  on public.courier_presence for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.perfiles pf
      where pf.id = (select auth.uid())
        and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
    )
  );

drop policy if exists courier_presence_update_own on public.courier_presence;
create policy courier_presence_update_own
  on public.courier_presence for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.perfiles pf
      where pf.id = (select auth.uid())
        and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
    )
  );

create table if not exists public.delivery_offers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.negocios(id) on delete cascade,
  order_id uuid not null references public.pedidos(id) on delete cascade,
  status text not null default 'open'
    check (status = any (array['open','claimed','cancelled']::text[])),
  business_name text not null,
  pickup_address text,
  pickup_municipio text,
  pickup_departamento text,
  pickup_latitude double precision,
  pickup_longitude double precision,
  destination_municipio text not null,
  destination_departamento text not null,
  destination_colonia text,
  estimated_distance_km numeric(8,2)
    check (estimated_distance_km is null or estimated_distance_km >= 0),
  delivery_fee numeric(10,2) not null default 0
    check (delivery_fee >= 0),
  item_count integer not null default 0 check (item_count >= 0),
  items_summary jsonb not null default '[]'::jsonb,
  created_by uuid not null references auth.users(id) on delete restrict,
  claimed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  claimed_at timestamptz,
  cancelled_at timestamptz
);

create unique index if not exists delivery_offers_one_open_per_order
  on public.delivery_offers(order_id) where status = 'open';

create index if not exists delivery_offers_open_business_created_idx
  on public.delivery_offers(business_id, created_at desc) where status = 'open';

create index if not exists delivery_offers_claimed_by_idx
  on public.delivery_offers(claimed_by, created_at desc)
  where claimed_by is not null;

alter table public.delivery_offers enable row level security;
revoke all on table public.delivery_offers from anon, authenticated;
grant select on table public.delivery_offers to authenticated;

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
        join public.business_memberships bm
          on bm.user_id = pf.id
         and bm.business_id = delivery_offers.business_id
         and bm.active = true
         and bm.role = 'courier'
        where pf.id = (select auth.uid())
          and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
          and cp.is_available = true
      )
    )
  );

create or replace function public.cercasv_publish_delivery_offer(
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
    estimated_distance_km, delivery_fee, item_count, items_summary, created_by
  ) values (
    v_order.negocio_id, v_order.id, v_business.nombre,
    v_business.direccion_texto, v_business.municipio, v_business.departamento,
    v_business.latitud, v_business.longitud,
    v_order.municipio, v_order.departamento, v_order.colonia,
    p_estimated_distance_km, v_order.costo_envio, v_item_count, v_items, auth.uid()
  )
  returning id into v_offer_id;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_order.negocio_id, auth.uid(), 'delivery_offer_published',
    'delivery_offer', v_offer_id::text,
    jsonb_build_object('order_id', v_order.id)
  );

  return v_offer_id;
end;
$function$;

create or replace function public.cercasv_claim_delivery_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_offer public.delivery_offers%rowtype;
  v_order public.pedidos%rowtype;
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

  if not found then
    raise exception 'Esta entrega ya no está disponible';
  end if;

  -- All competing claims and publication operations lock the order first.
  select * into v_order
  from public.pedidos
  where id = v_offer.order_id
  for update;

  if not found
     or v_order.metodo_entrega <> 'delivery'
     or v_order.estado <> 'preparando' then
    raise exception 'El pedido ya no está disponible para reparto';
  end if;

  if not exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = v_offer.business_id
      and bm.user_id = auth.uid()
      and bm.active = true
      and bm.role = 'courier'
  ) then
    raise exception 'No estás habilitado para repartir pedidos de este negocio';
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

create or replace function public.cercasv_cancel_delivery_offer(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_offer public.delivery_offers%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into v_offer
  from public.delivery_offers
  where id = p_offer_id
  for update;

  if not found
     or not (
       public.cercasv_is_admin()
       or public.cercasv_has_business_role(
         v_offer.business_id, array['owner','admin','operator','orders']::text[]
       )
     ) then
    raise exception 'Solicitud no encontrada o no tienes permiso para cancelarla';
  end if;

  if v_offer.status <> 'open' then
    raise exception 'Solo puedes cancelar una solicitud que ningún repartidor haya aceptado';
  end if;

  update public.delivery_offers
  set status = 'cancelled', cancelled_at = now(), updated_at = now()
  where id = p_offer_id;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_offer.business_id, auth.uid(), 'delivery_offer_cancelled',
    'delivery_offer', v_offer.id::text,
    jsonb_build_object('order_id', v_offer.order_id)
  );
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
set search_path = ''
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
      and v_order.estado in ('preparando','en_camino');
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

  if p_new_status = 'picked_up' and v_order.estado = 'preparando' then
    update public.pedidos
    set estado = 'en_camino', actualizado_en = now()
    where id = v_order.id and estado = 'preparando';
  elsif p_new_status = 'delivered' then
    update public.pedidos
    set estado = 'entregado', actualizado_en = now()
    where id = v_order.id and estado = 'en_camino';
  end if;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_assignment.business_id,
    auth.uid(),
    'delivery_assignment_' || p_new_status,
    'delivery_assignment',
    p_assignment_id::text,
    jsonb_build_object(
      'order_id', v_assignment.order_id,
      'notes', nullif(trim(p_notes), '')
    )
  );
end;
$function$;

revoke all on function public.cercasv_publish_delivery_offer(uuid, numeric) from public, anon;
revoke all on function public.cercasv_claim_delivery_offer(uuid) from public, anon;
revoke all on function public.cercasv_cancel_delivery_offer(uuid) from public, anon;
revoke all on function public.cercasv_update_delivery_assignment(uuid, text, text) from public, anon;

grant execute on function public.cercasv_publish_delivery_offer(uuid, numeric) to authenticated;
grant execute on function public.cercasv_claim_delivery_offer(uuid) to authenticated;
grant execute on function public.cercasv_cancel_delivery_offer(uuid) to authenticated;
grant execute on function public.cercasv_update_delivery_assignment(uuid, text, text) to authenticated;

do $publication$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'delivery_offers'
  ) then
    alter publication supabase_realtime add table public.delivery_offers;
  end if;
end;
$publication$;
