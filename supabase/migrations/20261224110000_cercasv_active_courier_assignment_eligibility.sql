-- Prevent suspended or review-pending accounts from being assigned delivery work.
-- Keep the eligibility check centralized so manual, automatic and availability
-- queries use the same account lifecycle rule.

create or replace function public.cercasv_user_account_is_active(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_user_id is not null and (
    exists (select 1 from public.platform_admins pa where pa.user_id = p_user_id)
    or exists (
      select 1 from public.cuentas_estado ce
      where ce.usuario_id = p_user_id and ce.estado = 'activa'
    )
  );
$function$;

revoke all on function public.cercasv_user_account_is_active(uuid) from public;
grant execute on function public.cercasv_user_account_is_active(uuid) to authenticated;

do $migration$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_assign_delivery'
    and pg_get_function_identity_arguments(p.oid)='p_order_id uuid, p_courier_email text';
  v_new := replace(v_def,
    '  if v_courier_id is null then' || E'\n' || '    raise exception ''La cuenta indicada no tiene el rol de repartidor'';',
    '  if v_courier_id is null then' || E'\n' || '    raise exception ''La cuenta indicada no tiene el rol de repartidor'';' || E'\n' ||
    '  end if;' || E'\n\n' ||
    '  if not public.cercasv_user_account_is_active(v_courier_id) then' || E'\n' ||
    '    raise exception ''La cuenta del repartidor está suspendida o pendiente de revisión'';' );
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_assign_delivery'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_reassign_delivery';
  v_new := replace(v_def,
    '  if v_courier_id is null then' || E'\n' || '    raise exception ''La cuenta indicada no tiene el rol de repartidor'';',
    '  if v_courier_id is null then' || E'\n' || '    raise exception ''La cuenta indicada no tiene el rol de repartidor'';' || E'\n' ||
    '  end if;' || E'\n\n' ||
    '  if not public.cercasv_user_account_is_active(v_courier_id) then' || E'\n' ||
    '    raise exception ''La cuenta del repartidor está suspendida o pendiente de revisión'';' );
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_reassign_delivery'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_assign_delivery_by_id';
  v_new := replace(v_def,
    ' if not exists(select 1 from public.courier_presence cp',
    ' if not public.cercasv_user_account_is_active(p_courier_id) then raise exception ''La cuenta del repartidor está suspendida o pendiente de revisión''; end if;' || E'\n' ||
    ' if not exists(select 1 from public.courier_presence cp');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_assign_delivery_by_id'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_auto_assign_delivery';
  v_new := replace(v_def,
    '  where cp.is_online=true and cp.is_available=true',
    '  where public.cercasv_user_account_is_active(p.id)' || E'\n' ||
    '    and cp.is_online=true and cp.is_available=true');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_auto_assign_delivery'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_get_available_couriers';
  v_new := replace(v_def,
    '  where (' || E'\n' || '   (((ra.status',
    '  where public.cercasv_user_account_is_active(p.id)' || E'\n' ||
    '   and (' || E'\n' || '   (((ra.status');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_get_available_couriers'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_delivery_available_for_checkout';
  v_new := replace(v_def,
    '  where (' || E'\n' || '    (ra.status',
    '  where public.cercasv_user_account_is_active(p.id)' || E'\n' ||
    '    and (' || E'\n' || '    (ra.status');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_delivery_available_for_checkout'; end if;
  execute v_new;

  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='cercasv_can_reject_delivery';
  v_new := replace(v_def,
    ' where (' || E'\n' || '  (' || E'\n' || '   (',
    ' where public.cercasv_user_account_is_active(p.id)' || E'\n' ||
    '  and (' || E'\n' || '  (' || E'\n' || '   (');
  if v_new = v_def then raise exception 'No se pudo parchear cercasv_can_reject_delivery'; end if;
  execute v_new;
end;
$migration$;
