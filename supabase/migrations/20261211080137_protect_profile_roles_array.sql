-- Protect both legacy single-role and multi-role profile fields.
create or replace function public.cercasv_protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
  ) then
    if tg_op = 'INSERT' then
      new.rol := 'comprador';
      new.roles := array['comprador']::text[];
    else
      new.rol := old.rol;
      new.roles := old.roles;
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists cercasv_protect_profile_role on public.perfiles;
create trigger cercasv_protect_profile_role
before insert or update of rol, roles on public.perfiles
for each row
execute function public.cercasv_protect_profile_role();
