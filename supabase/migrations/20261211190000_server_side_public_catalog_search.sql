create or replace function public.cercasv_search_public_catalog(
  p_query text default '',
  p_category text default 'Todo',
  p_department text default 'Cabañas',
  p_municipality text default 'Ilobasco',
  p_min_price numeric default null,
  p_max_price numeric default null,
  p_sort text default 'newest',
  p_offset integer default 0,
  p_limit integer default 24
)
returns table (
  id uuid,
  negocio_id uuid,
  categoria_id uuid,
  nombre text,
  descripcion text,
  precio numeric,
  stock numeric,
  unidad_medida text,
  imagen_url text,
  imagenes text[],
  creado_en timestamptz,
  negocios jsonb,
  categorias jsonb
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    p.id,
    p.negocio_id,
    p.categoria_id,
    p.nombre,
    p.descripcion,
    p.precio,
    p.stock,
    p.unidad_medida,
    p.imagen_url,
    p.imagenes,
    p.creado_en,
    jsonb_build_object(
      'id', b.id,
      'nombre', b.nombre,
      'municipio', b.municipio,
      'departamento', b.departamento
    ) as negocios,
    case when c.id is null then null
      else jsonb_build_object('nombre', c.nombre)
    end as categorias
  from public.productos p
  join public.negocios b on b.id = p.negocio_id
  left join public.categorias c on c.id = p.categoria_id
  where p.activo = true
    and p.stock > 0
    and b.estado = 'aprobado'
    and (coalesce(nullif(trim(p_department), ''), '') = '' or b.departamento = p_department)
    and (coalesce(nullif(trim(p_municipality), ''), '') = '' or b.municipio ilike p_municipality)
    and (coalesce(nullif(trim(p_category), ''), 'Todo') = 'Todo' or c.nombre = p_category)
    and (p_min_price is null or p.precio >= p_min_price)
    and (p_max_price is null or p.precio <= p_max_price)
    and (
      coalesce(trim(p_query), '') = ''
      or p.nombre ilike '%' || trim(p_query) || '%'
      or coalesce(p.descripcion, '') ilike '%' || trim(p_query) || '%'
      or b.nombre ilike '%' || trim(p_query) || '%'
      or coalesce(c.nombre, '') ilike '%' || trim(p_query) || '%'
    )
  order by
    case when p_sort = 'price-asc' then p.precio end asc nulls last,
    case when p_sort = 'price-desc' then p.precio end desc nulls last,
    case when p_sort = 'name' then lower(p.nombre) end asc nulls last,
    case when p_sort not in ('price-asc','price-desc','name') then p.creado_en end desc nulls last,
    p.id asc
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 24), 1), 48);
$$;

revoke all on function public.cercasv_search_public_catalog(text,text,text,text,numeric,numeric,text,integer,integer) from public;
grant execute on function public.cercasv_search_public_catalog(text,text,text,text,numeric,numeric,text,integer,integer) to anon, authenticated;

create index if not exists idx_productos_public_catalog_page
  on public.productos (creado_en desc, id)
  where activo = true and stock > 0;
