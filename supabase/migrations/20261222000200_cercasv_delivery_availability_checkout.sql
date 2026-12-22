create or replace function public.cercasv_delivery_available_for_checkout(p_business_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path=''
as $$
declare
 v_mode text;
 v_has_platform_courier boolean;
begin
 if auth.uid() is null then
  raise exception 'Debes iniciar sesión para consultar la disponibilidad de entrega';
 end if;
 select n.delivery_dispatch_mode
 into v_mode
 from public.negocios n
 where n.id=p_business_id and n.estado='aprobado'
   and 'delivery'=any(coalesce(n.metodos_entrega,array[]::text[]));
 if not found then return false; end if;

 -- La flota propia del negocio no depende de la disponibilidad de CercaSV.
 if v_mode in ('team','mixed') then return true; end if;
 if v_mode<>'open' then return false; end if;

 select exists(
  select 1
  from public.courier_presence cp
  join public.perfiles p on p.id=cp.user_id
  join lateral (
   select ra.status from public.rider_applications ra
   where ra.user_id=p.id order by ra.updated_at desc limit 1
  ) ra on true
  where ra.status='approved'
    and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[])))
    and cp.is_online=true and cp.is_available=true
    and cp.last_seen>now()-interval '90 seconds'
    and not exists(
     select 1 from public.delivery_assignments da
     where da.courier_id=cp.user_id
       and da.status in ('assigned','accepted','picked_up')
    )
 ) into v_has_platform_courier;
 return coalesce(v_has_platform_courier,false);
end;
$$;

revoke all on function public.cercasv_delivery_available_for_checkout(uuid) from public,anon;
grant execute on function public.cercasv_delivery_available_for_checkout(uuid) to authenticated;
