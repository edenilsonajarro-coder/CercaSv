drop policy if exists "Business members can view assigned businesses" on public.negocios;
create policy "Business members can view assigned businesses"
on public.negocios
for select
to authenticated
using (
  public.cercasv_has_business_role(
    id,
    array['owner','admin','operator','inventory','orders','finance','courier']::text[]
  )
);
