-- RLS policies on business_memberships must not call the invoker helper
-- that reads business_memberships itself. Use a narrowly-scoped definer helper.

create or replace function public.cercasv_can_manage_business_memberships(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select
    public.cercasv_is_admin()
    or exists (
      select 1
      from public.business_memberships bm
      where bm.business_id = p_business_id
        and bm.user_id = auth.uid()
        and bm.active = true
        and bm.role in ('owner','admin')
    );
$function$;

revoke all on function public.cercasv_can_manage_business_memberships(uuid) from public, anon;
grant execute on function public.cercasv_can_manage_business_memberships(uuid) to authenticated;

drop policy if exists business_memberships_read_managed_business on public.business_memberships;
create policy business_memberships_read_managed_business
on public.business_memberships
for select to authenticated
using (public.cercasv_can_manage_business_memberships(business_id));

drop policy if exists business_memberships_insert_managers on public.business_memberships;
create policy business_memberships_insert_managers
on public.business_memberships
for insert to authenticated
with check (
  created_by = auth.uid()
  and role <> 'owner'
  and public.cercasv_can_manage_business_memberships(business_id)
);

drop policy if exists business_memberships_update_managers on public.business_memberships;
create policy business_memberships_update_managers
on public.business_memberships
for update to authenticated
using (
  role <> 'owner'
  and public.cercasv_can_manage_business_memberships(business_id)
)
with check (
  role <> 'owner'
  and public.cercasv_can_manage_business_memberships(business_id)
);

drop policy if exists business_memberships_delete_managers on public.business_memberships;
create policy business_memberships_delete_managers
on public.business_memberships
for delete to authenticated
using (
  role <> 'owner'
  and public.cercasv_can_manage_business_memberships(business_id)
);

-- Remove legacy profile-role checks from policies. Platform authority is
-- determined only by platform_admins through cercasv_is_admin().
drop policy if exists business_memberships_read_self_or_platform on public.business_memberships;
create policy business_memberships_read_self_or_platform
on public.business_memberships
for select to authenticated
using (user_id = auth.uid() or public.cercasv_is_admin());

drop policy if exists delivery_assignments_read_participants on public.delivery_assignments;
create policy delivery_assignments_read_participants
on public.delivery_assignments
for select to authenticated
using (
  courier_id = auth.uid()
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
  assigned_by = auth.uid()
  and (
    public.cercasv_has_business_role(
      business_id,
      array['owner','admin','operator','orders']::text[]
    )
    or public.cercasv_is_admin()
  )
);
