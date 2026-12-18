create table if not exists public.courier_presence (
 user_id uuid primary key references auth.users(id) on delete cascade,
 is_online boolean not null default false,
 is_available boolean not null default false,
 last_seen timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.courier_presence add column if not exists is_online boolean not null default false;
alter table public.courier_presence add column if not exists last_seen timestamptz not null default now();
alter table public.courier_presence enable row level security;
drop policy if exists courier_presence_read_self on public.courier_presence;
create policy courier_presence_read_self on public.courier_presence for select to authenticated using (user_id=auth.uid());
drop policy if exists courier_presence_read_business on public.courier_presence;
create policy courier_presence_read_business on public.courier_presence for select to authenticated using (
 exists(select 1 from public.delivery_assignments da where da.courier_id=courier_presence.user_id and public.cercasv_has_business_role(da.business_id,array['owner','admin','operator','orders']))
 or exists(select 1 from public.business_memberships bm where bm.user_id=courier_presence.user_id and bm.active and bm.role='courier' and public.cercasv_has_business_role(bm.business_id,array['owner','admin','operator','orders']))
);
create index if not exists courier_presence_fresh_idx on public.courier_presence(last_seen desc) where is_online=true and is_available=true;
create or replace function public.cercasv_set_courier_presence(p_is_online boolean,p_is_available boolean default false)
returns void language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Debes iniciar sesión'; end if;
 if not exists(select 1 from public.perfiles p where p.id=v_user and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])) or exists(select 1 from public.business_memberships bm where bm.user_id=v_user and bm.active and bm.role='courier'))) then
  raise exception 'Tu cuenta no está habilitada como repartidor';
 end if;
 insert into public.courier_presence(user_id,is_online,is_available,last_seen,updated_at)
 values(v_user,p_is_online,p_is_online and p_is_available,now(),now())
 on conflict(user_id) do update set is_online=excluded.is_online,is_available=excluded.is_available,last_seen=now(),updated_at=now();
end $$;
revoke all on function public.cercasv_set_courier_presence(boolean,boolean) from public;
grant execute on function public.cercasv_set_courier_presence(boolean,boolean) to authenticated;
create or replace function public.cercasv_get_available_couriers(p_business_id uuid)
returns table(courier_id uuid,full_name text,fleet_type text,active_deliveries integer,last_seen timestamptz)
language plpgsql stable security definer set search_path=''
as $$
declare v_mode text;
begin
 if auth.uid() is null or not public.cercasv_has_business_role(p_business_id,array['owner','admin','operator','orders']) then raise exception 'No tienes permiso para consultar repartidores de este negocio'; end if;
 select b.delivery_dispatch_mode into v_mode from public.negocios b where b.id=p_business_id;
 if v_mode is null then raise exception 'Negocio no encontrado'; end if;
 return query
 with candidates as (
  select p.id,p.nombre_completo,case when ra.status='approved' then 'platform' else 'business' end::text as fleet,cp.last_seen,
   (select count(*)::integer from public.delivery_assignments da where da.courier_id=p.id and da.status in ('assigned','accepted','picked_up')) as active_count
  from public.perfiles p join public.courier_presence cp on cp.user_id=p.id
  left join lateral(select r.status from public.rider_applications r where r.user_id=p.id order by r.updated_at desc limit 1) ra on true
  where cp.is_online and cp.is_available and cp.last_seen>now()-interval '90 seconds'
   and ((ra.status='approved' and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))) and v_mode in ('open','mixed'))
    or (exists(select 1 from public.business_memberships bm where bm.business_id=p_business_id and bm.user_id=p.id and bm.active and bm.role='courier') and v_mode in ('team','mixed')))
 )
 select c.id,c.nombre_completo,c.fleet,c.active_count,c.last_seen from candidates c where c.active_count=0 order by case c.fleet when 'business' then 0 else 1 end,c.nombre_completo;
