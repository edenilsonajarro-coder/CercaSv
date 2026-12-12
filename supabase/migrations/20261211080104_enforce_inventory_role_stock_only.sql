-- Split product privileges by operation. Inventory staff may change stock
-- only; they cannot create, delete, publish, reprice, or edit product content.

drop policy if exists "Business members manage assigned products" on public.productos;

drop policy if exists cercasv_business_products_select on public.productos;
create policy cercasv_business_products_select
on public.productos
for select to authenticated
using (
  public.cercasv_has_business_role(
    negocio_id,
    array['owner','admin','operator','inventory']::text[]
  )
);

drop policy if exists cercasv_business_products_insert on public.productos;
create policy cercasv_business_products_insert
on public.productos
for insert to authenticated
with check (
  public.cercasv_has_business_role(
    negocio_id,
    array['owner','admin','operator']::text[]
  )
);

drop policy if exists cercasv_business_products_update on public.productos;
create policy cercasv_business_products_update
on public.productos
for update to authenticated
using (
  public.cercasv_has_business_role(
    negocio_id,
    array['owner','admin','operator','inventory']::text[]
  )
)
with check (
  public.cercasv_has_business_role(
    negocio_id,
    array['owner','admin','operator','inventory']::text[]
  )
);

drop policy if exists cercasv_business_products_delete on public.productos;
create policy cercasv_business_products_delete
on public.productos
for delete to authenticated
using (
  public.cercasv_has_business_role(
    negocio_id,
    array['owner','admin','operator']::text[]
  )
);

create or replace function public.cercasv_inventory_stock_only()
returns trigger
language plpgsql
set search_path = public
as $function$
declare
  v_inventory_only boolean;
begin
  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = old.negocio_id
      and bm.user_id = auth.uid()
      and bm.active = true
      and bm.role = 'inventory'
  )
  and not public.cercasv_has_business_role(
    old.negocio_id,
    array['owner','admin','operator']::text[]
  )
  into v_inventory_only;

  if v_inventory_only and (
    new.negocio_id is distinct from old.negocio_id
    or new.categoria_id is distinct from old.categoria_id
    or new.nombre is distinct from old.nombre
    or new.descripcion is distinct from old.descripcion
    or new.precio is distinct from old.precio
    or new.activo is distinct from old.activo
    or new.imagen_url is distinct from old.imagen_url
    or new.imagenes is distinct from old.imagenes
  ) then
    raise exception 'El permiso de inventario solo permite modificar existencias';
  end if;

  return new;
end;
$function$;

revoke all on function public.cercasv_inventory_stock_only() from public, anon, authenticated;

drop trigger if exists cercasv_inventory_stock_only on public.productos;
create trigger cercasv_inventory_stock_only
before update on public.productos
for each row
execute function public.cercasv_inventory_stock_only();
