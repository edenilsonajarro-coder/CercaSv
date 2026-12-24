-- Ciclo de vida de cuentas: acciones administrativas y política automática de inactividad.
-- Las cuentas pasan a pendiente_eliminacion a los 45 días, pero NO se borran automáticamente.
-- La eliminación definitiva requiere revisión administrativa.

create or replace function public.cercasv_admin_set_account_state(
  p_user_id uuid,
  p_action text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_previous text;
  v_next text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_actor is null or not public.cercasv_is_admin() then
    raise exception 'Acceso exclusivo de administrador';
  end if;

  if p_user_id is null or p_action not in ('suspend', 'reactivate') then
    raise exception 'Acción o usuario no válido';
  end if;

  if p_user_id = v_actor then
    raise exception 'No puedes modificar el estado de tu propia cuenta';
  end if;

  if exists (select 1 from public.platform_admins pa where pa.user_id = p_user_id) then
    raise exception 'No se puede modificar una cuenta administradora desde este módulo';
  end if;

  if not exists (select 1 from public.perfiles p where p.id = p_user_id) then
    raise exception 'No se encontró el perfil de la cuenta';
  end if;

  if p_action = 'suspend' then
    if v_reason is null then
      raise exception 'Debes indicar el motivo de la suspensión';
    end if;
    v_next := 'suspendida';
  else
    v_next := 'activa';
  end if;

  select ce.estado into v_previous
  from public.cuentas_estado ce
  where ce.usuario_id = p_user_id
  for update;

  if p_action = 'suspend' then
    insert into public.cuentas_estado (usuario_id, ultima_actividad, estado, suspendida_en, eliminacion_programada_en, actualizada_en)
    values (p_user_id, coalesce((select ce.ultima_actividad from public.cuentas_estado ce where ce.usuario_id = p_user_id), now()), v_next, now(), null, now())
    on conflict (usuario_id) do update
      set estado = excluded.estado,
          suspendida_en = now(),
          eliminacion_programada_en = null,
          actualizada_en = now();
  else
    insert into public.cuentas_estado (usuario_id, ultima_actividad, estado, suspendida_en, eliminacion_programada_en, actualizada_en)
    values (p_user_id, now(), v_next, null, null, now())
    on conflict (usuario_id) do update
      set ultima_actividad = now(),
          estado = 'activa',
          suspendida_en = null,
          eliminacion_programada_en = null,
          actualizada_en = now();
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    v_actor,
    case when p_action = 'suspend' then 'account_suspended' else 'account_reactivated' end,
    'cuenta',
    p_user_id::text,
    jsonb_build_object('previous_state', coalesce(v_previous, 'sin_registro'), 'new_state', v_next, 'reason', v_reason, 'source', 'admin_panel')
  );

  return jsonb_build_object('ok', true, 'estado', v_next);
end;
$$;

revoke all on function public.cercasv_admin_set_account_state(uuid, text, text) from public, anon;
grant execute on function public.cercasv_admin_set_account_state(uuid, text, text) to authenticated;

create or replace function public.cercasv_process_account_inactivity()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_suspended integer := 0;
  v_pending integer := 0;
  v_row record;
begin
  for v_row in
    update public.cuentas_estado ce
       set estado = 'suspendida',
           suspendida_en = now(),
           actualizada_en = now()
     where ce.estado = 'activa'
       and ce.ultima_actividad <= now() - interval '30 days'
       and not exists (select 1 from public.platform_admins pa where pa.user_id = ce.usuario_id)
     returning ce.usuario_id
  loop
    v_suspended := v_suspended + 1;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (null, 'account_auto_suspended', 'cuenta', v_row.usuario_id::text,
            jsonb_build_object('policy_days', 30, 'source', 'daily_cron'));
  end loop;

  for v_row in
    update public.cuentas_estado ce
       set estado = 'pendiente_eliminacion',
           eliminacion_programada_en = coalesce(ce.eliminacion_programada_en, now()),
           actualizada_en = now()
     where ce.estado = 'suspendida'
       and ce.ultima_actividad <= now() - interval '45 days'
       and not exists (select 1 from public.platform_admins pa where pa.user_id = ce.usuario_id)
     returning ce.usuario_id
  loop
    v_pending := v_pending + 1;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (null, 'account_marked_for_deletion', 'cuenta', v_row.usuario_id::text,
            jsonb_build_object('policy_days', 45, 'source', 'daily_cron', 'requires_admin_review', true));
  end loop;

  return jsonb_build_object('suspended', v_suspended, 'pending_deletion', v_pending);
end;
$$;

revoke all on function public.cercasv_process_account_inactivity() from public, anon, authenticated;

do $$
declare
  v_job record;
begin
  for v_job in
    select jobid from cron.job
    where command like '%cercasv_process_account_inactivity%'
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end;
$$;

select cron.schedule(
  'cercasv_account_inactivity_daily',
  '15 9 * * *',
  'select public.cercasv_process_account_inactivity();'
);
