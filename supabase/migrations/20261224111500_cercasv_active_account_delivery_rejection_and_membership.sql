-- Keep delivery rejection fleet-size logic consistent with active courier eligibility.
-- Do not add suspended accounts to new business memberships.

do $migration$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_update_delivery_assignment';
  v_new := replace(v_def,
    '      where (' || E'\n' || '        (' || E'\n' || '          (',
    '      where public.cercasv_user_account_is_active(p.id)' || E'\n' ||
    '        and (' || E'\n' || '        (' || E'\n' || '          (');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_update_delivery_assignment'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_add_business_member';
  v_new := replace(v_def,
    ' if v_user_id is null then raise exception ''No existe una cuenta registrada con ese correo''; end if;',
    ' if v_user_id is null then raise exception ''No existe una cuenta registrada con ese correo''; end if;' || E'\n' ||
    ' if not public.cercasv_user_account_is_active(v_user_id) then raise exception ''La cuenta está suspendida o pendiente de revisión''; end if;');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_add_business_member'; end if;
  execute v_new;
end;
$migration$;
