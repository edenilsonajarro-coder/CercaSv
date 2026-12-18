(function(global){
"use strict";
let sellerOrderTrackingChannel=null;
function create(deps){
 const {db,modal,notify,$,esc,money,renderOrderRouteEstimate}=deps;
 let sellerOrdersRealtimeChannel=null,sellerOrdersRealtimeBusinessId=null,sellerOrdersRefreshTimer=null,sellerOrdersLoadVersion=0;
 function stopSellerOrdersRealtime(){
  if(sellerOrdersRefreshTimer)clearTimeout(sellerOrdersRefreshTimer);
  sellerOrdersRefreshTimer=null;
  if(sellerOrdersRealtimeChannel)db.removeChannel(sellerOrdersRealtimeChannel);
  sellerOrdersRealtimeChannel=null;sellerOrdersRealtimeBusinessId=null;
 }
 function ensureSellerOrdersRealtime(shop,options={}){
  if(options.readOnly===true)return stopSellerOrdersRealtime();
  if(sellerOrdersRealtimeChannel&&sellerOrdersRealtimeBusinessId===String(shop.id))return;
  stopSellerOrdersRealtime();
  sellerOrdersRealtimeBusinessId=String(shop.id);
  const refresh=()=>{
   if(!$("#modal #refreshSellerOrders"))return;
   if(sellerOrdersRefreshTimer)clearTimeout(sellerOrdersRefreshTimer);
   sellerOrdersRefreshTimer=setTimeout(()=>{
    sellerOrdersRefreshTimer=null;
    if($("#modal #refreshSellerOrders"))sellerOrders(shop,options);
   },350);
  };
  sellerOrdersRealtimeChannel=db.channel("seller-orders-live-"+String(shop.id))
   .on("postgres_changes",{event:"*",schema:"public",table:"pedidos",filter:"negocio_id=eq."+shop.id},refresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"delivery_assignments",filter:"business_id=eq."+shop.id},refresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"courier_presence"},refresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"business_memberships",filter:"business_id=eq."+shop.id},refresh)
   .subscribe(status=>{if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.warn("Seller orders Realtime:",status)});
 }
 async function sellerOrders(shop,options={}){
 const requestVersion=++sellerOrdersLoadVersion;
 const readOnly=options.readOnly===true;
 ensureSellerOrdersRealtime(shop,options);
 modal("Pedidos recibidos",'<div class="seller-analytics-loading">Cargando pedidos de tu tienda…</div>',{fullScreen:true});
 const {data,error}=await db.from("pedidos").select("*,detalle_pedido(*)").eq("negocio_id",shop.id).order("creado_en",{ascending:false});
 if(requestVersion!==sellerOrdersLoadVersion)return;
 if(error){notify("No se pudieron cargar los pedidos: "+error.message);const host=$("#modal .modal-content");if(host){host.innerHTML='<div class="empty-products"><h3>No pudimos cargar los pedidos</h3><p>'+esc(error.message)+'</p><button type="button" class="btn btn-outline" id="retrySellerOrders">Reintentar</button></div>';host.querySelector("#retrySellerOrders")?.addEventListener("click",()=>sellerOrders(shop,options))}return}
 const labels={recibido:"Nuevo pedido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",listo_recoger:"Listo para recoger",recogido:"Recogido",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por comprador",cancelado:"Cancelado"};
 const orders=data||[];
 const pickupOrders=orders.filter(o=>o.metodo_entrega==="recogida"&&o.estado==="listo_recoger");
 const trackingByOrder=new Map();
 if(pickupOrders.length){const {data:trackingRows,error:trackingError}=await db.from("order_tracking").select("order_id,status,latitude,longitude,updated_at,expires_at").in("order_id",pickupOrders.map(o=>o.id));if(trackingError)console.warn("Seller pickup tracking:",trackingError.message);(trackingRows||[]).forEach(row=>trackingByOrder.set(String(row.order_id),row))}
 const {data:assignmentRows,error:assignmentQueryError}=!readOnly&&orders.length?await db.from("delivery_assignments").select("order_id,status,courier_id").in("order_id",orders.map(o=>o.id)):({data:[],error:null});
 const deliveryOrders=orders.filter(o=>o.metodo_entrega==="delivery"&&["preparando","en_camino"].includes(o.estado));
 const {data:courierRows,error:courierListError}=!readOnly&&deliveryOrders.length?await db.rpc("cercasv_get_available_couriers",{p_business_id:shop.id}):({data:[],error:null});
 const courierIds=[...new Set((assignmentRows||[]).filter(x=>["assigned","accepted","picked_up"].includes(x.status)).map(x=>x.courier_id).filter(Boolean))];
 const {data:courierProfiles,error:courierProfilesError}=courierIds.length?await db.from("perfiles").select("id,nombre_completo").in("id",courierIds):({data:[],error:null});
 const courierNameById=new Map((courierProfiles||[]).map(p=>[String(p.id),p.nombre_completo]));
 if(requestVersion!==sellerOrdersLoadVersion)return;
 if(assignmentQueryError)console.error("Seller delivery assignments:",assignmentQueryError.message);
 const assignmentError=Boolean(assignmentQueryError);
 const assignmentByOrder=new Map((assignmentRows||[]).filter(x=>["assigned","accepted","picked_up"].includes(x.status)).map(x=>[String(x.order_id),x]));
 const availableCouriers=courierRows||[];
 const nextByMethod={
  delivery:{recibido:["aceptado","cancelado"],aceptado:["preparando","cancelado"],preparando:["en_camino"],en_camino:["entregado"]},
  recogida:{recibido:["aceptado","cancelado"],aceptado:["preparando","cancelado"],preparando:["listo_recoger"]},
  encomienda:{recibido:["aceptado","cancelado"],costo_acordado:["despachado"]}
 };
 modal("Pedidos recibidos",'<div class="seller-orders-toolbar"><b>'+orders.length+' pedido(s)</b><button class="btn btn-outline" id="refreshSellerOrders">Actualizar</button></div>'+(orders.length?orders.map(o=>{
  const method=o.metodo_entrega||"delivery",next=(nextByMethod[method]||nextByMethod.delivery)[o.estado]||[],choices=readOnly?[o.estado]:[o.estado,...next];
  const quoteAvailable=!readOnly&&method==="encomienda"&&o.estado==="aceptado"&&o.estado_envio!=="confirmado";
  const quoteBlock=method==="encomienda"?'<div class="seller-order-section"><b>Encomienda</b><span>Empresa: '+esc(o.empresa_encomienda||"Pendiente")+' · Costo: '+(o.estado_envio==="pendiente_cotizacion"?"Por cotizar":money(o.costo_envio))+'</span>'+(quoteAvailable?'<form class="parcel-quote-form" data-parcel-quote="'+esc(o.id)+'"><label>Empresa de encomienda<input name="empresa" required maxlength="100" value="'+esc(o.empresa_encomienda||"")+'" placeholder="Ej. Cargo Expreso"></label><label>Costo de envío ($)<input name="costo" type="number" min="0" max="500" step="0.01" required value="'+(o.estado_envio==="pendiente_confirmacion"?Number(o.costo_envio).toFixed(2):"")+'"></label><button class="btn btn-primary" type="submit">'+(o.estado_envio==="pendiente_confirmacion"?"Actualizar cotización":"Enviar propuesta de costo")+'</button></form>':o.estado_envio==="pendiente_confirmacion"?'<small>Esperando que el comprador acepte el costo propuesto.</small>':o.estado_envio==="confirmado"?'<small class="parcel-confirmed">Costo acordado con el comprador. Ya puedes despachar.</small>':"")+'</div>':"";
  const methodName=({recogida:"Recogida en local",delivery:"Delivery",encomienda:"Encomienda"})[method]||method;
  const activeAssignment=assignmentByOrder.get(String(o.id));
  const pickupTracking=trackingByOrder.get(String(o.id)),pickupTrackingActive=pickupTracking?.status==="active"&&new Date(pickupTracking.expires_at).getTime()>Date.now();
  const pickupTrackingBlock=method==="recogida"&&o.estado==="listo_recoger"?(pickupTracking?.status==="arrived"?'<div class="order-live-tracking is-arrived"><b>El cliente llegó a la tienda</b><small>El comprador confirmó su llegada. Puedes completar la entrega.</small></div>':pickupTrackingActive?'<div class="order-live-tracking" data-route-estimate="'+esc(o.id)+'" data-tracking-type="pickup"><b>El cliente va en camino</b><strong class="tracking-eta">Calculando tiempo estimado…</strong><a class="tracking-map-link" href="https://www.openstreetmap.org/?mlat='+esc(pickupTracking.latitude)+'&mlon='+esc(pickupTracking.longitude)+'#map=17/'+esc(pickupTracking.latitude)+'/'+esc(pickupTracking.longitude)+'" target="_blank" rel="noopener noreferrer">Ver ubicación del cliente ↗</a><small class="tracking-attribution">© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors</small></div>':'<div class="order-live-tracking is-waiting"><b>Pedido listo para recoger</b><small>Esperando que el cliente confirme que va en camino.</small></div>'):"";
  const assignmentLabels={assigned:"Asignado",accepted:"Aceptado por repartidor",picked_up:"Pedido recogido"};
  const currentCourierName=activeAssignment?courierNameById.get(String(activeAssignment.courier_id))||("Repartidor "+String(activeAssignment.courier_id).slice(0,8)):"";
  const canReassign=activeAssignment&&["assigned","accepted"].includes(activeAssignment.status);
  const courierOptions=availableCouriers.map(c=>{const ready=Boolean(c.is_online&&c.is_available&&Number(c.active_deliveries)===0),state=!c.is_online?"Desconectado":!c.is_available?"No disponible":Number(c.active_deliveries)>0?"Ocupado · "+c.active_deliveries+" entrega(s)":"Conectado · Disponible";return '<option value="'+esc(c.courier_id)+'" '+(ready?"":"disabled")+'>'+esc(c.full_name)+' · '+(c.fleet_type==="platform"?"Flota CercaSV":"Flota del negocio")+' · '+state+'</option>'}).join("");
  const assignmentBlock=!readOnly&&method==="delivery"&&["preparando","en_camino"].includes(o.estado)?(assignmentError?'<div class="seller-order-note"><b>No se pudo verificar el reparto</b><p>Actualiza los pedidos antes de asignar un repartidor.</p></div>':courierListError?'<div class="seller-order-note"><b>No se pudo consultar la disponibilidad</b><p>'+esc(courierListError.message)+'</p></div>':activeAssignment?'<div class="seller-order-section"><b>Reparto · '+esc(assignmentLabels[activeAssignment.status]||activeAssignment.status)+'</b><span>'+esc(currentCourierName)+'</span>'+(canReassign?'<form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'"><label>Reasignar a<select name="courier_id" required><option value="">Selecciona un repartidor disponible</option>'+courierOptions+'</select></label><button type="submit" class="btn btn-outline">Reasignar repartidor</button></form>':'<small>La reasignación se bloquea cuando el repartidor recoge el pedido.</small>')+'</div>':'<form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'"><label>Repartidores registrados<select name="courier_id" required><option value="">Selecciona un repartidor</option>'+courierOptions+'</select></label>'+(availableCouriers.some(c=>c.is_online&&c.is_available&&Number(c.active_deliveries)===0)?'':'<small>No hay repartidores conectados, disponibles y libres. Puedes consultar el estado de cada integrante en la lista.</small>')+'<button type="submit" class="btn btn-outline" '+(availableCouriers.some(c=>c.is_online&&c.is_available&&Number(c.active_deliveries)===0)?'':'disabled')+'>Asignar repartidor</button></form>'):"";
  return '<article class="order-card seller-order-card"><div class="seller-order-top"><b>Pedido '+esc(o.id.slice(0,8))+'</b><span class="status">'+esc(labels[o.estado]||o.estado)+'</span></div><p class="seller-order-total">'+money(o.total)+' <small>· Productos '+money(o.subtotal)+' + envío '+money(o.costo_envio)+'</small></p><div class="seller-order-section"><b>Entrega · '+methodName+'</b><span>'+esc(o.nombre_receptor||"Cliente")+' · '+esc(o.municipio||"")+', '+esc(o.departamento||"")+'</span><span>'+esc(o.direccion_texto||"")+'</span>'+(o.colonia?'<span>Colonia: '+esc(o.colonia)+'</span>':"")+(o.referencias?'<span>Referencia: '+esc(o.referencias)+'</span>':"")+'</div><div class="seller-order-section"><b>Productos</b>'+o.detalle_pedido.map(d=>'<span>'+esc(d.nombre_producto)+' × '+esc(d.cantidad)+' · '+money(d.total_linea)+'</span>').join("")+'</div>'+quoteBlock+(o.notas_comprador?'<div class="seller-order-note"><b>Indicaciones del comprador</b><p>'+esc(o.notas_comprador)+'</p></div>':"")+assignmentBlock+pickupTrackingBlock+'<small class="seller-order-date">'+esc(new Date(o.creado_en).toLocaleString("es-SV"))+'</small>'+(choices.length>1?'<label class="seller-order-status-label">Actualizar estado<select data-status="'+esc(o.id)+'">'+choices.map(st=>'<option value="'+esc(st)+'" '+(st===o.estado?"selected":"")+'>'+esc(labels[st]||st)+'</option>').join("")+'</select></label>':method==="encomienda"&&o.estado==="aceptado"?'<small>Envía la propuesta de encomienda para que el comprador confirme el costo.</small>':"")+'</article>';
 }).join(""):'<div class="empty-products"><h3>Aún no tienes pedidos</h3><p>Cuando un cliente compre en tu tienda, aparecerá aquí.</p></div>'));
 $("#refreshSellerOrders")?.addEventListener("click",()=>sellerOrders(shop));
 $("#modal").querySelectorAll("[data-route-estimate]").forEach(element=>renderOrderRouteEstimate(element));
 if(sellerOrderTrackingChannel)db.removeChannel(sellerOrderTrackingChannel);
 sellerOrderTrackingChannel=db.channel("seller-order-tracking-"+String(shop.id)).on("postgres_changes",{event:"*",schema:"public",table:"order_tracking"},payload=>{const orderId=String(payload.new?.order_id||payload.old?.order_id||"");if($("#modal #refreshSellerOrders")&&orders.some(o=>String(o.id)===orderId))sellerOrders(shop,options)}).subscribe();
 $("#modal").querySelectorAll("[data-parcel-quote]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector("button"),fd=new FormData(form);btn.disabled=true;btn.textContent="Enviando…";const {error}=await db.rpc("cotizar_encomienda",{p_pedido_id:form.dataset.parcelQuote,p_empresa:String(fd.get("empresa")).trim(),p_costo:Number(fd.get("costo"))});if(error){notify(error.message||"No se pudo guardar la cotización.");btn.disabled=false;btn.textContent="Enviar propuesta de costo"}else{notify("Propuesta enviada al comprador.");sellerOrders(shop)}});
 $("#modal").querySelectorAll("[data-assign-courier]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button"),courierId=String(new FormData(form).get("courier_id")||"").trim();if(!courierId){notify("Selecciona un repartidor disponible.");return}button.disabled=true;button.textContent="Guardando…";const {error}=await db.rpc("cercasv_assign_delivery_by_id",{p_order_id:form.dataset.assignCourier,p_courier_id:courierId});if(error){notify(error.message||"No se pudo asignar el repartidor.");button.disabled=false;button.textContent=activeAssignment?"Reasignar repartidor":"Asignar repartidor";return}notify("Repartidor asignado correctamente.");sellerOrders(shop,options)});
 $("#modal").querySelectorAll("[data-status]").forEach(select=>select.onchange=async()=>{const currentOrder=orders.find(o=>o.id===select.dataset.status),oldStatus=currentOrder?.estado;select.disabled=true;const {error}=await db.rpc("actualizar_estado_pedido",{p_pedido_id:select.dataset.status,p_nuevo_estado:select.value});if(error){notify(error.message||"No se pudo actualizar el pedido.");select.disabled=false;select.value=oldStatus||select.value}else{notify("Estado del pedido actualizado.");sellerOrders(shop)}});
}
 return Object.freeze({sellerOrders});
}
global.CercaSvSellerOrders=Object.freeze({create});
})(window);
