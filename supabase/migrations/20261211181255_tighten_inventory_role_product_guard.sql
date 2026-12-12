-- Tighten the inventory-only role: only stock may change, including identity and sales unit.
CREATE OR REPLACE FUNCTION public.cercasv_inventory_stock_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  v_inventory_only boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.business_memberships bm
    WHERE bm.business_id=OLD.negocio_id AND bm.user_id=auth.uid()
      AND bm.active=true AND bm.role='inventory'
  ) AND NOT public.cercasv_has_business_role(
    OLD.negocio_id,ARRAY['owner','admin','operator']::text[]
  ) INTO v_inventory_only;

  IF v_inventory_only AND (
    NEW.id IS DISTINCT FROM OLD.id
    OR NEW.negocio_id IS DISTINCT FROM OLD.negocio_id
    OR NEW.categoria_id IS DISTINCT FROM OLD.categoria_id
    OR NEW.nombre IS DISTINCT FROM OLD.nombre
    OR NEW.descripcion IS DISTINCT FROM OLD.descripcion
    OR NEW.precio IS DISTINCT FROM OLD.precio
    OR NEW.activo IS DISTINCT FROM OLD.activo
    OR NEW.imagen_url IS DISTINCT FROM OLD.imagen_url
    OR NEW.imagenes IS DISTINCT FROM OLD.imagenes
    OR NEW.unidad_medida IS DISTINCT FROM OLD.unidad_medida
    OR NEW.creado_en IS DISTINCT FROM OLD.creado_en
  ) THEN
    RAISE EXCEPTION 'El permiso de inventario solo permite modificar existencias';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.cercasv_inventory_stock_only() FROM PUBLIC,anon,authenticated;
