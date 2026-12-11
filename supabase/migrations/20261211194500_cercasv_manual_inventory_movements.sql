BEGIN;

CREATE OR REPLACE FUNCTION public.cercasv_log_inventory_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $function$
DECLARE
 v_before numeric(12,3);
 v_after numeric(12,3);
 v_type text;
 v_ref_type text;
 v_ref_id uuid;
 v_notes text;
BEGIN
 IF TG_OP='INSERT' THEN
  v_before:=0;
  v_after:=NEW.stock;
  IF v_after<=0 THEN RETURN NEW; END IF;
  v_type:='initial';
 ELSE
  v_before:=OLD.stock;
  v_after:=NEW.stock;
  IF v_before IS NOT DISTINCT FROM v_after THEN RETURN NEW; END IF;
  v_type:=coalesce(nullif(current_setting('cercasv.inventory_movement_type',true),''),'adjustment');
 END IF;
 v_ref_type:=nullif(current_setting('cercasv.inventory_reference_type',true),'');
 v_ref_id:=nullif(current_setting('cercasv.inventory_reference_id',true),'')::uuid;
 v_notes:=nullif(current_setting('cercasv.inventory_movement_notes',true),'');
 INSERT INTO public.inventory_movements(
  business_id,product_id,product_name,sales_unit,movement_type,quantity_change,
  stock_before,stock_after,reference_type,reference_id,notes,actor_id
 ) VALUES(
  NEW.negocio_id,NEW.id,NEW.nombre,NEW.unidad_medida,v_type,v_after-v_before,
  v_before,v_after,v_ref_type,v_ref_id,v_notes,auth.uid()
 );
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.cercasv_log_inventory_change() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.cercasv_record_inventory_movement(
 p_business_id uuid,
 p_product_id uuid,
 p_movement_type text,
 p_quantity numeric,
 p_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $function$
DECLARE
 v_product public.productos%rowtype;
 v_delta numeric(12,3);
 v_after numeric(12,3);
 v_notes text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
 IF NOT public.cercasv_has_business_role(p_business_id,ARRAY['owner','admin','operator','inventory']::text[]) THEN
  RAISE EXCEPTION 'No tienes permiso para modificar el inventario';
 END IF;
 IF p_movement_type NOT IN ('waste','return','adjustment') THEN
  RAISE EXCEPTION 'Tipo de movimiento no permitido';
 END IF;
 IF p_quantity IS NULL OR p_quantity<=0 OR p_quantity>100000 THEN
  RAISE EXCEPTION 'La cantidad debe ser mayor que cero';
 END IF;
 v_notes:=nullif(trim(coalesce(p_notes,'')),'');
 IF v_notes IS NULL OR char_length(v_notes)<3 OR char_length(v_notes)>500 THEN
  RAISE EXCEPTION 'Indica un motivo de entre 3 y 500 caracteres';
 END IF;
 SELECT * INTO v_product FROM public.productos
 WHERE id=p_product_id AND negocio_id=p_business_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'El producto no pertenece a este negocio'; END IF;
 IF (v_product.unidad_medida='unidad' AND p_quantity<>trunc(p_quantity))
    OR (v_product.unidad_medida='libra' AND mod(p_quantity,0.5::numeric)<>0) THEN
  RAISE EXCEPTION 'La cantidad debe respetar la unidad de venta del producto';
 END IF;
 v_delta:=CASE WHEN p_movement_type='return' THEN p_quantity
               WHEN p_movement_type='waste' THEN -p_quantity
               ELSE CASE WHEN p_quantity < 0 THEN p_quantity ELSE p_quantity END END;
 -- For manual adjustments, p_quantity is a signed delta. Waste/return are always positive inputs.
 IF p_movement_type='adjustment' THEN
  v_delta:=p_quantity;
  IF v_delta=0 THEN RAISE EXCEPTION 'El ajuste no puede ser cero'; END IF;
 END IF;
 v_after:=v_product.stock+v_delta;
 IF v_after<0 THEN RAISE EXCEPTION 'No hay existencias suficientes para registrar esta salida'; END IF;
 PERFORM set_config('cercasv.inventory_movement_type',p_movement_type,true);
 PERFORM set_config('cercasv.inventory_reference_type','manual_inventory',true);
 PERFORM set_config('cercasv.inventory_reference_id','',true);
 PERFORM set_config('cercasv.inventory_movement_notes',v_notes,true);
 UPDATE public.productos SET stock=v_after WHERE id=v_product.id AND negocio_id=p_business_id;
 RETURN jsonb_build_object(
  'product_id',v_product.id,'movement_type',p_movement_type,
  'quantity_change',v_delta,'stock_before',v_product.stock,'stock_after',v_after
 );
END;
$function$;

REVOKE ALL ON FUNCTION public.cercasv_record_inventory_movement(uuid,uuid,text,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cercasv_record_inventory_movement(uuid,uuid,text,numeric,text) TO authenticated;

COMMIT;