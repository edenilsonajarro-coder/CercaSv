-- Remove legacy owner-by-proprietor policies that bypass membership-based authorization.
drop policy if exists "Vendedor administra sus productos" on public.productos;
drop policy if exists "Vendedor ve su negocio" on public.negocios;
drop policy if exists "Vendedor actualiza su negocio aprobado" on public.negocios;

-- Preserve buyer access while making seller access membership-only.
drop policy if exists "Comprador y vendedor ven pedidos relacionados" on public.pedidos;
create policy "Compradores ven sus propios pedidos"
on public.pedidos
for select to authenticated
using (comprador_id = (select auth.uid()));

drop policy if exists "Participantes ven detalle de pedido" on public.detalle_pedido;
create policy "Compradores ven detalle de sus pedidos"
on public.detalle_pedido
for select to authenticated
using (
  exists (
    select 1 from public.pedidos p
    where p.id = detalle_pedido.pedido_id
      and p.comprador_id = (select auth.uid())
  )
);
