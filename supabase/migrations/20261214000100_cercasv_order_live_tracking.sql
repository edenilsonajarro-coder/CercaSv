create table if not exists public.order_tracking (
  order_id uuid primary key references public.pedidos(id) on delete cascade,
  tracking_type text not null check (tracking_type in ('delivery','pickup')),
  actor_id uuid not null references auth.users(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m is null or (accuracy_m >= 0 and accuracy_m <= 10000)),
  status text not null default 'active' check (status in ('active','arrived','ended')),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  ended_at timestamptz
);

comment on table public.order_tracking is 'Última ubicación temporal para seguimiento de un pedido; una sola fila por pedido, sin historial de coordenadas.';
comment on column public.order_tracking.expires_at is 'Caducidad automática de la ubicación si el dispositivo deja de actualizarla.';
create index if not exists idx_order_tracking_active_expiry
  on public.order_tracking (expires_at)
  where status = 'active';

alter table public.order_tracking enable row level security;
revoke all on public.order_tracking from anon;
revoke all on public.order_tracking from authenticated;
grant select on public.order_tracking to authenticated;

drop policy if exists order_tracking_select_participants on public.order_tracking;
create policy order_tracking_select_participants
on public.order_tracking
for select
to authenticated
using (
  public.cercasv_is_admin()
  or exists (
    select 1
    from public.pedidos p
    where p.id = order_tracking.order_id
      and (
        p.comprador_id = (select auth.uid())
        or public.cercasv_has_business_role(
          p.negocio_id,
          array['owner','admin','operator','orders']::text[]
        )
        or exists (
          select 1
          from public.delivery_assignments da
          where da.order_id = p.id
            and da.courier_id = (select auth.uid())
        )
      )
  )
);

create or replace function public.cercasv_set_order_tracking(
  p_order_id uuid,
  p_tracking_type text,
  p_action text default 'update',
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pedidos%rowtype;
  v_rows integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if p_tracking_type not in ('delivery','pickup') then
    raise exception 'Tipo de seguimiento no válido';
  end if;

  if p_action not in ('update','arrived','stop') then
    raise exception 'Acción de seguimiento no válida';
  end if;

  select * into v_order
  from public.pedidos
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  if p_action = 'stop' then
    update public.order_tracking
    set status = 'ended',
        ended_at = pg_catalog.now(),
        updated_at = pg_catalog.now(),
        expires_at = pg_catalog.now()
    where order_id = p_order_id
      and actor_id = auth.uid()
      and tracking_type = p_tracking_type
      and status = 'active';
    return pg_catalog.jsonb_build_object('status','ended','order_id',p_order_id);
  end if;

  if p_tracking_type = 'delivery' then
    if v_order.metodo_entrega <> 'delivery'
       or v_order.estado <> 'en_camino'
       or not exists (
         select 1
         from public.delivery_assignments da
         where da.order_id = p_order_id
           and da.courier_id = auth.uid()
           and da.status = 'picked_up'
       ) then
      raise exception 'Solo el repartidor asignado con el pedido en camino puede compartir su ubicación';
    end if;
  else
    if v_order.comprador_id <> auth.uid()
       or v_order.metodo_entrega <> 'recogida'
       or v_order.estado <> 'listo_recoger' then
      raise exception 'Solo el comprador puede compartir su ubicación cuando el pedido está listo para recoger';
    end if;
  end if;

  if p_action = 'arrived' then
    if p_tracking_type <> 'pickup' then
      raise exception 'La confirmación de llegada solo aplica a recogidas en tienda';
    end if;

    update public.order_tracking
    set status = 'arrived',
        ended_at = pg_catalog.now(),
        updated_at = pg_catalog.now(),
        expires_at = pg_catalog.now()
    where order_id = p_order_id
      and actor_id = auth.uid()
      and tracking_type = 'pickup'
      and status = 'active';

    if not found then
      raise exception 'No hay un seguimiento activo para confirmar llegada';
    end if;

    return pg_catalog.jsonb_build_object('status','arrived','order_id',p_order_id);
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Coordenadas GPS no válidas';
  end if;

  if p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 10000) then
    raise exception 'Precisión GPS no válida';
  end if;

  insert into public.order_tracking (
    order_id, tracking_type, actor_id, latitude, longitude,
    accuracy_m, status, started_at, updated_at, expires_at, ended_at
  ) values (
    p_order_id, p_tracking_type, auth.uid(), p_latitude, p_longitude,
    p_accuracy_m, 'active', pg_catalog.now(), pg_catalog.now(),
    pg_catalog.now() + interval '2 minutes', null
  )
  on conflict (order_id) do update
  set tracking_type = excluded.tracking_type,
      actor_id = excluded.actor_id,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      accuracy_m = excluded.accuracy_m,
      status = 'active',
      started_at = case
        when public.order_tracking.status in ('ended','arrived')
          or public.order_tracking.expires_at <= pg_catalog.now()
        then pg_catalog.now()
        else public.order_tracking.started_at
      end,
      updated_at = pg_catalog.now(),
      expires_at = pg_catalog.now() + interval '2 minutes',
      ended_at = null
  where public.order_tracking.tracking_type = excluded.tracking_type
    and (
      public.order_tracking.actor_id = auth.uid()
      or public.order_tracking.status <> 'active'
      or public.order_tracking.expires_at <= pg_catalog.now()
    );

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'Este pedido ya tiene un seguimiento activo desde otro dispositivo';
  end if;

  return pg_catalog.jsonb_build_object(
    'status','active',
    'order_id',p_order_id,
    'expires_at',pg_catalog.now() + interval '2 minutes'
  );
end;
$function$;

revoke all on function public.cercasv_set_order_tracking(uuid,text,text,double precision,double precision,double precision) from public, anon;
grant execute on function public.cercasv_set_order_tracking(uuid,text,text,double precision,double precision,double precision) to authenticated;

create or replace function public.cercasv_end_order_tracking_on_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.estado is distinct from old.estado
     and new.estado in ('entregado','recogido','recibido_comprador','cancelado') then
    update public.order_tracking
    set status = 'ended',
        ended_at = pg_catalog.now(),
        updated_at = pg_catalog.now(),
        expires_at = pg_catalog.now()
    where order_id = new.id
      and status = 'active';
  end if;
  return new;
end;
$function$;

revoke all on function public.cercasv_end_order_tracking_on_completion() from public, anon, authenticated;

drop trigger if exists trg_cercasv_end_order_tracking_on_completion on public.pedidos;
create trigger trg_cercasv_end_order_tracking_on_completion
after update of estado on public.pedidos
for each row
execute function public.cercasv_end_order_tracking_on_completion();

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'order_tracking'
     ) then
    execute 'alter publication supabase_realtime add table public.order_tracking';
  end if;
end;
$publication$;
