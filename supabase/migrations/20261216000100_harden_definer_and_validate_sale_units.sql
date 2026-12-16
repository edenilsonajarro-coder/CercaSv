-- Harden exposed SECURITY DEFINER RPCs and align supplier stock conversion
-- with the sale-unit rules enforced by checkout.

alter function public.actualizar_estado_pedido(uuid,text) set search_path = '';
alter function public.cancelar_pedido_comprador(uuid) set search_path = '';
alter function public.cercasv_add_business_member(uuid,text,text) set search_path = '';
alter function public.cercasv_assign_delivery(uuid,text) set search_path = '';
alter function public.cercasv_can_manage_business_memberships(uuid) set search_path = '';
alter function public.cercasv_create_supplier_purchase(uuid,text,text,text,text,jsonb) set search_path = '';
alter function public.cercasv_is_admin() set search_path = '';
alter function public.cercasv_reassign_delivery(uuid,text,text) set search_path = '';
alter function public.cercasv_review_rider_application(uuid,text,text) set search_path = '';
alter function public.cercasv_set_order_tracking(uuid,text,text,double precision,double precision,double precision) set search_path = '';
alter function public.cercasv_update_delivery_assignment(uuid,text,text) set search_path = '';
alter function public.confirmar_costo_encomienda(uuid) set search_path = '';
alter function public.confirmar_recepcion_pedido(uuid) set search_path = '';
alter function public.cotizar_encomienda(uuid,text,numeric) set search_path = '';

create or replace function public.cercasv_create_supplier_purchase(
  p_business_id uuid,
  p_supplier_name text,
  p_supplier_phone text default null,
  p_reference text default null,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_supplier_id uuid;
  v_purchase_id uuid;
  v_item jsonb;
  v_product public.productos%rowtype;
  v_purchase_qty numeric(12,3);
  v_factor numeric(12,3);
  v_added numeric(12,3);
  v_cost numeric(12,2);
  v_total numeric(12,2) := 0;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;
  if not public.cercasv_has_business_role(
    p_business_id,
    array['owner','admin','operator','inventory']::text[]
  ) then
    raise exception 'No tienes permiso para registrar compras de inventario';
  end if;
  if length(trim(coalesce(p_supplier_name,''))) not between 2 and 120 then
    raise exception 'Indica un proveedor válido';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then
    raise exception 'Agrega entre 1 y 100 productos a la compra';
  end if;

  insert into public.business_suppliers(business_id,name,phone,created_by)
  values(p_business_id,trim(p_supplier_name),nullif(trim(coalesce(p_supplier_phone,'')),''),auth.uid())
  on conflict (business_id,lower(trim(name)))
  do update set phone=coalesce(excluded.phone,business_suppliers.phone),active=true
  returning id into v_supplier_id;

  insert into public.supplier_purchases(business_id,supplier_id,supplier_name,reference,notes,created_by)
  values(p_business_id,v_supplier_id,trim(p_supplier_name),nullif(trim(coalesce(p_reference,'')),''),nullif(trim(coalesce(p_notes,'')),''),auth.uid())
  returning id into v_purchase_id;

  perform pg_catalog.set_config('cercasv.inventory_movement_type','purchase',true);
  perform pg_catalog.set_config('cercasv.inventory_reference_type','supplier_purchase',true);
  perform pg_catalog.set_config('cercasv.inventory_reference_id',v_purchase_id::text,true);

  for v_item in select value from pg_catalog.jsonb_array_elements(p_items)
  loop
    if coalesce(v_item->>'product_id','') !~* '^[0-9a-f-]{36}$'
       or coalesce(v_item->>'purchase_quantity','') !~ '^[0-9]+(\.[0-9]{1,3})?$'
       or coalesce(v_item->>'conversion_factor','') !~ '^[0-9]+(\.[0-9]{1,3})?$'
       or coalesce(v_item->>'total_cost','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
       or length(trim(coalesce(v_item->>'purchase_unit',''))) not between 1 and 40 then
      raise exception 'Revisa la cantidad, unidad de compra, conversión y costo';
    end if;

    v_purchase_qty := (v_item->>'purchase_quantity')::numeric;
    v_factor := (v_item->>'conversion_factor')::numeric;
    v_cost := (v_item->>'total_cost')::numeric;
    if v_purchase_qty <= 0 or v_factor <= 0 or v_cost < 0 then
      raise exception 'La cantidad, conversión y costo no son válidos';
    end if;

    v_added := round(v_purchase_qty * v_factor,3);
    select * into v_product
    from public.productos
    where id = (v_item->>'product_id')::uuid and negocio_id = p_business_id
    for update;
    if not found then
      raise exception 'Uno de los productos no pertenece a este negocio';
    end if;

    if (v_product.unidad_medida in ('libra','media_libra')
        and pg_catalog.mod(v_added,0.5::numeric) <> 0)
       or (v_product.unidad_medida not in ('libra','media_libra')
        and v_added <> pg_catalog.trunc(v_added)) then
      raise exception 'La conversión de % no respeta su unidad de venta (%). Ajusta el factor de conversión.',
        v_product.nombre,v_product.unidad_medida;
    end if;

    insert into public.supplier_purchase_items(
      purchase_id,business_id,product_id,product_name,sales_unit,
      purchase_quantity,purchase_unit,conversion_factor,stock_added,
      total_cost,cost_per_sales_unit
    )
    values(
      v_purchase_id,p_business_id,v_product.id,v_product.nombre,v_product.unidad_medida,
      v_purchase_qty,trim(v_item->>'purchase_unit'),v_factor,v_added,
      v_cost,case when v_added = 0 then 0 else round(v_cost/v_added,4) end
    );

    update public.productos
    set stock = stock + v_added
    where id = v_product.id and negocio_id = p_business_id;

    v_total := v_total + v_cost;
    v_count := v_count + 1;
  end loop;

  update public.supplier_purchases set total_cost = v_total where id = v_purchase_id;
  return pg_catalog.jsonb_build_object(
    'purchase_id',v_purchase_id,'supplier_id',v_supplier_id,
    'items',v_count,'total_cost',v_total
  );
end;
$function$;
