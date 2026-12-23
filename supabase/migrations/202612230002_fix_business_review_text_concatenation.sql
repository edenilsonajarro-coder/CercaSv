-- Fix invalid text concatenation in business review notifications.
-- PostgreSQL text concatenation uses ||, not +.
create or replace function public.cercasv_admin_review_business(
 p_business_id uuid,
 p_decision text,
 p_reason text default null,
 p_observations text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
 v_business public.negocios%rowtype;
 v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
 v_notes text := nullif(btrim(coalesce(p_observations,'')),'');
 v_action text;
 v_message text;
begin
 if auth.uid() is null or not public.cercasv_is_admin() then
  raise exception 'Acceso exclusivo de administrador.' using errcode='42501';
 end if;
 if p_decision not in ('aprobado','requiere_correccion','rechazado') then
  raise exception 'Decisión no válida.' using errcode='22023';
 end if;
 if p_decision in ('requiere_correccion','rechazado') and v_reason is null then
  raise exception 'Debes indicar un motivo.' using errcode='22023';
 end if;
 select * into v_business from public.negocios where id=p_business_id for update;
 if not found then
  return jsonb_build_object('success',false,'message','El negocio ya no existe.');
 end if;
 if v_business.estado not in ('pendiente','requiere_correccion') then
  return jsonb_build_object('success',false,'message','La solicitud ya fue procesada.');
 end if;
 update public.negocios
 set estado=p_decision,
     revision_motivo=case when p_decision='requiere_correccion' then v_reason else null end,
     revision_observaciones=case when p_decision='requiere_correccion' then v_notes else null end,
     revision_actualizada_en=now()
 where id=p_business_id;
 insert into public.negocio_revision_historial(negocio_id,actor_id,estado_anterior,estado_nuevo,motivo,observaciones)
 values(p_business_id,auth.uid(),v_business.estado,p_decision,v_reason,v_notes);
 v_action:=case p_decision
  when 'aprobado' then 'business_approved'
  when 'requiere_correccion' then 'business_correction_requested'
  else 'business_rejected' end;
 insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
 values(p_business_id,auth.uid(),v_action,'business',p_business_id::text,
  jsonb_build_object('previous_status',v_business.estado,'new_status',p_decision,'reason',v_reason,'observations',v_notes));
 v_message:=case p_decision
  when 'aprobado' then 'Tu negocio ' || v_business.nombre || ' ya fue aprobado y puede comenzar a operar en CercaSv.'
  when 'requiere_correccion' then 'Revisa y corrige tu solicitud de ' || v_business.nombre || '. Motivo: ' || v_reason ||
    case when v_notes is not null then '. Observaciones: ' || v_notes else '' end
  else 'La solicitud de ' || v_business.nombre || ' fue rechazada de forma definitiva. Motivo: ' || v_reason
 end;
 insert into public.notificaciones(usuario_id,tipo,titulo,mensaje)
 values(v_business.propietario_id,v_action,
  case p_decision when 'aprobado' then 'Tu negocio fue aprobado'
   when 'requiere_correccion' then 'Tu solicitud necesita correcciones'
   else 'Tu solicitud fue rechazada' end,
  v_message);
 return jsonb_build_object('success',true,'business_id',p_business_id,'status',p_decision);
end;
$function$;

create or replace function public.cercasv_admin_review_business(
 p_business_id uuid,
 p_decision text,
 p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
begin
 return public.cercasv_admin_review_business(p_business_id,p_decision,p_reason,null::text);
end;
$function$;
