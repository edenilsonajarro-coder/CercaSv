create or replace function public.cercasv_validate_courier_membership()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.role='courier' and not exists(select 1 from public.perfiles pf where pf.id=new.user_id) then raise exception 'La cuenta del repartidor no existe'; end if;
 if new.role='courier' and exists(select 1 from public.perfiles pf where pf.id=new.user_id and (pf.rol='repartidor' or 'repartidor'=any(coalesce(pf.roles,array[]::text[])))) then raise exception 'Los repartidores de CercaSV no deben registrarse como flota privada'; end if;
 if new.role='courier' and exists(select 1 from public.business_memberships bm where bm.user_id=new.user_id and bm.role='courier' and bm.active and bm.business_id<>new.business_id and (tg_op='INSERT' or bm.id<>new.id)) then raise exception 'Un repartidor privado solo puede pertenecer a un negocio'; end if;
 return new;
end $$;
