create or replace function public.cercasv_delivery_available_for_checkout(p_business_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
 v_mode text;
 v_has_platform_courier boolean;
begin
 if auth.uid() is null then
  raise exception 'Debes iniciar sesión para consultar la disponibilidad de entrega';
 end if;
 select n.delivery_dispatch_mode into v_mode
 from public.negocios n
 where n.id=p_business_id and n.estado='aprobado'
   and 'delivery'=any(coalesce(n.metodos_entrega,array[]::text[]));
 if not found then return false; end if;
 if v_mode in ('team','mixed') then return true; end if;
 if v_mode<>'open' then return false; end if;
 select exists(
  select 1
  from public.courier_presence cp
  join public.perfiles p on p.id=cp.user_id
  left join lateral (
   select ra.status from public.rider_applications ra
   where ra.user_id=p.id order by ra.updated_at desc limit 1
  ) ra on true
  where (
    (ra.status='approved' and (p.rol='repartidor' or 'repartidor'=any(coalesce(p.roles,array[]::text[]))))
    or (p.id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid
        and p.rol='admin' and 'repartidor'=any(coalesce(p.roles,array[]::text[])))
  )
    and cp.is_online=true and cp.is_available=true
    and cp.last_seen>now()-interval '90 seconds'
    and not exists(
     select 1 from public.delivery_assignments da
     where da.courier_id=cp.user_id
       and da.status in ('assigned','accepted','picked_up','incident')
    )
 ) into v_has_platform_courier;
 return coalesce(v_has_platform_courier,false);
end;
$function$;
revoke all on function public.cercasv_delivery_available_for_checkout(uuid) from public, anon;
grant execute on function public.cercasv_delivery_available_for_checkout(uuid) to authenticated;
update public.courier_presence
set is_available=true, updated_at=now()
where user_id='9e9507d2-7cd1-4452-a40e-67e694ee685b'::uuid and is_online=true;