create or replace function public.cercasv_admin_review_business(
 p_business_id uuid,
 p_decision text,
 p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
 v_business public.negocios%rowtype;
 v_reason text:=nullif(btrim(coalesce(p_reason,'')),'');
 v_action text;
begin
 if auth.uid() is null or not public.cercasv_is_admin() then
  raise exception 'Acceso exclusivo de administrador.' using errcode='42501';
 end if;
 if p_decision not in ('aprobado','rechazado') then
  raise exception 'Decisión no válida.' using errcode='22023';
 end if;
 if p_decision='rechazado' and v_reason is null then
  raise exception 'El rechazo requiere un motivo.' using errcode='22023';
 end if;
 select * into v_business from public.negocios where id=p_business_id for update;
 if not found then
  return jsonb_build_object('success',false,'message','El negocio ya no existe.');
 end if;
 if v_business.estado<>'pendiente' then
  return jsonb_build_object('success',false,'message','La solicitud ya fue procesada. Actualiza la lista para ver su estado.');
 end if;
 update public.negocios set estado=p_decision where id=p_business_id;
 v_action:=case when p_decision='aprobado' then 'business_approved' else 'business_rejected' end;
 insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
 values(p_business_id,auth.uid(),v_action,'business',p_business_id::text,jsonb_build_object('previous_status','pendiente','new_status',p_decision,'reason',v_reason));
 insert into public.notificaciones(usuario_id,tipo,titulo,mensaje)
 values(v_business.propietario_id,v_action,case when p_decision='aprobado' then 'Tu negocio fue aprobado' else 'Tu solicitud necesita correcciones' end,
 case when p_decision='aprobado' then 'Tu negocio '+v_business.nombre+' ya fue aprobado y puede comenzar a operar en CercaSv.' else 'La solicitud de '+v_business.nombre+' no fue aprobada. Motivo: '+v_reason end);
 return jsonb_build_object('success',true,'business_id',p_business_id,'status',p_decision);
end;
$$;

revoke all on function public.cercasv_admin_review_business(uuid,text,text) from public,anon;
grant execute on function public.cercasv_admin_review_business(uuid,text,text) to authenticated;
