-- CercaSV foundation: multi-business membership, platform administrators,
-- delivery assignments and immutable audit events. Additive migration.

begin;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
drop policy if exists platform_admins_read_self on public.platform_admins;
create policy platform_admins_read_self on public.platform_admins
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.platform_admins from anon, authenticated;
grant select on public.platform_admins to authenticated;

create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.negocios(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','operator','inventory','orders','finance')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  unique (business_id, user_id)
);
create index if not exists business_memberships_user_active_idx
  on public.business_memberships(user_id, active);
create index if not exists business_memberships_business_active_idx
  on public.business_memberships(business_id, active);
alter table public.business_memberships enable row level security;
drop policy if exists business_memberships_read_self_or_platform on public.business_memberships;
create policy business_memberships_read_self_or_platform on public.business_memberships
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (select 1 from public.platform_admins pa where pa.user_id = (select auth.uid()))
    or exists (select 1 from public.perfiles pf where pf.id = (select auth.uid()) and pf.rol = 'admin')
  );
revoke all on public.business_memberships from anon, authenticated;
grant select on public.business_memberships to authenticated;

insert into public.business_memberships (business_id, user_id, role, created_by)
select n.id, n.propietario_id, 'owner', n.propietario_id
from public.negocios n
where n.propietario_id is not null
on conflict (business_id, user_id) do nothing;

create or replace function public.cercasv_seed_business_owner_membership()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.business_memberships (business_id, user_id, role, created_by)
  values (new.id, new.propietario_id, 'owner', new.propietario_id)
  on conflict (business_id, user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.cercasv_seed_business_owner_membership() from public, anon, authenticated;
drop trigger if exists cercasv_seed_business_owner_membership on public.negocios;
create trigger cercasv_seed_business_owner_membership
after insert on public.negocios
for each row execute function public.cercasv_seed_business_owner_membership();

create table if not exists public.delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.negocios(id) on delete cascade,
  order_id uuid not null references public.pedidos(id) on delete cascade,
  courier_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'assigned'
    check (status in ('assigned','accepted','picked_up','delivered','incident','cancelled')),
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  notes text
);
create index if not exists delivery_assignments_courier_status_idx
  on public.delivery_assignments(courier_id, status);
create index if not exists delivery_assignments_business_status_idx
  on public.delivery_assignments(business_id, status);
alter table public.delivery_assignments enable row level security;
drop policy if exists delivery_assignments_read_participants on public.delivery_assignments;
create policy delivery_assignments_read_participants on public.delivery_assignments
  for select to authenticated using (
    courier_id = (select auth.uid())
    or exists (
      select 1 from public.business_memberships bm
      where bm.business_id = delivery_assignments.business_id
        and bm.user_id = (select auth.uid()) and bm.active = true
        and bm.role in ('owner','admin','operator','orders')
    )
    or exists (select 1 from public.platform_admins pa where pa.user_id = (select auth.uid()))
    or exists (select 1 from public.perfiles pf where pf.id = (select auth.uid()) and pf.rol = 'admin')
  );
drop policy if exists delivery_assignments_insert_managers on public.delivery_assignments;
create policy delivery_assignments_insert_managers on public.delivery_assignments
  for insert to authenticated with check (
    assigned_by = (select auth.uid())
    and (
      exists (
        select 1 from public.business_memberships bm
        where bm.business_id = delivery_assignments.business_id
          and bm.user_id = (select auth.uid()) and bm.active = true
          and bm.role in ('owner','admin','operator','orders')
      )
      or exists (select 1 from public.platform_admins pa where pa.user_id = (select auth.uid()))
      or exists (select 1 from public.perfiles pf where pf.id = (select auth.uid()) and pf.rol = 'admin')
    )
  );
revoke all on public.delivery_assignments from anon, authenticated;
grant select, insert on public.delivery_assignments to authenticated;

create or replace function public.cercasv_validate_delivery_assignment()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from public.pedidos p
    where p.id = new.order_id and p.negocio_id = new.business_id
  ) then
    raise exception 'El pedido no pertenece al negocio indicado';
  end if;
  return new;
end;
$$;
revoke all on function public.cercasv_validate_delivery_assignment() from public, anon, authenticated;
drop trigger if exists cercasv_validate_delivery_assignment on public.delivery_assignments;
create trigger cercasv_validate_delivery_assignment
before insert or update of order_id, business_id on public.delivery_assignments
for each row execute function public.cercasv_validate_delivery_assignment();

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  business_id uuid references public.negocios(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 2 and 100),
  entity_type text not null check (char_length(entity_type) between 2 and 80),
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_business_created_idx
  on public.audit_logs(business_id, created_at desc);
create index if not exists audit_logs_actor_created_idx
  on public.audit_logs(actor_id, created_at desc);
alter table public.audit_logs enable row level security;
drop policy if exists audit_logs_read_authorized on public.audit_logs;
create policy audit_logs_read_authorized on public.audit_logs
  for select to authenticated using (
    actor_id = (select auth.uid())
    or exists (
      select 1 from public.business_memberships bm
      where bm.business_id = audit_logs.business_id
        and bm.user_id = (select auth.uid()) and bm.active = true
        and bm.role in ('owner','admin','operator','finance')
    )
    or exists (select 1 from public.platform_admins pa where pa.user_id = (select auth.uid()))
    or exists (select 1 from public.perfiles pf where pf.id = (select auth.uid()) and pf.rol = 'admin')
  );
drop policy if exists audit_logs_insert_authorized on public.audit_logs;
create policy audit_logs_insert_authorized on public.audit_logs
  for insert to authenticated with check (
    actor_id = (select auth.uid())
    and (
      exists (
        select 1 from public.business_memberships bm
        where bm.business_id = audit_logs.business_id
          and bm.user_id = (select auth.uid()) and bm.active = true
          and bm.role in ('owner','admin','operator','inventory','orders','finance')
      )
      or exists (select 1 from public.platform_admins pa where pa.user_id = (select auth.uid()))
      or exists (select 1 from public.perfiles pf where pf.id = (select auth.uid()) and pf.rol = 'admin')
    )
  );
revoke all on public.audit_logs from anon, authenticated;
grant select, insert on public.audit_logs to authenticated;
revoke update, delete on public.audit_logs from anon, authenticated;

commit;
