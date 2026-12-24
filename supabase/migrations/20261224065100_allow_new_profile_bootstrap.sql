drop policy if exists cercasv_active_profile_insert on public.perfiles;

create policy cercasv_active_profile_insert
on public.perfiles as restrictive
for insert to authenticated
with check (
  public.cercasv_account_is_active()
  or (
    id = auth.uid()
    and not exists (
      select 1
      from public.cuentas_estado ce
      where ce.usuario_id = auth.uid()
    )
  )
);