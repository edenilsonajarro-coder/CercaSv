(function(global){
"use strict";
let sellerOrderTrackingChannel=null;
function create(deps){
 const {db,modal,notify,$,esc,money,renderOrderRouteEstimate}=deps;
 let sellerOrdersRealtimeChannel=null,sellerOrdersRealtimeBusinessId=null,sellerOrdersRefreshTimer=null,sellerOrdersLoadVersion=0;
 const sellerCourierNameCache=new Map();
 function withTimeout(promise,message,ms=15000){
  return new Promise(resolve=>{
   const timer=setTimeout(()=>resolve({data:null,error:new Error(message)}),ms);
   Promise.resolve(promise).then(result=>{clearTimeout(timer);resolve(result)},error=>{clearTimeout(timer);resolve({data:null,error})});
  });
 }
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
   if(!(options.container?document.querySelector(options.container+" #refreshSellerOrders"):$("#modal #refreshSellerOrders")))return;
   if(sellerOrdersRefreshTimer)clearTimeout(sellerOrdersRefreshTimer);
   sellerOrdersRefreshTimer=setTimeout(()=>{
    sellerOrdersRefreshTimer=null;
    if(options.container?document.querySelector(options.container+" #refreshSellerOrders"):$("#modal #refreshSellerOrders"))sellerOrders(shop,options);
   },900);
  };
  const channelTopic="realtime:seller-orders-live-"+String(shop.id);
  // create() may be invoked again by the workspace or retry button. Supabase can
  // return an already-subscribed channel with this topic, where adding .on() fails.
  const staleChannels=typeof db.getChannels==="function"?db.getChannels().filter(channel=>channel.topic===channelTopic):[];
  staleChannels.forEach(channel=>{try{db.removeChannel(channel)}catch(error){console.warn("Seller orders stale channel cleanup:",error)}});
  sellerOrdersRealtimeChannel=db.channel("seller-orders-live-"+String(shop.id))
   .on("postgres_changes",{event:"*",schema:"public",table:"pedidos",filter:"negocio_id=eq."+shop.id},refresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"delivery_assignments",filter:"business_id=eq."+shop.id},refresh)
   // La presencia cambia con frecuencia; no recargamos todos los pedidos por cada heartbeat.
   .on("postgres_changes",{event:"*",schema:"public",table:"business_memberships",filter:"business_id=eq."+shop.id},refresh)
   .subscribe(status=>{if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.warn("Seller orders Realtime:",status)});
 }
 async function sellerOrders(shop,options={}){
 const requestVersion=++sellerOrdersLoadVersion;
 const readOnly=options.readOnly===true;
 ensureSellerOrdersRealtime(shop,options);
 const currentHost=options.container?document.querySelector(options.container):$("#modal .modal-content");
 if(options.container&&!currentHost)return;
 const hasRenderedOrders=Boolean(currentHost?.querySelector(".seller-orders-app"));
 // Solo mostramos el estado de carga en la primera apertura. Las actualizaciones mantienen
 // visible la última versión hasta que los datos nuevos estén listos.
 if(!hasRenderedOrders){
  if(options.container)currentHost.innerHTML='<div class="seller-orders-loading">Cargando pedidos de tu tienda…</div>';
  else modal("Pedidos",'<div class="seller-analytics-loading">Cargando pedidos de tu tienda…</div>',{fullScreen:true});
 }
 const {data,error}=await withTimeout(
  db.from("pedidos")
   .select("id,metodo_entrega,estado,nombre_receptor,municipio,direccion_texto,creado_en,departamento,telefono_receptor,notas_comprador,colonia,referencias,empresa_encomienda,estado_envio,costo_envio,subtotal,total,detalle_pedido(*)")
   .eq("negocio_id",shop.id).order("creado_en",{ascending:false}),
  "La consulta de pedidos tardó demasiado. Comprueba la conexión e inténtalo de nuevo."
 );
 if(requestVersion!==sellerOrdersLoadVersion)return;
 if(error){notify("No se pudieron cargar los pedidos: "+error.message);const host=options.container?document.querySelector(options.container):$("#modal .modal-content");if(host){host.innerHTML='<div class="empty-products"><h3>No pudimos cargar los pedidos</h3><p>'+esc(error.message)+'</p><button type="button" class="btn btn-outline" id="retrySellerOrders">Reintentar</button></div>';host.querySelector("#retrySellerOrders")?.addEventListener("click",()=>sellerOrders(shop,options))}return}
 const labels={recibido:"Nuevo",aceptado:"Confirmado",preparando:"Preparando",en_camino:"En reparto",entregado:"Entregado",listo_recoger:"Listo para recoger",recogido:"Retirado",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por comprador",cancelado:"Cancelado"};
 const orders=data||[];
 const pickupOrders=orders.filter(o=>o.metodo_entrega==="recogida"&&o.estado==="listo_recoger");
 const deliveryOrders=orders.filter(o=>o.metodo_entrega==="delivery"&&["preparando","listo_recoger","en_camino"].includes(o.estado));
 const orderIds=orders.map(o=>o.id);
 // Consultas independientes en paralelo: el tiempo total deja de ser la suma de cada petición.
 const [trackingResult,assignmentResult,courierResult]=await Promise.all([
  pickupOrders.length?db.from("order_tracking").select("order_id,status,latitude,longitude,updated_at,expires_at").in("order_id",pickupOrders.map(o=>o.id)):Promise.resolve({data:[],error:null}),
  !readOnly&&orderIds.length?db.from("delivery_assignments").select("order_id,status,courier_id,notes,updated_at").in("order_id",orderIds):Promise.resolve({data:[],error:null}),
  !readOnly&&deliveryOrders.length?db.rpc("cercasv_get_available_couriers",{p_business_id:shop.id}):Promise.resolve({data:[],error:null})
 ]);
 if(requestVersion!==sellerOrdersLoadVersion)return;
 const {data:trackingRows,error:trackingError}=trackingResult;
 const {data:assignmentRows,error:assignmentQueryError}=assignmentResult;
 const {data:courierRows,error:courierListError}=courierResult;
 if(trackingError)console.warn("Seller pickup tracking:",trackingError.message);
 const trackingByOrder=new Map((trackingRows||[]).map(row=>[String(row.order_id),row]));
 const courierIds=[...new Set((assignmentRows||[]).filter(x=>["assigned","accepted","picked_up","incident"].includes(x.status)).map(x=>String(x.courier_id||"")).filter(Boolean))];
 // Cache de nombres durante la sesión: solo consulta perfiles que aún no conocemos.
 const missingCourierIds=courierIds.filter(id=>!sellerCourierNameCache.has(id));
 if(missingCourierIds.length){
  const {data:courierProfiles,error:courierProfilesError}=await db.from("perfiles").select("id,nombre_completo").in("id",missingCourierIds);
  if(courierProfilesError)console.warn("Seller courier profiles:",courierProfilesError.message);
  (courierProfiles||[]).forEach(p=>sellerCourierNameCache.set(String(p.id),p.nombre_completo));
 }
 const courierNameById=sellerCourierNameCache;
 if(requestVersion!==sellerOrdersLoadVersion)return;
 if(assignmentQueryError)console.error("Seller delivery assignments:",assignmentQueryError.message);
 const assignmentByOrder=new Map((assignmentRows||[]).filter(x=>["assigned","accepted","picked_up","incident"].includes(x.status)).map(x=>[String(x.order_id),x]));
 const latestClosedAssignmentByOrder=new Map();
 (assignmentRows||[]).filter(x=>x.status==="rejected").sort((a,b)=>new Date(b.updated_at||0)-new Date(a.updated_at||0)).forEach(x=>{const key=String(x.order_id);if(!latestClosedAssignmentByOrder.has(key))latestClosedAssignmentByOrder.set(key,x)});
 const availableCouriers=courierRows||[];
 const nextByMethod={delivery:{recibido:["aceptado","cancelado"],aceptado:["preparando","cancelado"],preparando:["listo_recoger"]},recogida:{recibido:["aceptado","cancelado"],aceptado:["preparando","cancelado"],preparando:["listo_recoger"],listo_recoger:["recogido"]},encomienda:{recibido:["aceptado","cancelado"],costo_acordado:["despachado"]}};
 const counts={new:orders.filter(o=>o.estado==="recibido").length,preparing:orders.filter(o=>["aceptado","preparando"].includes(o.estado)).length,ready:orders.filter(o=>o.estado==="listo_recoger"||(o.estado==="preparando"&&o.metodo_entrega==="delivery")).length,delivery:orders.filter(o=>o.estado==="en_camino").length,history:orders.filter(o=>["entregado","recogido","cancelado","recibido_comprador"].includes(o.estado)).length};
 let activeTab="active",quickFilter="all",searchTerm="",selectedId=(orders.find(o=>!["entregado","recogido","cancelado","recibido_comprador"].includes(o.estado))||orders[0])?.id||null;
 const methodLabel=o=>({recogida:"Recogida en local",delivery:"Entrega a domicilio",encomienda:"Encomienda"})[o.metodo_entrega||"delivery"]||"Entrega";
 const isHistory=o=>["entregado","recogido","cancelado","recibido_comprador"].includes(o.estado);
 const filtered=()=>orders.filter(o=>{
  if(activeTab==="active"&&isHistory(o))return false;
  if(activeTab==="delivery"&&!(o.metodo_entrega==="delivery"&&["en_camino","preparando"].includes(o.estado)))return false;
  if(activeTab==="history"&&!isHistory(o))return false;
  if(activeTab==="active"&&quickFilter==="new"&&o.estado!=="recibido")return false;
  if(activeTab==="active"&&quickFilter==="preparing"&&!["aceptado","preparando"].includes(o.estado))return false;
  if(activeTab==="active"&&quickFilter==="ready"&&!(o.estado==="listo_recoger"||(o.estado==="preparando"&&o.metodo_entrega==="delivery")))return false;
  const q=searchTerm.trim().toLowerCase();
  return !q||[o.id,o.nombre_receptor,o.municipio,o.direccion_texto].some(v=>String(v||"").toLowerCase().includes(q));
 });
 const detailHtml=o=>{
  if(!o)return '<div class="seller-orders-empty"><span>▣</span><h3>No hay pedidos en esta sección</h3><p>Cuando recibas pedidos, podrás gestionarlos desde aquí.</p></div>';
  const method=o.metodo_entrega||"delivery",next=(nextByMethod[method]||nextByMethod.delivery)[o.estado]||[],choices=readOnly?[o.estado]:[o.estado,...next];
  const assignment=assignmentByOrder.get(String(o.id)),lastClosedAssignment=latestClosedAssignmentByOrder.get(String(o.id)),courierName=assignment?courierNameById.get(String(assignment.courier_id))||("Repartidor "+String(assignment.courier_id).slice(0,8)):"";
  const canReassign=assignment&&["assigned","accepted"].includes(assignment.status);
  const courierOptions=availableCouriers.map(c=>{const ready=Boolean(c.is_online&&c.is_available&&Number(c.active_deliveries)===0),state=!c.is_online?"Desconectado":!c.is_available?"No disponible":Number(c.active_deliveries)>0?"Ocupado · "+c.active_deliveries+" entrega(s)":"Conectado · Disponible";return '<option value="'+esc(c.courier_id)+'" '+(ready?"":"disabled")+'>'+esc(c.full_name)+' · '+(c.fleet_type==="platform"?"Flota CercaSV":"Flota del negocio")+' · '+state+'</option>'}).join("");
  const assignmentHtml=!readOnly&&method==="delivery"&&["preparando","en_camino"].includes(o.estado)?((!assignment&&lastClosedAssignment?'<div class="seller-order-alert"><b>'+(lastClosedAssignment.status==="rejected"?"Asignación rechazada":"Incidencia reportada")+':</b> '+esc(lastClosedAssignment.notes||"Sin detalle")+"</div>":"")+(assignmentQueryError?'<div class="seller-order-alert">No se pudo verificar el reparto. Actualiza los pedidos antes de asignar.</div>':courierListError?'<div class="seller-order-alert">'+esc(courierListError.message)+'</div>':assignment?'<div class="seller-order-info"><b>Repartidor asignado</b><span>'+esc(courierName)+' · '+esc(({assigned:"Asignado",accepted:"Reparto aceptado",picked_up:"Pedido recogido",incident:"Incidencia pendiente"})[assignment.status]||assignment.status)+'</span>'+(assignment.status==="incident"?'<button class="btn btn-outline" type="button" data-resolve-incident="'+esc(assignment.id)+'">Resolver incidencia</button><small>No se puede reasignar hasta confirmar que el pedido está bajo control.</small>':canReassign?'<form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'"><label>Reasignar repartidor<select name="courier_id" required><option value="">Seleccionar disponible</option>'+courierOptions+'</select></label><button class="btn btn-outline" type="submit">Reasignar</button></form>':'<small>La reasignación se bloquea después de recoger el pedido.</small>')+'</div>':'<div class="seller-order-info"><b>Asignación de entrega</b><button class="btn btn-primary" type="button" data-auto-assign="'+esc(o.id)+'" '+(availableCouriers.some(c=>c.is_online&&c.is_available&&Number(c.active_deliveries)===0)?"":"disabled")+'>Asignar automáticamente</button><form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'"><label>O asigna manualmente<select name="courier_id" required><option value="">Seleccionar disponible</option>'+courierOptions+'</select></label><button class="btn btn-outline" type="submit" '+(availableCouriers.some(c=>c.is_online&&c.is_available&&Number(c.active_deliveries)===0)?"":"disabled")+'>Asignar repartidor</button></form><small>La asignación automática prioriza al equipo del negocio y evita repartidores ocupados.</small></div>')):"";
  const tracking=trackingByOrder.get(String(o.id)),trackingActive=tracking?.status==="active"&&new Date(tracking.expires_at).getTime()>Date.now();
  const pickupHtml=method==="recogida"&&o.estado==="listo_recoger"?(tracking?.status==="arrived"?'<div class="seller-order-info"><b>El cliente llegó al local</b><span>Confirma el retiro cuando hayas entregado el pedido.</span></div>':trackingActive?'<div class="seller-order-info" data-route-estimate="'+esc(o.id)+'" data-tracking-type="pickup"><b>El cliente va en camino</b><strong class="tracking-eta">Calculando tiempo estimado…</strong><a class="tracking-map-link" href="https://www.openstreetmap.org/?mlat='+esc(tracking.latitude)+'&mlon='+esc(tracking.longitude)+'#map=17/'+esc(tracking.latitude)+'/'+esc(tracking.longitude)+'" target="_blank" rel="noopener noreferrer">Ver ubicación del cliente ↗</a><small>© OpenStreetMap contributors</small></div>':'<div class="seller-order-info"><b>Esperando al cliente</b><span>El pedido está listo para recoger.</span></div>'):"";
  const parcel=method==="encomienda"&&!readOnly?'<div class="seller-order-info"><b>Encomienda</b><span>Empresa: '+esc(o.empresa_encomienda||"Pendiente")+' · Costo: '+(o.estado_envio==="pendiente_cotizacion"?"Por cotizar":money(o.costo_envio))+'</span>'+(o.estado==="aceptado"&&o.estado_envio!=="confirmado"?'<form class="parcel-quote-form" data-parcel-quote="'+esc(o.id)+'"><label>Empresa<input name="empresa" required maxlength="100" value="'+esc(o.empresa_encomienda||"")+'"></label><label>Costo de envío ($)<input name="costo" type="number" min="0" max="500" step="0.01" required value="'+(o.estado_envio==="pendiente_confirmacion"?Number(o.costo_envio).toFixed(2):"")+'"></label><button class="btn btn-primary" type="submit">Enviar cotización</button></form>':o.estado_envio==="confirmado"?"<small>Costo acordado con el comprador. Ya puedes despachar.</small>":"")+'</div>':"";
  const progress=[["recibido","Nuevo"],["aceptado","Confirmado"],["preparando","Preparando"],[method==="recogida"?"listo_recoger":"en_camino",method==="recogida"?"Listo para recoger":"En reparto"],[method==="recogida"?"recogido":"entregado",method==="recogida"?"Retirado":"Entregado"]];
  const progressHtml='<div class="seller-order-progress">'+progress.map(([state,label],i)=>'<span class="'+(o.estado===state?"current":progress.findIndex(x=>x[0]===o.estado)>i?"done":"")+'"><i></i>'+label+'</span>').join("")+'</div>';
  return '<div class="seller-order-detail-head"><div><small>DETALLE DEL PEDIDO</small><h3>Pedido #'+esc(String(o.id).slice(0,8))+' <span class="status">'+esc(labels[o.estado]||o.estado)+'</span></h3><p>Recibido '+esc(new Date(o.creado_en).toLocaleString("es-SV"))+'</p></div><strong class="seller-order-grand-total">'+money(o.total)+'</strong></div>'+progressHtml+'<div class="seller-order-detail-grid"><section class="seller-order-info"><b>Cliente</b><span>'+esc(o.nombre_receptor||"Cliente")+'</span>'+(o.telefono_receptor?'<span>Tel. '+esc(o.telefono_receptor)+'</span>':"")+(o.notas_comprador?'<p>“'+esc(o.notas_comprador)+'”</p>':"")+'</section><section class="seller-order-info"><b>Entrega · '+methodLabel(o)+'</b><span>'+esc(o.municipio||"")+', '+esc(o.departamento||"")+'</span><span>'+esc(o.direccion_texto||"")+'</span>'+(o.colonia?'<span>Colonia: '+esc(o.colonia)+'</span>':"")+(o.referencias?'<span>Referencia: '+esc(o.referencias)+'</span>':"")+'</section><section class="seller-order-info seller-order-products"><b>Productos ('+(o.detalle_pedido||[]).length+')</b>'+(o.detalle_pedido||[]).map(d=>'<div><span>'+esc(d.nombre_producto)+' × '+formatQuantity(d.cantidad,d.unidad_medida||"unidad")+'</span><strong>'+money(d.total_linea)+'</strong></div>').join("")+'</section><section class="seller-order-info seller-order-totals"><b>Totales</b><div><span>Productos</span><strong>'+money(o.subtotal)+'</strong></div><div><span>Envío</span><strong>'+money(o.costo_envio)+'</strong></div><div class="total"><span>Total</span><strong>'+money(o.total)+'</strong></div></section></div>'+parcel+assignmentHtml+pickupHtml+(readOnly?"":'<div class="seller-order-actions">'+(choices.length>1?'<label>Actualizar etapa<select data-status="'+esc(o.id)+'">'+choices.map(st=>'<option value="'+esc(st)+'" '+(st===o.estado?"selected":"")+'>'+esc(labels[st]||st)+'</option>').join("")+'</select></label>':"")+(o.estado==="recibido"?'<small>Revisa existencias y confirma antes de preparar.</small>':"")+'</div>');
 };
 const render=()=>{
  const list=filtered();if(!list.some(o=>String(o.id)===String(selectedId)))selectedId=list[0]?.id||null;
  const selected=orders.find(o=>String(o.id)===String(selectedId));
  const listHtml=list.length?list.map(o=>'<button type="button" class="seller-order-list-item '+(String(o.id)===String(selectedId)?"selected":"")+'" data-select-order="'+esc(o.id)+'"><span class="seller-order-list-top"><b>#'+esc(String(o.id).slice(0,8))+'</b><em class="seller-order-state '+esc(o.estado)+'">'+esc(labels[o.estado]||o.estado)+'</em></span><span class="seller-order-list-customer">'+esc(o.nombre_receptor||"Cliente")+'</span><span class="seller-order-list-bottom"><small>'+methodLabel(o)+' · '+esc(new Date(o.creado_en).toLocaleDateString("es-SV"))+'</small><strong>'+money(o.total)+'</strong></span></button>').join(""):'<div class="seller-orders-empty compact"><span>⌕</span><b>No encontramos pedidos</b><small>Prueba otra búsqueda o cambia el filtro.</small></div>';
  const host=options.container?document.querySelector(options.container):$("#modal .modal-content");if(!host)return;
  host.innerHTML='<div class="seller-orders-app"><div class="seller-orders-heading"><div><span class="seller-orders-kicker">GESTIÓN DE TU NEGOCIO</span><h2>Pedidos</h2><p>Recibe, prepara y da seguimiento a cada compra.</p></div><button class="btn btn-outline" id="refreshSellerOrders" type="button">↻ Actualizar</button></div><div class="seller-orders-stats"><button data-tab="active"><b>'+orders.filter(o=>!isHistory(o)).length+'</b><span>Activos</span></button><button data-tab="new"><b>'+counts.new+'</b><span>Nuevos</span></button><button data-tab="preparing"><b>'+counts.preparing+'</b><span>Preparando</span></button><button data-tab="ready"><b>'+counts.ready+'</b><span>Listos</span></button><button data-tab="delivery"><b>'+counts.delivery+'</b><span>En reparto</span></button><button data-tab="history"><b>'+counts.history+'</b><span>Historial</span></button></div><div class="seller-orders-toolbar"><div class="seller-orders-tabs"><button data-tab="active" class="'+(activeTab==="active"?"active":"")+'">Activos</button><button data-tab="delivery" class="'+(activeTab==="delivery"?"active":"")+'">En reparto</button><button data-tab="history" class="'+(activeTab==="history"?"active":"")+'">Historial</button></div><input id="sellerOrderSearch" type="search" placeholder="Buscar por pedido o cliente…" value="'+esc(searchTerm)+'" aria-label="Buscar pedidos"></div><div class="seller-orders-workspace '+(!selected?"is-empty":"")+'"><div class="seller-orders-list"><div class="seller-orders-list-title"><b>Pedidos</b><small>'+list.length+' resultado(s)</small></div>'+listHtml+'</div>'+(selected?'<div class="seller-orders-detail">'+detailHtml(selected)+'</div>':'')+'</div></div>';
  host.querySelectorAll("[data-tab]").forEach(btn=>btn.addEventListener("click",()=>{const tab=btn.dataset.tab;if(["active","delivery","history"].includes(tab)){activeTab=tab;quickFilter="all"}else{activeTab="active";quickFilter=tab}render();}));
  host.querySelectorAll("[data-select-order]").forEach(btn=>btn.addEventListener("click",()=>{selectedId=btn.dataset.selectOrder;render()}));
  host.querySelector("#sellerOrderSearch")?.addEventListener("input",e=>{searchTerm=e.target.value;const pos=e.target.selectionStart;render();const input=host.querySelector("#sellerOrderSearch");input?.focus();input?.setSelectionRange(pos,pos)});
  host.querySelector("#refreshSellerOrders")?.addEventListener("click",()=>sellerOrders(shop,options));
  host.querySelectorAll("[data-route-estimate]").forEach(el=>renderOrderRouteEstimate(el));
  host.querySelectorAll("[data-parcel-quote]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector("button"),fd=new FormData(form);btn.disabled=true;btn.textContent="Enviando…";const {error}=await db.rpc("cotizar_encomienda",{p_pedido_id:form.dataset.parcelQuote,p_empresa:String(fd.get("empresa")).trim(),p_costo:Number(fd.get("costo"))});if(error){notify(error.message||"No se pudo guardar la cotización.");btn.disabled=false;btn.textContent="Enviar cotización"}else{notify("Propuesta enviada al comprador.");sellerOrders(shop,options)}});
  host.querySelectorAll("[data-auto-assign]").forEach(button=>button.addEventListener("click",async()=>{const orderId=button.dataset.autoAssign;button.disabled=true;button.textContent="Buscando repartidor…";const {data,error}=await db.rpc("cercasv_auto_assign_delivery",{p_order_id:orderId});if(error){notify(error.message||"No se pudo asignar un repartidor automáticamente.");button.disabled=false;button.textContent="Asignar automáticamente";return}notify("Repartidor asignado automáticamente.");sellerOrders(shop,options)}));
  host.querySelectorAll("[data-resolve-incident]").forEach(button=>button.addEventListener("click",async()=>{const resolution=prompt("Confirma cómo se resolvió la incidencia y que el pedido está recuperado o bajo control:");if(!resolution||!resolution.trim())return;button.disabled=true;button.textContent="Resolviendo…";const {error}=await db.rpc("cercasv_resolve_delivery_incident",{p_assignment_id:button.dataset.resolveIncident,p_resolution_note:resolution.trim()});if(error){notify(error.message||"No se pudo resolver la incidencia.");button.disabled=false;button.textContent="Resolver incidencia";return}notify("Incidencia resuelta. Ya puedes reasignar el pedido si hace falta.");sellerOrders(shop,options)}));
  host.querySelectorAll("[data-assign-courier]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button"),courierId=String(new FormData(form).get("courier_id")||"").trim();if(!courierId){notify("Selecciona un repartidor disponible.");return}button.disabled=true;button.textContent="Guardando…";const {error}=await db.rpc("cercasv_assign_delivery_by_id",{p_order_id:form.dataset.assignCourier,p_courier_id:courierId});if(error){notify(error.message||"No se pudo asignar el repartidor.");button.disabled=false;button.textContent="Asignar repartidor";return}notify("Repartidor asignado correctamente.");sellerOrders(shop,options)});
  host.querySelectorAll("[data-status]").forEach(select=>select.onchange=async()=>{const oldStatus=orders.find(o=>o.id===select.dataset.status)?.estado;select.disabled=true;const {error}=await db.rpc("actualizar_estado_pedido",{p_pedido_id:select.dataset.status,p_nuevo_estado:select.value});if(error){notify(error.message||"No se pudo actualizar el pedido.");select.disabled=false;select.value=oldStatus||select.value}else{notify("Estado del pedido actualizado.");sellerOrders(shop,options)}});
 };
 if(!options.container)modal("Pedidos",'<div class="seller-orders-loading">Cargando pedidos de tu tienda…</div>',{fullScreen:true});
 render();
 if(sellerOrderTrackingChannel)db.removeChannel(sellerOrderTrackingChannel);
 sellerOrderTrackingChannel=db.channel("seller-order-tracking-"+String(shop.id)).on("postgres_changes",{event:"*",schema:"public",table:"order_tracking"},payload=>{const orderId=String(payload.new?.order_id||payload.old?.order_id||"");if((options.container?document.querySelector(options.container+" .seller-orders-app"):$("#modal .seller-orders-app"))&&orders.some(o=>String(o.id)===orderId))sellerOrders(shop,options)}).subscribe();

}
 return Object.freeze({sellerOrders});
}
global.CercaSvSellerOrders=Object.freeze({create});
})(window);
