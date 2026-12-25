create or replace function public.cercasv_process_account_inactivity()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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
       and ce.suspendida_en <= now() - interval '15 days'
       and not exists (select 1 from public.platform_admins pa where pa.user_id = ce.usuario_id)
       and (
         select al.action
         from public.audit_logs al
         where al.entity_type = 'cuenta'
           and al.entity_id = ce.usuario_id::text
           and al.action in ('account_suspended', 'account_auto_suspended', 'account_reactivated')
         order by al.created_at desc, al.id desc
         limit 1
       ) = 'account_auto_suspended'
     returning ce.usuario_id
  loop
    v_pending := v_pending + 1;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (null, 'account_marked_for_deletion', 'cuenta', v_row.usuario_id::text,
            jsonb_build_object('policy_days', 45, 'source', 'daily_cron', 'requires_admin_review', true));
  end loop;

  return jsonb_build_object('suspended', v_suspended, 'pending_deletion', v_pending);
end;
$function$;

revoke all on function public.cercasv_process_account_inactivity() from public, anon, authenticated;
