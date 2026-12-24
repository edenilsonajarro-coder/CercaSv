-- Reject null account actions instead of interpreting them as reactivation.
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

  if p_user_id is null or p_action is null or p_action not in ('suspend', 'reactivate') then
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
