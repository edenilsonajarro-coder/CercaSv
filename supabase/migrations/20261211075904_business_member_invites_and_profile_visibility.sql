-- Let business owners/admins see only profiles already belonging to
-- businesses they manage, and add collaborators by exact account email.

drop policy if exists perfiles_read_business_members on public.perfiles;
create policy perfiles_read_business_members
on public.perfiles
for select to authenticated
using (
  exists (
    select 1
    from public.business_memberships bm
    where bm.user_id = perfiles.id
      and public.cercasv_can_manage_business_memberships(bm.business_id)
  )
);

create or replace function public.cercasv_add_business_member(
  p_business_id uuid,
  p_email text,
  p_role text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if p_role not in ('admin','operator','inventory','orders','finance') then
    raise exception 'Rol no permitido';
  end if;

  if not public.cercasv_can_manage_business_memberships(p_business_id) then
    raise exception 'No tienes permisos para administrar este negocio';
  end if;

  select p.id into v_user_id
  from public.perfiles p
  where lower(trim(p.correo)) = lower(trim(p_email))
  limit 1;

  if v_user_id is null then
    raise exception 'No existe una cuenta registrada con ese correo';
  end if;

  insert into public.business_memberships(
    business_id,user_id,role,active,created_by
  ) values (
    p_business_id,v_user_id,p_role,true,auth.uid()
  )
  on conflict (business_id,user_id)
  do update set
    role = excluded.role,
    active = true,
    created_by = auth.uid();

  return v_user_id;
end;
$function$;

revoke all on function public.cercasv_add_business_member(uuid,text,text) from public, anon;
grant execute on function public.cercasv_add_business_member(uuid,text,text) to authenticated;

comment on function public.cercasv_add_business_member(uuid,text,text) is
'Adds or reactivates a registered user in a business by exact email, restricted to business owners/admins and non-owner roles.';
