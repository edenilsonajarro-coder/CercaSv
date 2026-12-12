create or replace function public.cercasv_validate_courier_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.role = 'courier' and not exists (
    select 1
    from public.perfiles pf
    where pf.id = new.user_id
      and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
  ) then
    raise exception 'La cuenta debe tener el rol global de repartidor antes de habilitarla para un negocio';
  end if;
  return new;
end;
$function$;

revoke all on function public.cercasv_validate_courier_membership() from public, anon, authenticated;

drop trigger if exists cercasv_validate_courier_membership on public.business_memberships;
create trigger cercasv_validate_courier_membership
before insert or update of role, user_id
on public.business_memberships
for each row
execute function public.cercasv_validate_courier_membership();
