create or replace function public.cercasv_account_is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and (
      public.cercasv_is_admin()
      or exists (
        select 1
        from public.cuentas_estado ce
        where ce.usuario_id = auth.uid()
          and ce.estado = 'activa'
      )
    );
$function$;

revoke all on function public.cercasv_account_is_active() from public;
grant execute on function public.cercasv_account_is_active() to authenticated;

do $block$
declare
  v_table text;
begin
  for v_table in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relrowsecurity
      and c.relname not in ('cuentas_estado', 'perfiles', 'platform_admins')
  loop
    execute format(
      'drop policy if exists cercasv_active_account_required on public.%I',
      v_table
    );
    execute format(
      'create policy cercasv_active_account_required on public.%I as restrictive for all to authenticated using (public.cercasv_account_is_active()) with check (public.cercasv_account_is_active())',
      v_table
    );
  end loop;
end;
$block$;

drop policy if exists cercasv_active_profile_read on public.perfiles;
create policy cercasv_active_profile_read
on public.perfiles as restrictive
for select to authenticated
using (
  public.cercasv_account_is_active()
  or id = auth.uid()
);

drop policy if exists cercasv_active_profile_insert on public.perfiles;
create policy cercasv_active_profile_insert
on public.perfiles as restrictive
for insert to authenticated
with check (public.cercasv_account_is_active());

drop policy if exists cercasv_active_profile_update on public.perfiles;
create policy cercasv_active_profile_update
on public.perfiles as restrictive
for update to authenticated
using (public.cercasv_account_is_active())
with check (public.cercasv_account_is_active());

drop policy if exists cercasv_active_profile_delete on public.perfiles;
create policy cercasv_active_profile_delete
on public.perfiles as restrictive
for delete to authenticated
using (public.cercasv_account_is_active());