-- Preserve inventory and supplier purchase history when a product is permanently removed.
-- Both tables store immutable product_name and sales_unit snapshots, so the live FK can be nulled.
alter table public.inventory_movements
  alter column product_id drop not null;
alter table public.inventory_movements
  drop constraint if exists inventory_movements_product_id_fkey;
alter table public.inventory_movements
  add constraint inventory_movements_product_id_fkey
  foreign key (product_id) references public.productos(id) on delete set null;

alter table public.supplier_purchase_items
  alter column product_id drop not null;
alter table public.supplier_purchase_items
  drop constraint if exists supplier_purchase_items_product_id_fkey;
alter table public.supplier_purchase_items
  add constraint supplier_purchase_items_product_id_fkey
  foreign key (product_id) references public.productos(id) on delete set null;
