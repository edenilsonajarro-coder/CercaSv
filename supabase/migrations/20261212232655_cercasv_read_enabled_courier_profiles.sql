drop policy if exists perfiles_read_assigned_couriers on public.perfiles;
create policy perfiles_read_assigned_couriers
on public.perfiles
for select
to authenticated
using (
  exists (
    select 1
    from public.delivery_assignments da
    where da.courier_id = perfiles.id
      and public.cercasv_has_business_role(
        da.business_id, array['owner','admin','operator','orders']::text[]
      )
  )
  or exists (
    select 1
    from public.business_memberships bm
    where bm.user_id = perfiles.id
      and bm.role = 'courier'
      and bm.active = true
      and public.cercasv_has_business_role(
        bm.business_id, array['owner','admin','operator','orders']::text[]
      )
  )
);
