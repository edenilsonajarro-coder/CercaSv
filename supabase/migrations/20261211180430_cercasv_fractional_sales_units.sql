-- CercaSV: unidades de venta y cantidades fraccionarias para el piloto.
-- Las cantidades se guardan en la unidad de venta del producto:
-- unidad = piezas enteras; libra = libras en incrementos de 0.5.
-- Esta vista depende de detalle_pedido.cantidad y debe recrearse al cambiar el tipo.
DROP VIEW public.courier_delivery_orders;
ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS unidad_medida text NOT NULL DEFAULT 'unidad';

ALTER TABLE public.productos
  ALTER COLUMN stock TYPE numeric(12,3) USING stock::numeric;

ALTER TABLE public.detalle_pedido
  ALTER COLUMN cantidad TYPE numeric(12,3) USING cantidad::numeric;

ALTER TABLE public.detalle_pedido
  ADD COLUMN IF NOT EXISTS unidad_medida text NOT NULL DEFAULT 'unidad';

ALTER TABLE public.productos
  DROP CONSTRAINT IF EXISTS productos_unidad_medida_check,
  DROP CONSTRAINT IF EXISTS productos_stock_unidad_check;

ALTER TABLE public.productos
  ADD CONSTRAINT productos_unidad_medida_check
    CHECK (unidad_medida IN ('unidad','libra')),
  ADD CONSTRAINT productos_stock_unidad_check
    CHECK (
      stock >= 0 AND
      ((unidad_medida = 'unidad' AND stock = trunc(stock)) OR
       (unidad_medida = 'libra' AND mod(stock, 0.5::numeric) = 0))
    );

ALTER TABLE public.detalle_pedido
  DROP CONSTRAINT IF EXISTS detalle_pedido_unidad_medida_check;
ALTER TABLE public.detalle_pedido
  ADD CONSTRAINT detalle_pedido_unidad_medida_check
    CHECK (unidad_medida IN ('unidad','libra'));

CREATE OR REPLACE FUNCTION public.crear_compra_multi_v2(
  p_user_id uuid,
  p_direccion_id uuid,
  p_items jsonb,
  p_entregas jsonb,
  p_notas text DEFAULT NULL::text
)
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

CREATE VIEW public.courier_delivery_orders
WITH (security_invoker = true)
AS
SELECT
  da.id AS assignment_id,
  da.business_id,
  da.order_id,
  da.status AS assignment_status,
  da.assigned_at,
  da.updated_at AS assignment_updated_at,
  da.notes AS assignment_notes,
  p.estado AS order_status,
  p.metodo_entrega,
  p.nombre_receptor,
  p.telefono_receptor,
  p.departamento,
  p.municipio,
  p.colonia,
  p.direccion_texto,
  p.referencias,
  p.notas_comprador,
  COALESCE(
    jsonb_agg(jsonb_build_object(
      'nombre_producto', d.nombre_producto,
      'cantidad', d.cantidad,
      'unidad_medida', d.unidad_medida
    )) FILTER (WHERE d.id IS NOT NULL),
    '[]'::jsonb
  ) AS items
FROM delivery_assignments da
JOIN pedidos p ON p.id = da.order_id
LEFT JOIN detalle_pedido d ON d.pedido_id = p.id
WHERE da.courier_id = (SELECT auth.uid())
GROUP BY da.id, p.id;

GRANT SELECT ON public.courier_delivery_orders TO authenticated;
