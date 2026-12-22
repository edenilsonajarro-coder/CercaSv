-- Secure proof of delivery: buyer-only code validated inside the database.
begin;
create extension if not exists pgcrypto with schema extensions;
create table if not exists public.delivery_confirmation_codes (order_id uuid primary key references public.pedidos(id) on delete cascade,buyer_id uuid not null references auth.users(id) on delete cascade,code text not null check (code ~ '^[0-9]{6}$'),created_at timestamptz not null default now(),confirmed_at timestamptz,failed_attempts integer not null default 0,locked_until timestamptz);
alter table public.delivery_confirmation_codes enable row level security;
revoke all on public.delivery_confirmation_codes from anon,authenticated;
grant select on public.delivery_confirmation_codes to authenticated;
drop policy if exists delivery_confirmation_codes_buyer_read on public.delivery_confirmation_codes;
create policy delivery_confirmation_codes_buyer_read on public.delivery_confirmation_codes for select to authenticated using (buyer_id=(select auth.uid()));
create or replace function public.cercasv_create_delivery_confirmation_code() returns trigger language plpgsql security definer set search_path='' as $function$ declare v_code text; begin if new.metodo_entrega='delivery' and new.estado='en_camino' and old.estado is distinct from new.estado then v_code:=lpad(((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint % 1000000)::text),6,'0'); insert into public.delivery_confirmation_codes(order_id,buyer_id,code) values(new.id,new.comprador_id,v_code) on conflict(order_id) do update set buyer_id=excluded.buyer_id,code=excluded.code,created_at=now(),confirmed_at=null,failed_attempts=0,locked_until=null; end if; return new; end; $function$;
revoke all on function public.cercasv_create_delivery_confirmation_code() from public,anon,authenticated;
drop trigger if exists cercasv_create_delivery_confirmation_code on public.pedidos;
create trigger cercasv_create_delivery_confirmation_code after update of estado on public.pedidos for each row execute function public.cercasv_create_delivery_confirmation_code();
drop function if exists public.cercasv_update_delivery_assignment(uuid,text,text);
drop function if exists public.cercasv_update_delivery_assignment(uuid,text,text,text);
create function public.cercasv_update_delivery_assignment(p_assignment_id uuid,p_new_status text,p_notes text default null,p_confirmation_code text default null) returns boolean language plpgsql security definer set search_path='public' as $function$ declare v_assignment public.delivery_assignments%rowtype; v_order public.pedidos%rowtype; v_allowed boolean:=false; v_code text; begin
if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
select * into v_assignment from public.delivery_assignments where id=p_assignment_id for update; if not found or v_assignment.courier_id<>auth.uid() then raise exception 'Reparto no encontrado o no asignado a tu cuenta'; end if;
select * into v_order from public.pedidos where id=v_assignment.order_id and negocio_id=v_assignment.business_id for update; if not found then raise exception 'No se encontró el pedido asociado'; end if;
if p_new_status='accepted' then v_allowed:=v_assignment.status='assigned' and v_order.metodo_entrega='delivery' and v_order.estado in ('aceptado','preparando','en_camino'); elsif p_new_status='rejected' then v_allowed:=v_assignment.status in ('assigned','accepted') and v_order.metodo_entrega='delivery' and v_order.estado in ('preparando','en_camino'); elsif p_new_status='picked_up' then v_allowed:=v_assignment.status='accepted' and v_order.metodo_entrega='delivery' and v_order.estado='en_camino'; elsif p_new_status='delivered' then v_allowed:=v_assignment.status='picked_up' and v_order.metodo_entrega='delivery' and v_order.estado='en_camino'; elsif p_new_status='incident' then v_allowed:=v_assignment.status in ('assigned','accepted','picked_up'); end if;
if not v_allowed then raise exception 'No puedes realizar ese cambio desde el estado actual'; end if;
if p_new_status in ('rejected','incident') and nullif(trim(coalesce(p_notes,'')),'') is null then raise exception 'Debes indicar el motivo'; end if; if p_notes is not null and length(trim(p_notes))>1000 then raise exception 'La nota no puede superar 1000 caracteres'; end if;
if p_new_status='delivered' then
  select code,failed_attempts,locked_until into v_code,v_failed_attempts,v_locked_until from public.delivery_confirmation_codes where order_id=v_order.id and buyer_id=v_order.comprador_id and confirmed_at is null for update;
  if v_code is null or v_locked_until>now() or nullif(trim(p_confirmation_code),'') is null or trim(p_confirmation_code) !~ '^[0-9]{6}
