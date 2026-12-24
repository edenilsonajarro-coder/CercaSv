-- Administración · Catálogo global e incidencias de productos
create table if not exists public.product_incidents (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.productos(id) on delete cascade,
 business_id uuid not null references public.negocios(id) on delete cascade,
 reported_by uuid references auth.users(id) on delete set null,
 reason text not null check (char_length(btrim(reason)) between 3 and 160),
 details text,
 status text not null default 'open' check (status in ('open','resolved','dismissed')),
 resolution text,
 created_at timestamptz not null default now(),
 resolved_at timestamptz,
 resolved_by uuid references auth.users(id) on delete set null
);
create index if not exists product_incidents_status_created_idx on public.product_incidents(status,created_at desc);
create index if not exists product_incidents_product_idx on public.product_incidents(product_id,created_at desc);
alter table public.product_incidents enable row level security;
drop policy if exists product_incidents_admin_read on public.product_incidents;
create policy product_incidents_admin_read on public.product_incidents for select to authenticated using (public.cercasv_is_admin());
drop policy if exists product_incidents_admin_insert on public.product_incidents;
create policy product_incidents_admin_insert on public.product_incidents for insert to authenticated with check (public.cercasv_is_admin() and reported_by=auth.uid());
drop policy if exists product_incidents_admin_update on public.product_incidents;
create policy product_incidents_admin_update on public.product_incidents for update to authenticated using (public.cercasv_is_admin()) with check (public.cercasv_is_admin());
grant select,insert,update on public.product_incidents to authenticated;

create or replace function public.cercasv_admin_product_moderate(
 p_product_id uuid,p_action text,p_reason text default null,p_details text default null,p_incident_id uuid default null
) returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_product public.productos%rowtype; v_previous boolean; v_status text;
begin
 if auth.uid() is null or not public.cercasv_is_admin() then raise exception 'Acceso exclusivo de administrador.' using errcode='42501'; end if;
 if p_action not in ('hide','restore','report','resolve','dismiss') then raise exception 'Acción de moderación no válida.' using errcode='22023'; end if;
 select * into v_product from public.productos where id=p_product_id for update;
 if not found then raise exception 'El producto ya no existe.' using errcode='P0002'; end if;
 if p_action in ('hide','restore') then
  v_previous:=v_product.activo;
  update public.productos set activo=(p_action='restore') where id=p_product_id;
  insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
  values(v_product.negocio_id,auth.uid(),'product_'||p_action,'product',p_product_id::text,jsonb_build_object('previous_active',v_previous,'active',p_action='restore','reason',nullif(btrim(coalesce(p_reason,'')),'')));
  return jsonb_build_object('success',true,'action',p_action,'active',p_action='restore');
 end if;
 if p_action='report' then
  if nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'Indica el motivo de la incidencia.' using errcode='22023'; end if;
  insert into public.product_incidents(product_id,business_id,reported_by,reason,details)
  values(v_product.id,v_product.negocio_id,auth.uid(),left(btrim(p_reason),160),nullif(btrim(coalesce(p_details,'')),''));
  insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
  values(v_product.negocio_id,auth.uid(),'product_incident_created','product',p_product_id::text,jsonb_build_object('reason',p_reason));
  return jsonb_build_object('success',true,'action','report');
 end if;
 if p_incident_id is null then raise exception 'Incidencia no válida.' using errcode='22023'; end if;
 v_status:=case when p_action='resolve' then 'resolved' else 'dismissed' end;
 update public.product_incidents set status=v_status,resolution=nullif(btrim(coalesce(p_details,'')),''),resolved_at=now(),resolved_by=auth.uid()
 where id=p_incident_id and product_id=p_product_id and status='open';
 if not found then raise exception 'La incidencia ya fue atendida o no existe.' using errcode='P0002'; end if;
 insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details)
 values(v_product.negocio_id,auth.uid(),'product_incident_'||v_status,'product_incident',p_incident_id::text,jsonb_build_object('resolution',p_details));
 return jsonb_build_object('success',true,'action',v_status);
end;
$function$;
revoke all on function public.cercasv_admin_product_moderate(uuid,text,text,text,uuid) from public;
grant execute on function public.cercasv_admin_product_moderate(uuid,text,text,text,uuid) to authenticated;
