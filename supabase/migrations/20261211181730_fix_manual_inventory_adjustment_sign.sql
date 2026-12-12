CREATE OR REPLACE FUNCTION public.cercasv_record_inventory_movement(
 p_business_id uuid,p_product_id uuid,p_movement_type text,p_quantity numeric,p_notes text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $function$
DECLARE v_product public.productos%rowtype; v_delta numeric(12,3); v_after numeric(12,3); v_notes text; v_abs numeric(12,3);
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
 IF NOT public.cercasv_has_business_role(p_business_id,ARRAY['owner','admin','operator','inventory']::text[]) THEN RAISE EXCEPTION 'No tienes permiso para modificar el inventario'; END IF;
 IF p_movement_type NOT IN ('waste','return','adjustment') THEN RAISE EXCEPTION 'Tipo de movimiento no permitido'; END IF;
 IF p_quantity IS NULL OR p_quantity=0 OR abs(p_quantity)>100000 OR (p_movement_type<>'adjustment' AND p_quantity<0) THEN RAISE EXCEPTION 'La cantidad indicada no es válida'; END IF;
 v_abs:=abs(p_quantity);
 v_notes:=nullif(trim(coalesce(p_notes,'')),'');
 IF v_notes IS NULL OR char_length(v_notes)<3 OR char_length(v_notes)>500 THEN RAISE EXCEPTION 'Indica un motivo de entre 3 y 500 caracteres'; END IF;
 SELECT * INTO v_product FROM public.productos WHERE id=p_product_id AND negocio_id=p_business_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'El producto no pertenece a este negocio'; END IF;
 IF (v_product.unidad_medida='unidad' AND v_abs<>trunc(v_abs)) OR (v_product.unidad_medida='libra' AND mod(v_abs,0.5::numeric)<>0) THEN RAISE EXCEPTION 'La cantidad debe respetar la unidad de venta del producto'; END IF;
 v_delta:=CASE WHEN p_movement_type='return' THEN v_abs WHEN p_movement_type='waste' THEN -v_abs ELSE p_quantity END;
 v_after:=v_product.stock+v_delta;
 IF v_after<0 THEN RAISE EXCEPTION 'No hay existencias suficientes para registrar esta salida'; END IF;
 PERFORM set_config('cercasv.inventory_movement_type',p_movement_type,true);
 PERFORM set_config('cercasv.inventory_reference_type','manual_inventory',true);
 PERFORM set_config('cercasv.inventory_reference_id','',true);
 PERFORM set_config('cercasv.inventory_movement_notes',v_notes,true);
 UPDATE public.productos SET stock=v_after WHERE id=v_product.id AND negocio_id=p_business_id;
 RETURN jsonb_build_object('product_id',v_product.id,'movement_type',p_movement_type,'quantity_change',v_delta,'stock_before',v_product.stock,'stock_after',v_after);
END;
$function$;
REVOKE ALL ON FUNCTION public.cercasv_record_inventory_movement(uuid,uuid,text,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cercasv_record_inventory_movement(uuid,uuid,text,numeric,text) TO authenticated;