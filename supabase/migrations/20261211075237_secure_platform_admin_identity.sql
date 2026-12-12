-- Make platform_admins the sole source of platform-admin authority.
-- A user-editable profile role must never grant administrative privileges.

create or replace function public.cercasv_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
  );
$function$;

revoke all on function public.cercasv_is_admin() from public, anon;
grant execute on function public.cercasv_is_admin() to authenticated;

create or replace function public.cercasv_protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  -- Trusted backend operations with no end-user JWT may manage profiles.
  if auth.uid() is null then
    return new;
  end if;

  -- Only an existing platform administrator may assign or change profile roles.
  if not exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
  ) then
    if tg_op = 'INSERT' then
      new.rol := 'comprador';
    else
      new.rol := old.rol;
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function public.cercasv_protect_profile_role() from public, anon, authenticated;

drop trigger if exists cercasv_protect_profile_role on public.perfiles;
create trigger cercasv_protect_profile_role
before insert or update of rol on public.perfiles
for each row
execute function public.cercasv_protect_profile_role();

comment on function public.cercasv_is_admin() is
'Checks platform authority exclusively against platform_admins; perfiles.rol is not an authority source.';
comment on function public.cercasv_protect_profile_role() is
'Prevents authenticated non-platform-admin users from assigning or changing perfiles.rol.';
