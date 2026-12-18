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
  select p.id,p.nombre_completo,
   case when ra.status='approved' and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))) then 'platform' else 'business' end::text as fleet,
   cp.last_seen,
   (select count(*)::integer from public.delivery_assignments da where da.courier_id=p.id and da.status in ('assigned','accepted','picked_up')) as active_count
  from public.perfiles p join public.courier_presence cp on cp.user_id=p.id
  left join lateral(select r.status from public.rider_applications r where r.user_id=p.id order by r.updated_at desc limit 1) ra on true
  where cp.is_online and cp.is_available and cp.last_seen>now()-interval '90 seconds'
   and ((ra.status='approved' and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))) and v_mode in ('open','mixed'))
    or (not (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
     and exists(select 1 from public.business_memberships bm where bm.business_id=p_business_id and bm.user_id=p.id and bm.active and bm.role='courier')
     and v_mode in ('team','mixed')))
 )
 select c.id,c.nombre_completo,c.fleet,c.active_count,c.last_seen from candidates c where c.active_count=0 order by case c.fleet when 'business' then 0 else 1 end,c.nombre_completo;
end $$;
