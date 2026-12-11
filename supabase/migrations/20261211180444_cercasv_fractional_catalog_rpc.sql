-- Update the public catalog RPC for numeric stock and explicit sales units.
DROP FUNCTION public.cercasv_search_public_catalog(text,text,text,text,numeric,numeric,text,integer,integer);

CREATE FUNCTION public.cercasv_search_public_catalog(
  p_query text DEFAULT ''::text,
  p_category text DEFAULT 'Todo'::text,
  p_department text DEFAULT 'Cabañas'::text,
  p_municipality text DEFAULT 'Ilobasco'::text,
  p_min_price numeric DEFAULT NULL::numeric,
  p_max_price numeric DEFAULT NULL::numeric,
  p_sort text DEFAULT 'newest'::text,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 24
)
RETURNS TABLE(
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
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
  SELECT
    p.id,p.negocio_id,p.categoria_id,p.nombre,p.descripcion,p.precio,
    p.stock,p.unidad_medida,p.imagen_url,p.imagenes,p.creado_en,
    jsonb_build_object('id',b.id,'nombre',b.nombre,'municipio',b.municipio,'departamento',b.departamento),
    CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('nombre',c.nombre) END
  FROM public.productos p
  JOIN public.negocios b ON b.id=p.negocio_id
  LEFT JOIN public.categorias c ON c.id=p.categoria_id
  WHERE p.activo=true AND p.stock>0 AND b.estado='aprobado'
    AND (coalesce(nullif(trim(p_department),''),'')='' OR b.departamento=p_department)
    AND (coalesce(nullif(trim(p_municipality),''),'')='' OR b.municipio ILIKE p_municipality)
    AND (coalesce(nullif(trim(p_category),''),'Todo')='Todo' OR c.nombre=p_category)
    AND (p_min_price IS NULL OR p.precio>=p_min_price)
    AND (p_max_price IS NULL OR p.precio<=p_max_price)
    AND (coalesce(trim(p_query),'')='' OR p.nombre ILIKE '%'||trim(p_query)||'%' OR coalesce(p.descripcion,'') ILIKE '%'||trim(p_query)||'%' OR b.nombre ILIKE '%'||trim(p_query)||'%' OR coalesce(c.nombre,'') ILIKE '%'||trim(p_query)||'%')
  ORDER BY
    CASE WHEN p_sort='price-asc' THEN p.precio END ASC NULLS LAST,
    CASE WHEN p_sort='price-desc' THEN p.precio END DESC NULLS LAST,
    CASE WHEN p_sort='name' THEN lower(p.nombre) END ASC NULLS LAST,
    CASE WHEN p_sort NOT IN ('price-asc','price-desc','name') THEN p.creado_en END DESC NULLS LAST,
    p.id ASC
  OFFSET greatest(coalesce(p_offset,0),0)
  LIMIT least(greatest(coalesce(p_limit,24),1),48);
$function$;

GRANT EXECUTE ON FUNCTION public.cercasv_search_public_catalog(text,text,text,text,numeric,numeric,text,integer,integer) TO anon, authenticated;