end $$;
revoke all on function public.cercasv_get_available_couriers(uuid) from public;
grant execute on function public.cercasv_get_available_couriers(uuid) to authenticated;
create or replace function public.cercasv_assign_delivery_by_id(p_order_id uuid,p_courier_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_order public.pedidos%rowtype; v_mode text; v_fleet text; v_assignment uuid; v_old public.delivery_assignments%rowtype;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 select * into v_order from public.pedidos where id=p_order_id for update;
 if not found or not public.cercasv_has_business_role(v_order.negocio_id,array['owner','admin','operator','orders']) then raise exception 'Pedido no encontrado o no tienes permiso para asignarlo'; end if;
 if v_order.metodo_entrega<>'delivery' or v_order.estado not in ('preparando','en_camino') then raise exception 'Solo puedes asignar pedidos delivery en preparación o en camino'; end if;
 select delivery_dispatch_mode into v_mode from public.negocios where id=v_order.negocio_id;
 if exists(select 1 from public.delivery_assignments where order_id=p_order_id and status='picked_up') then raise exception 'El pedido ya fue recogido y no se puede reasignar'; end if;
 select * into v_old from public.delivery_assignments where order_id=p_order_id and status in ('assigned','accepted') order by assigned_at desc limit 1 for update;
 if found and v_old.courier_id=p_courier_id then raise exception 'Ese repartidor ya está asignado'; end if;
 if not exists(select 1 from public.courier_presence cp where cp.user_id=p_courier_id and cp.is_online and cp.is_available and cp.last_seen>now()-interval '90 seconds') then raise exception 'El repartidor está desconectado o no disponible'; end if;
 if exists(select 1 from public.delivery_assignments da where da.courier_id=p_courier_id and da.status in ('assigned','accepted','picked_up') and da.order_id<>p_order_id) then raise exception 'El repartidor ya tiene una entrega activa'; end if;
 if exists(select 1 from public.perfiles p join public.rider_applications ra on ra.user_id=p.id where p.id=p_courier_id and ra.status='approved' and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))) then
  v_fleet:='platform'; if v_mode not in ('open','mixed') then raise exception 'Este negocio no tiene habilitada la flota CercaSV'; end if;
 elsif exists(select 1 from public.business_memberships bm where bm.business_id=v_order.negocio_id and bm.user_id=p_courier_id and bm.active and bm.role='courier') then
  v_fleet:='business'; if v_mode not in ('team','mixed') then raise exception 'Este negocio no tiene habilitada su flota privada'; end if;
 else raise exception 'El usuario no pertenece a una flota autorizada para este negocio'; end if;
 if v_old.id is not null then update public.delivery_assignments set status='cancelled',updated_at=now() where id=v_old.id; end if;
 insert into public.delivery_assignments(business_id,order_id,courier_id,assigned_by,status) values(v_order.negocio_id,v_order.id,p_courier_id,auth.uid(),'assigned') returning id into v_assignment;
 insert into public.audit_logs(business_id,actor_id,action,entity_type,entity_id,details) values(v_order.negocio_id,auth.uid(),case when v_old.id is null then 'delivery_assigned' else 'delivery_reassigned' end,'delivery_assignment',v_assignment::text,jsonb_build_object('order_id',v_order.id,'courier_id',p_courier_id,'fleet_type',v_fleet,'previous_assignment_id',v_old.id));
 return v_assignment;
end $$;
revoke all on function public.cercasv_assign_delivery_by_id(uuid,uuid) from public;
grant execute on function public.cercasv_assign_delivery_by_id(uuid,uuid) to authenticated;
create or replace function public.cercasv_add_business_member(p_business_id uuid,p_email text,p_role text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user_id uuid;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 if p_role not in ('admin','operator','inventory','orders','finance','courier') then raise exception 'Rol no permitido'; end if;
 if not public.cercasv_can_manage_business_memberships(p_business_id) then raise exception 'No tienes permisos para administrar este negocio'; end if;
 select p.id into v_user_id from public.perfiles p where lower(trim(p.correo))=lower(trim(p_email)) limit 1;
 if v_user_id is null then raise exception 'No existe una cuenta registrada con ese correo'; end if;
 if p_role='courier' and exists(select 1 from public.perfiles pf where pf.id=v_user_id and (pf.rol='repartidor' or 'repartidor'=any(coalesce(pf.roles,array[]::text[])))) then raise exception 'Esta cuenta ya pertenece a la flota de CercaSV; no la registres también como repartidor privado'; end if;
 insert into public.business_memberships(business_id,user_id,role,active,created_by) values(p_business_id,v_user_id,p_role,true,auth.uid())
 on conflict(business_id,user_id) do update set role=excluded.role,active=true,created_by=auth.uid();
 return v_user_id;
end $$;
revoke all on function public.cercasv_add_business_member(uuid,text,text) from public;
grant execute on function public.cercasv_add_business_member(uuid,text,text) to authenticated;
