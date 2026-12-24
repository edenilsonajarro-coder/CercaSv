create or replace function public.cercasv_initialize_account_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.cuentas_estado (
    usuario_id,
    ultima_actividad,
    estado,
    actualizada_en
  )
  values (
    new.id,
    now(),
    'activa',
    now()
  )
  on conflict (usuario_id) do nothing;

  return new;
end;
$function$;

revoke all on function public.cercasv_initialize_account_state() from public;

drop trigger if exists cercasv_initialize_account_state_after_profile_insert on public.perfiles;

create trigger cercasv_initialize_account_state_after_profile_insert
after insert on public.perfiles
for each row
execute function public.cercasv_initialize_account_state();