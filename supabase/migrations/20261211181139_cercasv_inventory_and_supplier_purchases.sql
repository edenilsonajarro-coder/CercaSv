-- Supplier purchases and auditable stock movements for CercaSV.
BEGIN;
CREATE TABLE IF NOT EXISTS public.business_suppliers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120), phone text, notes text,
 active boolean NOT NULL DEFAULT true, created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS business_suppliers_name_unique ON public.business_suppliers(business_id,lower(trim(name)));
CREATE INDEX IF NOT EXISTS business_suppliers_business_idx ON public.business_suppliers(business_id,active);
CREATE TABLE IF NOT EXISTS public.supplier_purchases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
 supplier_id uuid REFERENCES public.business_suppliers(id) ON DELETE SET NULL, supplier_name text NOT NULL,
 reference text, notes text, total_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK(total_cost>=0),
 created_by uuid NOT NULL REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_purchases_business_date_idx ON public.supplier_purchases(business_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.supplier_purchase_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purchase_id uuid NOT NULL REFERENCES public.supplier_purchases(id) ON DELETE CASCADE,
 business_id uuid NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE, product_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
 product_name text NOT NULL, sales_unit text NOT NULL CHECK(sales_unit IN ('unidad','libra')),
 purchase_quantity numeric(12,3) NOT NULL CHECK(purchase_quantity>0), purchase_unit text NOT NULL CHECK(char_length(trim(purchase_unit)) BETWEEN 1 AND 40),
 conversion_factor numeric(12,3) NOT NULL CHECK(conversion_factor>0), stock_added numeric(12,3) NOT NULL CHECK(stock_added>0),
 total_cost numeric(12,2) NOT NULL CHECK(total_cost>=0), cost_per_sales_unit numeric(12,4) NOT NULL CHECK(cost_per_sales_unit>=0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_purchase_items_business_idx ON public.supplier_purchase_items(business_id,created_at DESC);
CREATE INDEX IF NOT EXISTS supplier_purchase_items_product_idx ON public.supplier_purchase_items(product_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.inventory_movements (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, business_id uuid NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
 product_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT, product_name text NOT NULL,
 sales_unit text NOT NULL CHECK(sales_unit IN ('unidad','libra')),
 movement_type text NOT NULL CHECK(movement_type IN ('initial','purchase','sale','cancellation','adjustment','waste','return')),
 quantity_change numeric(12,3) NOT NULL CHECK(quantity_change<>0), stock_before numeric(12,3) NOT NULL CHECK(stock_before>=0),
 stock_after numeric(12,3) NOT NULL CHECK(stock_after>=0), reference_type text, reference_id uuid, notes text,
 actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_movements_business_date_idx ON public.inventory_movements(business_id,created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_movements_product_date_idx ON public.inventory_movements(product_id,created_at DESC);
ALTER TABLE public.business_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY business_suppliers_read ON public.business_suppliers FOR SELECT TO authenticated USING(public.cercasv_has_business_role(business_id,ARRAY['owner','admin','operator','inventory','finance']::text[]));
CREATE POLICY supplier_purchases_read ON public.supplier_purchases FOR SELECT TO authenticated USING(public.cercasv_has_business_role(business_id,ARRAY['owner','admin','operator','inventory','finance']::text[]));
CREATE POLICY supplier_purchase_items_read ON public.supplier_purchase_items FOR SELECT TO authenticated USING(public.cercasv_has_business_role(business_id,ARRAY['owner','admin','operator','inventory','finance']::text[]));
CREATE POLICY inventory_movements_read ON public.inventory_movements FOR SELECT TO authenticated USING(public.cercasv_has_business_role(business_id,ARRAY['owner','admin','operator','inventory','finance']::text[]));
REVOKE ALL ON public.business_suppliers,public.supplier_purchases,public.supplier_purchase_items,public.inventory_movements FROM anon,authenticated;
GRANT SELECT ON public.business_suppliers,public.supplier_purchases,public.supplier_purchase_items,public.inventory_movements TO authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.inventory_movements_id_seq TO authenticated;

CREATE OR REPLACE FUNCTION public.cercasv_log_inventory_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $function$
DECLARE v_before numeric(12,3); v_after numeric(12,3); v_type text; v_ref_type text; v_ref_id uuid;
BEGIN
 IF TG_OP='INSERT' THEN
  v_before:=0; v_after:=NEW.stock; IF v_after<=0 THEN RETURN NEW; END IF; v_type:='initial';
 ELSE
  v_before:=OLD.stock; v_after:=NEW.stock; IF v_before IS NOT DISTINCT FROM v_after THEN RETURN NEW; END IF;
  v_type:=coalesce(nullif(current_setting('cercasv.inventory_movement_type',true),''),'adjustment');
 END IF;
 v_ref_type:=nullif(current_setting('cercasv.inventory_reference_type',true),'');
 v_ref_id:=nullif(current_setting('cercasv.inventory_reference_id',true),'')::uuid;
 INSERT INTO public.inventory_movements(business_id,product_id,product_name,sales_unit,movement_type,quantity_change,stock_before,stock_after,reference_type,reference_id,actor_id)
 VALUES(NEW.negocio_id,NEW.id,NEW.nombre,NEW.unidad_medida,v_type,v_after-v_before,v_before,v_after,v_ref_type,v_ref_id,auth.uid());
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.cercasv_log_inventory_change() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS cercasv_log_inventory_change ON public.productos;
CREATE TRIGGER cercasv_log_inventory_change AFTER INSERT OR UPDATE OF stock ON public.productos FOR EACH ROW EXECUTE FUNCTION public.cercasv_log_inventory_change();

CREATE OR REPLACE FUNCTION public.cercasv_inventory_stock_only()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $function$
DECLARE v_inventory_only boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM public.business_memberships bm WHERE bm.business_id=OLD.negocio_id AND bm.user_id=auth.uid() AND bm.active=true AND bm.role='inventory')
 AND NOT public.cercasv_has_business_role(OLD.negocio_id,ARRAY['owner','admin','operator']::text[]) INTO v_inventory_only;
 IF v_inventory_only AND (
  NEW.negocio_id IS DISTINCT FROM OLD.negocio_id OR NEW.categoria_id IS DISTINCT FROM OLD.categoria_id
  OR NEW.nombre IS DISTINCT FROM OLD.nombre OR NEW.descripcion IS DISTINCT FROM OLD.descripcion
  OR NEW.precio IS DISTINCT FROM OLD.precio OR NEW.activo IS DISTINCT FROM OLD.activo
  OR NEW.imagen_url IS DISTINCT FROM OLD.imagen_url OR NEW.imagenes IS DISTINCT FROM OLD.imagenes
  OR NEW.unidad_medida IS DISTINCT FROM OLD.unidad_medida
 ) THEN RAISE EXCEPTION 'El permiso de inventario solo permite modificar existencias'; END IF;
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.cercasv_inventory_stock_only() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS cercasv_inventory_stock_only ON public.productos;
CREATE TRIGGER cercasv_inventory_stock_only BEFORE UPDATE ON public.productos FOR EACH ROW EXECUTE FUNCTION public.cercasv_inventory_stock_only();

CREATE OR REPLACE FUNCTION public.cercasv_create_supplier_purchase(
 p_business_id uuid,p_supplier_name text,p_supplier_phone text DEFAULT NULL,p_reference text DEFAULT NULL,p_notes text DEFAULT NULL,p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $function$
DECLARE v_supplier_id uuid; v_purchase_id uuid; v_item jsonb; v_product public.productos%rowtype;
 v_purchase_qty numeric(12,3); v_factor numeric(12,3); v_added numeric(12,3); v_cost numeric(12,2); v_total numeric(12,2):=0; v_count integer:=0;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
 IF NOT public.cercasv_has_business_role(p_business_id,ARRAY['owner','admin','operator','inventory']::text[]) THEN RAISE EXCEPTION 'No tienes permiso para registrar compras de inventario'; END IF;
 IF length(trim(coalesce(p_supplier_name,''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Indica un proveedor válido'; END IF;
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0 OR jsonb_array_length(p_items)>100 THEN RAISE EXCEPTION 'Agrega entre 1 y 100 productos a la compra'; END IF;
 INSERT INTO public.business_suppliers(business_id,name,phone,created_by)
 VALUES(p_business_id,trim(p_supplier_name),nullif(trim(coalesce(p_supplier_phone,'')),''),auth.uid())
 ON CONFLICT (business_id,lower(trim(name))) DO UPDATE SET phone=coalesce(EXCLUDED.phone,business_suppliers.phone),active=true RETURNING id INTO v_supplier_id;
 INSERT INTO public.supplier_purchases(business_id,supplier_id,supplier_name,reference,notes,created_by)
 VALUES(p_business_id,v_supplier_id,trim(p_supplier_name),nullif(trim(coalesce(p_reference,'')),''),nullif(trim(coalesce(p_notes,'')),''),auth.uid()) RETURNING id INTO v_purchase_id;
 PERFORM set_config('cercasv.inventory_movement_type','purchase',true);
 PERFORM set_config('cercasv.inventory_reference_type','supplier_purchase',true);
 PERFORM set_config('cercasv.inventory_reference_id',v_purchase_id::text,true);
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
 LOOP
  IF coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$'
   OR coalesce(v_item->>'purchase_quantity','') !~ '^[0-9]+(\.[0-9]{1,3})?$'
   OR coalesce(v_item->>'conversion_factor','') !~ '^[0-9]+(\.[0-9]{1,3})?$'
   OR coalesce(v_item->>'total_cost','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
   OR length(trim(coalesce(v_item->>'purchase_unit',''))) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'Revisa la cantidad, unidad de compra, conversión y costo'; END IF;
  v_purchase_qty:=(v_item->>'purchase_quantity')::numeric; v_factor:=(v_item->>'conversion_factor')::numeric; v_cost:=(v_item->>'total_cost')::numeric;
  IF v_purchase_qty<=0 OR v_factor<=0 OR v_cost<0 THEN RAISE EXCEPTION 'La cantidad, conversión y costo no son válidos'; END IF;
  v_added:=round(v_purchase_qty*v_factor,3);
  SELECT * INTO v_product FROM public.productos WHERE id=(v_item->>'product_id')::uuid AND negocio_id=p_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uno de los productos no pertenece a este negocio'; END IF;
  IF (v_product.unidad_medida='unidad' AND v_added<>trunc(v_added)) OR (v_product.unidad_medida='libra' AND mod(v_added,0.5::numeric)<>0) THEN
   RAISE EXCEPTION 'La conversión de % no respeta su unidad de venta (%). Ajusta el factor de conversión.',v_product.nombre,v_product.unidad_medida;
  END IF;
  INSERT INTO public.supplier_purchase_items(purchase_id,business_id,product_id,product_name,sales_unit,purchase_quantity,purchase_unit,conversion_factor,stock_added,total_cost,cost_per_sales_unit)
  VALUES(v_purchase_id,p_business_id,v_product.id,v_product.nombre,v_product.unidad_medida,v_purchase_qty,trim(v_item->>'purchase_unit'),v_factor,v_added,v_cost,CASE WHEN v_added=0 THEN 0 ELSE round(v_cost/v_added,4) END);
  UPDATE public.productos SET stock=stock+v_added WHERE id=v_product.id AND negocio_id=p_business_id;
  v_total:=v_total+v_cost; v_count:=v_count+1;
 END LOOP;
 UPDATE public.supplier_purchases SET total_cost=v_total WHERE id=v_purchase_id;
 RETURN jsonb_build_object('purchase_id',v_purchase_id,'supplier_id',v_supplier_id,'items',v_count,'total_cost',v_total);
END;
$function$;
REVOKE ALL ON FUNCTION public.cercasv_create_supplier_purchase(uuid,text,text,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cercasv_create_supplier_purchase(uuid,text,text,text,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.crear_compra_multi_v2(p_user_id uuid, p_direccion_id uuid, p_items jsonb, p_entregas jsonb, p_notas text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_addr public.direcciones_entrega%rowtype;
  v_shop public.negocios%rowtype;
  v_product public.productos%rowtype;
  v_item jsonb;
  v_delivery jsonb;
  v_business uuid;
  v_order uuid;
  v_qty numeric(12,3);
  v_subtotal numeric(12,2);
  v_shipping numeric(12,2);
  v_km numeric(10,2);
  v_method text;
  v_orders jsonb := '[]'::jsonb;
  v_businesses uuid[];
  v_needs_address boolean;
BEGIN
  IF p_user_id IS NULL OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Compra inválida';
  END IF;
  IF p_entregas IS NULL OR jsonb_typeof(p_entregas) <> 'array' THEN
    RAISE EXCEPTION 'Faltan métodos de entrega';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) x
    WHERE coalesce(x->>'negocio_id','') !~* '^[0-9a-f-]{36}$'
       OR coalesce(x->>'producto_id','') !~* '^[0-9a-f-]{36}$'
       OR coalesce(x->>'cantidad','') !~ '^[0-9]+(\.[0-9]{1,3})?$'
       OR (x->>'cantidad')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Producto, tienda o cantidad inválida';
  END IF;

  SELECT array_agg(DISTINCT (x->>'negocio_id')::uuid)
    INTO v_businesses FROM jsonb_array_elements(p_items) x;
  IF jsonb_array_length(p_entregas) <> cardinality(v_businesses) THEN
    RAISE EXCEPTION 'Selecciona un método para cada tienda';
  END IF;

  v_needs_address := EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_entregas) x
    WHERE coalesce(x->>'metodo','') <> 'recogida'
  );
  IF v_needs_address THEN
    IF p_direccion_id IS NULL THEN
      RAISE EXCEPTION 'Selecciona una dirección para delivery o encomienda';
    END IF;
    SELECT * INTO v_addr FROM public.direcciones_entrega
    WHERE id = p_direccion_id AND usuario_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Dirección no válida'; END IF;
  END IF;

  FOREACH v_business IN ARRAY v_businesses LOOP
    SELECT * INTO v_shop FROM public.negocios
    WHERE id = v_business AND estado = 'aprobado' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Una tienda no está aprobada o disponible'; END IF;

    SELECT x INTO v_delivery FROM jsonb_array_elements(p_entregas) x
    WHERE x->>'negocio_id' = v_business::text LIMIT 1;
    IF v_delivery IS NULL THEN RAISE EXCEPTION 'Falta el método de entrega de una tienda'; END IF;

    v_method := v_delivery->>'metodo';
    IF v_method NOT IN ('recogida','delivery','encomienda')
       OR NOT (v_method = ANY(v_shop.metodos_entrega)) THEN
      RAISE EXCEPTION 'Este negocio no ofrece el método seleccionado';
    END IF;
    IF v_method IN ('delivery','encomienda')
       AND (v_addr.latitud IS NULL OR v_addr.longitud IS NULL) THEN
      RAISE EXCEPTION 'La dirección necesita ubicación en el mapa';
    END IF;
    IF v_method = 'delivery' THEN
      IF v_shop.latitud IS NULL OR v_shop.longitud IS NULL THEN
        RAISE EXCEPTION 'La tienda no configuró su ubicación';
      END IF;
      v_km := (v_delivery->>'distancia_km')::numeric;
      IF v_km IS NULL OR v_km <= 0 OR v_km > 500 THEN
        RAISE EXCEPTION 'Distancia de ruta no válida';
      END IF;
      v_shipping := round(1.00 + v_km * 0.50, 2);
    ELSE
      v_km := NULL;
      v_shipping := 0;
    END IF;

    v_subtotal := 0;
    FOR v_item IN
      SELECT x FROM jsonb_array_elements(p_items) x
      WHERE (x->>'negocio_id')::uuid = v_business
    LOOP
      v_qty := (v_item->>'cantidad')::numeric;
      SELECT * INTO v_product FROM public.productos
      WHERE id = (v_item->>'producto_id')::uuid
        AND negocio_id = v_business AND activo = true AND stock >= v_qty
      FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Producto sin stock o no disponible'; END IF;
      IF (v_product.unidad_medida = 'unidad' AND v_qty <> trunc(v_qty))
         OR (v_product.unidad_medida = 'libra' AND mod(v_qty, 0.5::numeric) <> 0) THEN
        RAISE EXCEPTION 'La cantidad no respeta la unidad de venta de %', v_product.nombre;
      END IF;
      v_subtotal := v_subtotal + v_product.precio * v_qty;
    END LOOP;

    INSERT INTO public.pedidos(
      comprador_id,negocio_id,direccion_id,estado,nombre_receptor,telefono_receptor,
      departamento,municipio,colonia,direccion_texto,referencias,latitud,longitud,
      subtotal,costo_envio,total,notas_comprador,metodo_entrega,estado_envio,distancia_ruta_km
    )
    VALUES(
      p_user_id,v_business,CASE WHEN v_method='recogida' THEN NULL ELSE p_direccion_id END,'recibido',
      CASE WHEN v_method='recogida' THEN v_shop.nombre ELSE v_addr.etiqueta END,NULL,
      CASE WHEN v_method='recogida' THEN v_shop.departamento ELSE v_addr.departamento END,
      CASE WHEN v_method='recogida' THEN v_shop.municipio ELSE v_addr.municipio END,
      CASE WHEN v_method='recogida' THEN NULL ELSE v_addr.colonia END,
      CASE WHEN v_method='recogida' THEN 'Recogida en local: '||v_shop.nombre ELSE v_addr.direccion END,
      CASE WHEN v_method='recogida' THEN NULL ELSE v_addr.referencias END,
      CASE WHEN v_method='recogida' THEN v_shop.latitud ELSE v_addr.latitud END,
      CASE WHEN v_method='recogida' THEN v_shop.longitud ELSE v_addr.longitud END,
      v_subtotal,v_shipping,v_subtotal+v_shipping,p_notas,v_method,
      CASE WHEN v_method='encomienda' THEN 'pendiente_cotizacion' ELSE 'confirmado' END,v_km
    )
    RETURNING id INTO v_order;

    FOR v_item IN
      SELECT x FROM jsonb_array_elements(p_items) x
      WHERE (x->>'negocio_id')::uuid = v_business
    LOOP
      v_qty := (v_item->>'cantidad')::numeric;
      SELECT * INTO v_product FROM public.productos
      WHERE id = (v_item->>'producto_id')::uuid AND negocio_id = v_business
      FOR UPDATE;
      INSERT INTO public.detalle_pedido(
        pedido_id,producto_id,nombre_producto,precio_unitario,cantidad,total_linea,unidad_medida
      )
      VALUES(
        v_order,v_product.id,v_product.nombre,v_product.precio,v_qty,
        v_product.precio*v_qty,v_product.unidad_medida
      );
      PERFORM set_config('cercasv.inventory_movement_type','sale',true);
      PERFORM set_config('cercasv.inventory_reference_type','pedido',true);
      PERFORM set_config('cercasv.inventory_reference_id',v_order::text,true);
      UPDATE public.productos
      SET stock = stock-v_qty, activo = (stock-v_qty)>0
      WHERE id = v_product.id;
    END LOOP;

    v_orders := v_orders || jsonb_build_array(jsonb_build_object(
      'pedido_id',v_order,'negocio_id',v_business,'subtotal',v_subtotal,
      'costo_envio',v_shipping,'total',v_subtotal+v_shipping,
      'metodo_entrega',v_method,'estado_envio',
      CASE WHEN v_method='encomienda' THEN 'pendiente_cotizacion' ELSE 'confirmado' END
    ));
  END LOOP;
  RETURN v_orders;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancelar_pedido_comprador(p_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.pedidos%rowtype;
  v_detail record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión'; END IF;
  SELECT * INTO v_order FROM public.pedidos
  WHERE id=p_pedido_id AND comprador_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido no encontrado'; END IF;
  IF v_order.estado <> 'recibido' THEN
    RAISE EXCEPTION 'Solo puedes cancelar pedidos recién recibidos';
  END IF;
  PERFORM set_config('cercasv.inventory_movement_type','cancellation',true);
  PERFORM set_config('cercasv.inventory_reference_type','pedido',true);
  PERFORM set_config('cercasv.inventory_reference_id',v_order.id::text,true);
  FOR v_detail IN
    SELECT producto_id,cantidad FROM public.detalle_pedido
    WHERE pedido_id=v_order.id AND producto_id IS NOT NULL
  LOOP
    UPDATE public.productos SET stock=stock+v_detail.cantidad
    WHERE id=v_detail.producto_id AND negocio_id=v_order.negocio_id;
  END LOOP;
  UPDATE public.pedidos SET estado='cancelado',actualizado_en=now()
  WHERE id=v_order.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.actualizar_estado_pedido(p_pedido_id uuid, p_nuevo_estado text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order public.pedidos%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  select * into v_order from public.pedidos where id=p_pedido_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.cercasv_has_business_role(v_order.negocio_id, array['owner','admin','operator','orders']) then
    raise exception 'No tienes permiso para gestionar pedidos de este negocio';
  end if;

  if p_nuevo_estado='cancelado' then
    v_allowed := v_order.estado in ('recibido','aceptado','preparando');
  elsif v_order.metodo_entrega='delivery' then
    v_allowed := (v_order.estado='recibido' and p_nuevo_estado='aceptado')
      or (v_order.estado='aceptado' and p_nuevo_estado='preparando')
      or (v_order.estado='preparando' and p_nuevo_estado='en_camino')
      or (v_order.estado='en_camino' and p_nuevo_estado='entregado');
  elsif v_order.metodo_entrega='recogida' then
    v_allowed := (v_order.estado='recibido' and p_nuevo_estado='aceptado')
      or (v_order.estado='aceptado' and p_nuevo_estado='preparando')
      or (v_order.estado='preparando' and p_nuevo_estado='listo_recoger');
  elsif v_order.metodo_entrega='encomienda' then
    v_allowed := (v_order.estado='recibido' and p_nuevo_estado='aceptado')
      or (v_order.estado='costo_acordado' and p_nuevo_estado='despachado');
  end if;
  if not v_allowed then raise exception 'Este cambio no corresponde al método de entrega o al estado actual'; end if;
  if v_order.metodo_entrega='encomienda' and p_nuevo_estado='despachado' and v_order.estado_envio<>'confirmado' then
    raise exception 'El comprador debe confirmar primero el costo de la encomienda';
  end if;

  update public.pedidos set estado=p_nuevo_estado, actualizado_en=now() where id=p_pedido_id;
  if p_nuevo_estado='cancelado' then
    perform set_config('cercasv.inventory_movement_type','cancellation',true);
    perform set_config('cercasv.inventory_reference_type','pedido',true);
    perform set_config('cercasv.inventory_reference_id',p_pedido_id::text,true);
    update public.productos p set stock=p.stock+d.cantidad
    from public.detalle_pedido d
    where d.pedido_id=p_pedido_id
      and d.producto_id=p.id
      and p.negocio_id=v_order.negocio_id;
  end if;
end
$function$;

COMMIT;
