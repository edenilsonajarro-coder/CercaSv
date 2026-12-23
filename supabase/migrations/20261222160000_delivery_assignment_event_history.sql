create table if not exists public.delivery_assignment_events (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  order_id uuid not null references public.pedidos(id) on delete cascade,
  business_id uuid not null references public.negocios(id) on delete cascade,
  courier_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  previous_status text,
  new_status text not null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists delivery_assignment_events_assignment_created_idx
  on public.delivery_assignment_events (assignment_id, created_at asc);

alter table public.delivery_assignment_events enable row level security;
revoke all on table public.delivery_assignment_events from anon, authenticated;
grant select on table public.delivery_assignment_events to authenticated;

drop policy if exists delivery_assignment_events_read_participants on public.delivery_assignment_events;
create policy delivery_assignment_events_read_participants
on public.delivery_assignment_events
for select
to authenticated
using (
  courier_id = (select auth.uid())
  or public.cercasv_has_business_role(business_id, array['owner','admin','operator','orders'])
  or public.cercasv_is_admin()
);

create or replace function public.cercasv_record_delivery_assignment_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.delivery_assignment_events (
      assignment_id, order_id, business_id, courier_id, actor_id,
      previous_status, new_status, notes, created_at
    ) values (
      new.id, new.order_id, new.business_id, new.courier_id, auth.uid(),
      null, new.status, nullif(trim(coalesce(new.notes, '')), ''), coalesce(new.assigned_at, now())
    );
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.delivery_assignment_events (
      assignment_id, order_id, business_id, courier_id, actor_id,
      previous_status, new_status, notes, created_at
    ) values (
      new.id, new.order_id, new.business_id, new.courier_id, auth.uid(),
      old.status, new.status,
      case when new.notes is distinct from old.notes then nullif(trim(coalesce(new.notes, '')), '') else null end,
      coalesce(new.updated_at, now())
    );
  end if;
  return new;
end;
$$;

revoke all on function public.cercasv_record_delivery_assignment_event() from public, anon, authenticated;

drop trigger if exists trg_cercasv_record_delivery_assignment_event on public.delivery_assignments;
create trigger trg_cercasv_record_delivery_assignment_event
after insert or update of status on public.delivery_assignments
for each row
execute function public.cercasv_record_delivery_assignment_event();