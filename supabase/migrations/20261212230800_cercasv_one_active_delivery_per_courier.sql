-- CercaSV: one active delivery per courier.
-- Prevents a rider from claiming or being manually assigned multiple simultaneous deliveries.
-- Active lifecycle: assigned -> accepted -> picked_up. Terminal states free the rider.

do $guard$
begin
  if exists (
    select 1
    from public.delivery_assignments
    where status in ('assigned','accepted','picked_up')
    group by courier_id
    having count(*) > 1
  ) then
    raise exception 'Cannot enable one-active-delivery rule: duplicate active courier assignments already exist. Resolve them before retrying.';
  end if;
end;
$guard$;

create unique index if not exists delivery_assignments_one_active_per_courier
  on public.delivery_assignments (courier_id)
  where status in ('assigned','accepted','picked_up');

comment on index public.delivery_assignments_one_active_per_courier
  is 'CercaSV pilot rule: each courier can hold only one active delivery at a time.';
