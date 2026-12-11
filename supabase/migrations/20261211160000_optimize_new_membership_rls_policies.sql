-- Keep auth.uid() evaluation outside per-row RLS execution for new policies.

drop policy if exists business_memberships_insert_managers on public.business_memberships;
create policy business_memberships_insert_managers
on public.business_memberships
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and role <> 'owner'
  and public.cercasv_can_manage_business_memberships(business_id)
);

drop policy if exists business_memberships_read_self_or_platform on public.business_memberships;
create policy business_memberships_read_self_or_platform
on public.business_memberships
for select to authenticated
using (
  user_id = (select auth.uid())
  or public.cercasv_is_admin()
);

drop policy if exists delivery_assignments_read_participants on public.delivery_assignments;
create policy delivery_assignments_read_participants
on public.delivery_assignments
for select to authenticated
using (
  courier_id = (select auth.uid())
  or public.cercasv_has_business_role(
    business_id,
    array['owner','admin','operator','orders']::text[]
  )
  or public.cercasv_is_admin()
);

drop policy if exists delivery_assignments_insert_managers on public.delivery_assignments;
create policy delivery_assignments_insert_managers
on public.delivery_assignments
for insert to authenticated
with check (
  assigned_by = (select auth.uid())
  and (
    public.cercasv_has_business_role(
      business_id,
      array['owner','admin','operator','orders']::text[]
    )
    or public.cercasv_is_admin()
  )
);
