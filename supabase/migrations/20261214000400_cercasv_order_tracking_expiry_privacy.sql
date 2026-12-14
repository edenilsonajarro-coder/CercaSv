alter table public.order_tracking
  alter column latitude drop not null,
  alter column longitude drop not null;

do $constraint$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'order_tracking_active_requires_coordinates'
      and conrelid = 'public.order_tracking'::regclass
  ) then
    alter table public.order_tracking
      add constraint order_tracking_active_requires_coordinates
      check (status <> 'active' or (latitude is not null and longitude is not null));
  end if;
end;
$constraint$;

update public.order_tracking
set latitude = null, longitude = null, accuracy_m = null
where status <> 'active' or expires_at <= now();

drop policy if exists order_tracking_select_participants on public.order_tracking;
create policy order_tracking_select_participants
on public.order_tracking
for select
to authenticated
using (
  ((status = 'active' and expires_at > now()) or status = 'arrived')
  and (
  public.cercasv_is_admin()
  or private.cercasv_is_assigned_courier(order_tracking.order_id)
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
        latitude = null,
        longitude = null,
        accuracy_m = null,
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
        latitude = null,
        longitude = null,
        accuracy_m = null,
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

  return pg_catalog.jsonb_build_object('status','active','order_id',p_order_id,'expires_at',pg_catalog.now() + interval '2 minutes');
end;
$function$;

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
        latitude = null,
        longitude = null,
        accuracy_m = null,
        ended_at = pg_catalog.now(),
        updated_at = pg_catalog.now(),
        expires_at = pg_catalog.now()
    where order_id = new.id
      and status = 'active';
  end if;
  return new;
end;
$function$;

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid)
from cron.job
where jobname = 'cercasv-expire-order-tracking';

select cron.schedule(
  'cercasv-expire-order-tracking',
  '* * * * *',
  $cleanup$
    update public.order_tracking
    set status = 'ended',
        latitude = null,
        longitude = null,
        accuracy_m = null,
        ended_at = coalesce(ended_at, now()),
        updated_at = now()
    where status = 'active'
      and expires_at <= now();
  $cleanup$
);