drop policy if exists order_tracking_select_participants on public.order_tracking;

create policy order_tracking_select_participants
on public.order_tracking
for select
to authenticated
using (
  public.cercasv_is_admin()
  or private.cercasv_is_assigned_courier(order_tracking.order_id)
  or exists (
    select 1
    from public.pedidos p
    where p.id = order_tracking.order_id
      and (
        p.comprador_id = (select auth.uid())
        or public.cercasv_has_business_role(
          p.negocio_id,
          array['owner','admin','operator','orders']::text[]
        )
      )
  )
);

create index if not exists idx_order_tracking_actor_id
  on public.order_tracking (actor_id);