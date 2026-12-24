-- Prevent suspended accounts from using courier-only read helpers.
do $migration$
declare v_def text; v_new text;
begin
 select pg_get_functiondef(p.oid) into v_def
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='cercasv_can_reject_delivery';
 v_new := replace(v_def,
   ' if auth.uid() is null then raise exception ''Debes iniciar sesión''; end if;',
   ' perform public.cercasv_require_active_account();');
 if v_new=v_def then raise exception 'No se pudo proteger cercasv_can_reject_delivery'; end if;
 execute v_new;

 select pg_get_functiondef(p.oid) into v_def
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='cercasv_get_courier_work_session';
 v_new := replace(v_def,
   ' if v_uid is null then raise exception ''Debes iniciar sesión.''; end if;',
   ' perform public.cercasv_require_active_account();');
 if v_new=v_def then raise exception 'No se pudo proteger cercasv_get_courier_work_session'; end if;
 execute v_new;
end;
$migration$;