update public.delivery_assignments set status=p_new_status,notes=coalesce(nullif(trim(p_notes),''),notes),updated_at=now() where id=p_assignment_id;
if p_new_status='delivered' then update public.pedidos set estado='entregado',actualizado_en=now() where id=v_order.id and estado='en_camino'; end if;
insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details) values(v_assignment.business_id,auth.uid(),'delivery_assignment_'||p_new_status,'delivery_assignment',p_assignment_id::text,jsonb_build_object('order_id',v_assignment.order_id,'notes',nullif(trim(p_notes),''),'confirmation_validated',p_new_status='delivered'));
return true;
end; $function$;
revoke all on function public.cercasv_update_delivery_assignment(uuid,text,text,text) from public,anon;
grant execute on function public.cercasv_update_delivery_assignment(uuid,text,text,text) to authenticated;
-- Orders can already be en_camino before a courier is assigned.
create or replace function public.cercasv_create_code_for_new_delivery_assignment() returns trigger language plpgsql security definer set search_path='' as $function$ declare v_order public.pedidos%rowtype; v_code text; begin
select * into v_order from public.pedidos where id=new.order_id and negocio_id=new.business_id;
if found and v_order.metodo_entrega='delivery' and v_order.estado='en_camino' then
v_code:=lpad(((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint % 1000000)::text),6,'0');
insert into public.delivery_confirmation_codes(order_id,buyer_id,code) values(v_order.id,v_order.comprador_id,v_code) on conflict(order_id) do nothing;
end if; return new; end; $function$;
revoke all on function public.cercasv_create_code_for_new_delivery_assignment() from public,anon,authenticated;
drop trigger if exists cercasv_create_code_for_new_delivery_assignment on public.delivery_assignments;
create trigger cercasv_create_code_for_new_delivery_assignment after insert on public.delivery_assignments for each row execute function public.cercasv_create_code_for_new_delivery_assignment();
insert into public.delivery_confirmation_codes(order_id,buyer_id,code)
select p.id,p.comprador_id,lpad(((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint % 1000000)::text),6,'0')
from public.pedidos p where p.metodo_entrega='delivery' and p.estado='en_camino'
and exists(select 1 from public.delivery_assignments da where da.order_id=p.id and da.status in ('assigned','accepted','picked_up'))
on conflict(order_id) do nothing;
commit; or trim(p_confirmation_code)<>v_code then
   if v_code is not null and (v_locked_until is null or v_locked_until<=now()) then
    update public.delivery_confirmation_codes set failed_attempts=failed_attempts+1,locked_until=case when failed_attempts+1>=5 then now()+interval '15 minutes' else null end where order_id=v_order.id;
   end if;
   return false;
  end if;
  update public.delivery_confirmation_codes set confirmed_at=now(),failed_attempts=0,locked_until=null where order_id=v_order.id and confirmed_at is null;
 end if;
update public.delivery_assignments set status=p_new_status,notes=coalesce(nullif(trim(p_notes),''),notes),updated_at=now() where id=p_assignment_id;
if p_new_status='delivered' then update public.pedidos set estado='entregado',actualizado_en=now() where id=v_order.id and estado='en_camino'; end if;
insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details) values(v_assignment.business_id,auth.uid(),'delivery_assignment_'||p_new_status,'delivery_assignment',p_assignment_id::text,jsonb_build_object('order_id',v_assignment.order_id,'notes',nullif(trim(p_notes),''),'confirmation_validated',p_new_status='delivered'));
end; $function$;
revoke all on function public.cercasv_update_delivery_assignment(uuid,text,text,text) from public,anon;
grant execute on function public.cercasv_update_delivery_assignment(uuid,text,text,text) to authenticated;
-- Orders can already be en_camino before a courier is assigned.
create or replace function public.cercasv_create_code_for_new_delivery_assignment() returns trigger language plpgsql security definer set search_path='' as $function$ declare v_order public.pedidos%rowtype; v_code text; begin
select * into v_order from public.pedidos where id=new.order_id and negocio_id=new.business_id;
if found and v_order.metodo_entrega='delivery' and v_order.estado='en_camino' then
v_code:=lpad(((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint % 1000000)::text),6,'0');
insert into public.delivery_confirmation_codes(order_id,buyer_id,code) values(v_order.id,v_order.comprador_id,v_code) on conflict(order_id) do nothing;
end if; return new; end; $function$;
revoke all on function public.cercasv_create_code_for_new_delivery_assignment() from public,anon,authenticated;
drop trigger if exists cercasv_create_code_for_new_delivery_assignment on public.delivery_assignments;
create trigger cercasv_create_code_for_new_delivery_assignment after insert on public.delivery_assignments for each row execute function public.cercasv_create_code_for_new_delivery_assignment();
insert into public.delivery_confirmation_codes(order_id,buyer_id,code)
select p.id,p.comprador_id,lpad(((('x'||encode(extensions.gen_random_bytes(4),'hex'))::bit(32)::bigint % 1000000)::text),6,'0')
from public.pedidos p where p.metodo_entrega='delivery' and p.estado='en_camino'
and exists(select 1 from public.delivery_assignments da where da.order_id=p.id and da.status in ('assigned','accepted','picked_up'))
on conflict(order_id) do nothing;
commit;