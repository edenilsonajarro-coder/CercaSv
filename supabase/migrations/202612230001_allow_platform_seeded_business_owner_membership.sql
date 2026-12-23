-- Allow the trusted business-creation trigger to seed the initial owner membership.
-- Direct INSERT/UPDATE attempts to assign role='owner' remain protected.
create or replace function public.cercasv_protect_business_owner_membership()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if public.cercasv_is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- The platform's business-creation trigger creates the initial owner
  -- membership as a nested trigger. Direct client attempts remain blocked.
  if tg_op = 'INSERT' and new.role = 'owner' and pg_trigger_depth() > 1 then
    return new;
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
