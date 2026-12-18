drop policy if exists courier_presence_read_business on public.courier_presence;
create policy courier_presence_read_business on public.courier_presence for select to authenticated using (
 exists(select 1 from public.delivery_assignments da where da.courier_id=courier_presence.user_id and public.cercasv_has_business_role(da.business_id,array['owner','admin','operator','orders']))
 or exists(select 1 from public.business_memberships bm where bm.user_id=courier_presence.user_id and bm.active and bm.role='courier' and public.cercasv_has_business_role(bm.business_id,array['owner','admin','operator','orders']))
 or exists(select 1 from public.rider_applications ra join public.negocios b on b.delivery_dispatch_mode in ('open','mixed') where ra.user_id=courier_presence.user_id and ra.status='approved' and public.cercasv_has_business_role(b.id,array['owner','admin','operator','orders']))
);
