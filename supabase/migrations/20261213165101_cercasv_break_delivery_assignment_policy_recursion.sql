-- Break the RLS cycle between pedidos and delivery_assignments.
-- The orders policy previously queried delivery_assignments directly, while
-- delivery_assignments_read_buyer_own_completed queried pedidos. A SECURITY
-- DEFINER helper performs the assignment lookup without recursively invoking RLS.

create or replace function private.cercasv_is_assigned_courier(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
    and exists (
      select 1
      from public.delivery_assignments da
      where da.order_id = p_order_id
        and da.courier_id = (select auth.uid())
    );
$function$;

revoke all on function private.cercasv_is_assigned_courier(uuid) from public, anon;
grant execute on function private.cercasv_is_assigned_courier(uuid) to authenticated;

drop policy if exists "Assigned couriers view their orders" on public.pedidos;
create policy "Assigned couriers view their orders"
on public.pedidos
for select
to authenticated
using (private.cercasv_is_assigned_courier(id));

comment on function private.cercasv_is_assigned_courier(uuid) is
'Checks whether the current authenticated user is assigned to an order, bypassing RLS only for this narrowly-scoped lookup to prevent recursive policies.';
