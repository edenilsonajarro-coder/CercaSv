alter table public.productos
  add column if not exists stock_minimo numeric not null default 0;

alter table public.productos
  add constraint productos_stock_minimo_nonnegative
  check (stock_minimo >= 0);

comment on column public.productos.stock_minimo is
  'Umbral configurable de existencias para alertar reposición; cero desactiva la alerta.';
