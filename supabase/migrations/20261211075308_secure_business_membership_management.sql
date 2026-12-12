-- Allow business owners/managers to administer non-owner memberships.
-- Ownership remains controlled by platform administrators.

drop policy if exists business_memberships_read_managed_business on public.business_memberships;
create policy business_memberships_read_managed_business
on public.business_memberships
for select to authenticated
using (
  public.cercasv_has_business_role(
    business_id,
    array['owner','admin']::text[]
  )
);

drop policy if exists business_memberships_platform_admin_all on public.business_memberships;
create policy business_memberships_platform_admin_all
on public.business_memberships
for all to authenticated
using (public.cercasv_is_admin())
with check (public.cercasv_is_admin());

drop policy if exists business_memberships_insert_managers on public.business_memberships;
create policy business_memberships_insert_managers
on public.business_memberships
for insert to authenticated
with check (
  created_by = auth.uid()
  and role <> 'owner'
  and public.cercasv_has_business_role(
    business_id,
    array['owner','admin']::text[]
  )
);

drop policy if exists business_memberships_update_managers on public.business_memberships;
create policy business_memberships_update_managers
on public.business_memberships
for update to authenticated
using (
  role <> 'owner'
  and public.cercasv_has_business_role(
    business_id,
    array['owner','admin']::text[]
  )
)
with check (
  role <> 'owner'
  and public.cercasv_has_business_role(
    business_id,
    array['owner','admin']::text[]
  )
);

drop policy if exists business_memberships_delete_managers on public.business_memberships;
create policy business_memberships_delete_managers
on public.business_memberships
for delete to authenticated
using (
  role <> 'owner'
  and public.cercasv_has_business_role(
    business_id,
    array['owner','admin']::text[]
  )
);

create or replace function public.cercasv_protect_business_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if public.cercasv_is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'INSERT' then
    if new.role = 'owner' then
      raise exception 'Solo la plataforma puede asignar la propiedad del negocio';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.role = 'owner' then
      raise exception 'La membresía del propietario está protegida';
    end if;
    if new.role = 'owner' then
      raise exception 'Solo la plataforma puede asignar la propiedad del negocio';
    end if;
    if new.business_id is distinct from old.business_id
       or new.user_id is distinct from old.user_id then
      raise exception 'No se puede transferir una membresía cambiando sus identificadores';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.role = 'owner' then
      raise exception 'La membresía del propietario está protegida';
    end if;
    return old;
  end if;

  return null;
end;
$function$;

revoke all on function public.cercasv_protect_business_owner_membership() from public, anon, authenticated;

drop trigger if exists cercasv_protect_business_owner_membership on public.business_memberships;
create trigger cercasv_protect_business_owner_membership
before insert or update or delete on public.business_memberships
for each row
execute function public.cercasv_protect_business_owner_membership();
