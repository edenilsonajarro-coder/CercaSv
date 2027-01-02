(function(global){"use strict";function create(deps){const {db,$,notify,money,esc,formatQuantity,getUser,getActiveWorkspace,getActiveTab,authModal,showPage,orderTracking}=deps;let buyerOrdersLoadVersion=0,buyerOrderTrackingChannel=null;let buyerOrdersRealtimeChannel=null,buyerOrdersRealtimeUserId=null,buyerOrdersRefreshTimer=null;function ensureBuyerOrdersRealtime(){const user=getUser();if(!user?.id)return;if(buyerOrdersRealtimeChannel&&buyerOrdersRealtimeUserId===user.id)return;if(buyerOrdersRealtimeChannel)db.removeChannel(buyerOrdersRealtimeChannel);buyerOrdersRealtimeUserId=user.id;buyerOrdersRealtimeChannel=db.channel('buyer-orders-'+user.id).on('postgres_changes',{event:'*',schema:'public',table:'pedidos',filter:'comprador_id=eq.'+user.id},()=>{if(getActiveWorkspace()!=='comprador'||getActiveTab()!=='pedidos')return;clearTimeout(buyerOrdersRefreshTimer);buyerOrdersRefreshTimer=setTimeout(()=>{if($('#buyerOrdersList')&&getActiveWorkspace()==='comprador'&&getActiveTab()==='pedidos')buyerOrdersPage({preserveView:true})},250)}).on('postgres_changes',{event:'*',schema:'public',table:'delivery_confirmation_codes',filter:'buyer_id=eq.'+user.id},()=>{if(getActiveWorkspace()!=='comprador'||getActiveTab()!=='pedidos')return;clearTimeout(buyerOrdersRefreshTimer);buyerOrdersRefreshTimer=setTimeout(()=>{if($('#buyerOrdersList')&&getActiveWorkspace()==='comprador'&&getActiveTab()==='pedidos')buyerOrdersPage({preserveView:true})},250)}).subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')console.warn('Buyer orders Realtime:',status)})}function stopBuyerOrdersRealtime(){clearTimeout(buyerOrdersRefreshTimer);buyerOrdersRefreshTimer=null;if(buyerOrdersRealtimeChannel)db.removeChannel(buyerOrdersRealtimeChannel);buyerOrdersRealtimeChannel=null;buyerOrdersRealtimeUserId=null;} async function buyerOrdersPage(options={}){
 const user=getUser();
 if(!user)return authModal();
 ensureBuyerOrdersRealtime();
 const requestVersion=++buyerOrdersLoadVersion;
 const previousSearch=options.preserveView?String($("#buyerOrdersSearch")?.value||""):"";
 const previousFilter=options.preserveView?($(".buyer-order-stats button[aria-pressed=\"true\"]")?.dataset.orderFilter||"todos"):"todos";
 const {data,error}=await db.from("pedidos").select("*,negocios(nombre),detalle_pedido(*)").eq("comprador_id",user.id).order("creado_en",{ascending:false});
 if(requestVersion!==buyerOrdersLoadVersion)return;
 if(error){notify("No se pudieron cargar tus pedidos: "+error.message);return}
 const orders=data||[];
 const trackableOrders=orders.filter(o=>(o.metodo_entrega==="delivery"&&o.estado==="en_camino")||(o.metodo_entrega==="recogida"&&o.estado==="listo_recoger"));
 const trackingByOrder=new Map();
 if(trackableOrders.length){const {data:trackingRows,error:trackingError}=await db.from("order_tracking").select("order_id,tracking_type,latitude,longitude,status,updated_at,expires_at").in("order_id",trackableOrders.map(o=>o.id));if(requestVersion!==buyerOrdersLoadVersion)return;if(trackingError)console.warn("Buyer order tracking:",trackingError.message);(trackingRows||[]).forEach(row=>trackingByOrder.set(String(row.order_id),row))}
 const deliveryCodesByOrder=new Map();
 const deliveryOrders=orders.filter(o=>o.metodo_entrega==="delivery"&&o.estado==="en_camino");
 if(deliveryOrders.length){const {data:codeRows,error:codeError}=await db.from("delivery_confirmation_codes").select("order_id,code,confirmed_at").in("order_id",deliveryOrders.map(o=>o.id));if(requestVersion!==buyerOrdersLoadVersion)return;if(codeError)console.warn("Buyer delivery confirmation:",codeError.message);(codeRows||[]).forEach(row=>deliveryCodesByOrder.set(String(row.order_id),row))}
 
  const orderEventsByOrder=new Map(),assignmentEventsByOrder=new Map();
  if(orders.length){
   const orderIds=orders.map(o=>o.id);
   const [eventResult,assignmentResult]=await Promise.all([
    db.from("pedido_eventos").select("pedido_id,tipo_evento,estado_anterior,estado_nuevo,actor_id,actor_rol,observacion,ocurrido_en,registrado_en").in("pedido_id",orderIds),
    db.from("delivery_assignment_events").select("order_id,new_status,previous_status,actor_id,notes,created_at,confirmation_verified").in("order_id",orderIds)
   ]);
   if(requestVersion!==buyerOrdersLoadVersion)return;
   if(eventResult.error)console.warn("Buyer order event history:",eventResult.error.message);
   else (eventResult.data||[]).forEach(event=>{
    const key=String(event.pedido_id),list=orderEventsByOrder.get(key)||[];
    list.push(event);orderEventsByOrder.set(key,list);
   });
   if(assignmentResult.error)console.warn("Buyer delivery event history:",assignmentResult.error.message);
   else (assignmentResult.data||[]).forEach(event=>{
    const key=String(event.order_id),list=assignmentEventsByOrder.get(key)||[];
    list.push(event);assignmentEventsByOrder.set(key,list);
   });
  }
const methods={
  delivery:{title:"Delivery",steps:["recibido","aceptado","preparando","en_camino","entregado"],labels:{recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado"}},
  recogida:{title:"Recogida en local",steps:["recibido","aceptado","preparando","listo_recoger","recogido"],labels:{recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",listo_recoger:"Listo para recoger",recogido:"Recogido"}},
  encomienda:{title:"Encomienda",steps:["recibido","aceptado","costo_acordado","despachado","recibido_comprador"],labels:{recibido:"Recibido",aceptado:"Aceptado",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por ti"}}
 };
 const commonLabels={cancelado:"Cancelado"};
 const categoryFor=status=>status==="cancelado"?"cancelados":["entregado","recogido","recibido_comprador"].includes(status)?"completados":["en_camino","listo_recoger","despachado"].includes(status)?"en-ruta":["preparando","costo_acordado"].includes(status)?"preparacion":"pendientes";
 
  const actorLabel=role=>({comprador:"Comprador",vendedor:"Tienda",repartidor:"Repartidor",admin:"Administración",sistema:"Sistema",usuario:"Usuario",historial:"Registro histórico"}[role]||"CercaSV");
  const eventTime=value=>value?new Date(value).toLocaleString("es-SV",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"Hora original no disponible";
  const statusEventLabels={recibido:"Pedido recibido",aceptado:"Pedido aceptado por la tienda",preparando:"Preparación iniciada",en_camino:"Pedido salió para entrega",entregado:"Entrega completada",listo_recoger:"Pedido listo para recoger",recogido:"Pedido recogido",costo_acordado:"Costo de encomienda confirmado",despachado:"Encomienda despachada",recibido_comprador:"Encomienda recibida",cancelado:"Pedido cancelado"};
  const assignmentEventLabels={assigned:"Repartidor asignado",accepted:"Repartidor aceptó el reparto",rejected:"Repartidor rechazó el reparto",picked_up:"El pedido salió del negocio",delivered:"Entrega confirmada por el repartidor",incident:"Incidencia reportada"};
  const renderOrderHistory=o=>{
   const orderEvents=orderEventsByOrder.get(String(o.id))||[],assignmentEvents=assignmentEventsByOrder.get(String(o.id))||[];
   const hasPickup=assignmentEvents.some(event=>event.new_status==="picked_up");
   const hasDelivered=assignmentEvents.some(event=>event.new_status==="delivered");
   const entries=[];
   orderEvents.forEach(event=>{
    if(event.tipo_evento==="cambio_estado"&&((event.estado_nuevo==="en_camino"&&hasPickup)||(event.estado_nuevo==="entregado"&&hasDelivered)))return;
    const snapshot=event.tipo_evento==="foto_estado_actual";
    const title=snapshot?"Estado al activar el historial: "+(statusEventLabels[event.estado_nuevo]||event.estado_nuevo||"Desconocido"):event.tipo_evento==="pedido_creado"?(event.estado_nuevo==="recibido"?"Pedido recibido":"Pedido registrado"):statusEventLabels[event.estado_nuevo]||event.estado_nuevo||"Cambio de estado";
    entries.push({title,at:event.ocurrido_en,actor:snapshot?"Registro histórico":actorLabel(event.actor_rol),note:event.observacion||"",snapshot});
   });
   assignmentEvents.forEach(event=>{
    const title=assignmentEventLabels[event.new_status];if(!title)return;
    const note=[event.notes,event.new_status==="delivered"&&event.confirmation_verified?"Código de entrega validado":""].filter(Boolean).join(" · ");
    entries.push({title,at:event.created_at,actor:["rejected","accepted","picked_up","delivered","incident"].includes(event.new_status)?"Repartidor":event.actor_id?"Tienda / sistema":"Sistema",note,snapshot:false});
   });
   entries.sort((a,b)=>{
    if(!a.at&&!b.at)return 0;
    if(!a.at)return 1;
    if(!b.at)return -1;
    return new Date(a.at)-new Date(b.at);
   });
   if(!entries.length)return '<details class="buyer-order-history"><summary>Historial de actividad <span>Disponible conforme avance el pedido</span></summary><p class="buyer-order-history-empty">Los cambios de estado aparecerán aquí.</p></details>';
   return '<details class="buyer-order-history"><summary>Historial de actividad <span>'+entries.length+' registro(s)</span></summary><ol class="buyer-order-history-list">'+entries.map(entry=>'<li class="'+(entry.snapshot?"is-snapshot":"")+'"><span class="buyer-order-history-marker" aria-hidden="true"></span><div class="buyer-order-history-copy"><b>'+esc(entry.title)+'</b><small>'+esc(eventTime(entry.at))+' · '+esc(entry.actor)+'</small>'+(entry.note?'<p>'+esc(entry.note)+'</p>':"")+'</div></li>').join("")+'</ol></details>';
  };
const explanationFor=(o,status)=>{
  const messages={
   recibido:"La tienda recibió tu pedido y debe revisarlo.",
   aceptado:"La tienda aceptó tu compra. Pronto comenzará a prepararla.",
   preparando:"La tienda está preparando tus productos.",
   en_camino:"Tu pedido va en camino. Mantente atento para recibirlo.",
   entregado:"Tu pedido figura como entregado. ¡Gracias por comprar local!",
   listo_recoger:"Tu pedido está listo. Ya puedes pasar a recogerlo.",
   recogido:"La recogida quedó confirmada. ¡Gracias por comprar local!",
   costo_acordado:"El costo del envío fue acordado. La tienda continuará con el despacho.",
   despachado:"Tu encomienda fue despachada. Confirma cuando la recibas.",
   recibido_comprador:"Tu encomienda figura como recibida. ¡Gracias por comprar local!",
   cancelado:"Este pedido fue cancelado."
  };
  if(o.metodo_entrega==="encomienda"&&o.estado_envio==="pendiente_cotizacion")return "La tienda está preparando la propuesta de empresa y costo del envío.";
  if(o.metodo_entrega==="encomienda"&&o.estado_envio==="pendiente_confirmacion")return "La tienda propuso "+money(o.costo_envio)+" con "+(o.empresa_encomienda||"la empresa indicada")+". Revisa y acepta el costo para continuar.";
  return messages[status]||"Consulta el estado de tu pedido con la tienda.";
 };
 const renderOrder=o=>{
  const method=methods[o.metodo_entrega]||methods.delivery,status=String(o.estado||"recibido"),category=categoryFor(status),idx=method.steps.indexOf(status);
  const statusLabel=method.labels[status]||commonLabels[status]||"En actualización";
  const tracking=trackingByOrder.get(String(o.id)),trackingFresh=tracking?.status==="active"&&new Date(tracking.expires_at).getTime()>Date.now();
  let trackingPanel="";
  if(method.title==="Delivery"&&status==="en_camino"){
   const deliveryCode=deliveryCodesByOrder.get(String(o.id));
   const confirmationPanel=deliveryCode&&!deliveryCode.confirmed_at?'<section class="order-live-tracking is-waiting"><b>Tu código de entrega</b><strong class="buyer-delivery-code" style="display:block;font-size:1.8rem;letter-spacing:.22em;margin:.45rem 0">'+esc(deliveryCode.code)+'</strong><small>Compártelo con el repartidor únicamente cuando tengas tu pedido en tus manos.</small></section>':"";
   trackingPanel=confirmationPanel+(trackingFresh?'<section class="order-live-tracking" data-route-estimate="'+esc(o.id)+'" data-tracking-type="delivery"><div><b>Repartidor en camino</b><small>Ubicación compartida temporalmente</small></div><strong class="tracking-eta">Calculando ruta…</strong><a class="tracking-map-link" href="https://www.openstreetmap.org/?mlat='+esc(tracking.latitude)+'&mlon='+esc(tracking.longitude)+'#map=17/'+esc(tracking.latitude)+'/'+esc(tracking.longitude)+'" target="_blank" rel="noopener noreferrer">Ver ubicación del repartidor ↗</a><small class="tracking-attribution">© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors</small></section>':'<section class="order-live-tracking is-waiting"><b>Tu pedido va en camino</b><small>El repartidor aún no ha activado la ubicación compartida. El tiempo estimado aparecerá cuando esté disponible.</small></section>');
  }else if(method.title==="Recogida en local"&&status==="listo_recoger"){
   trackingPanel=tracking?.status==="arrived"?'<section class="order-live-tracking is-arrived"><b>Ya llegaste a la tienda</b><small>La tienda ya puede ver que estás en el establecimiento.</small></section>':trackingFresh?'<section class="order-live-tracking" data-route-estimate="'+esc(o.id)+'" data-tracking-type="pickup"><div><b>Vas en camino a la tienda</b><small>Tu ubicación se comparte temporalmente con el negocio.</small></div><strong class="tracking-eta">Calculando ruta…</strong><small class="tracking-attribution">© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors</small>'+(orderTracking.hasWatch(o.id)?'<button type="button" class="btn btn-outline" data-stop-pickup-tracking="'+esc(o.id)+'">Dejar de compartir ubicación</button>':'<button type="button" class="btn btn-outline" data-start-pickup-tracking="'+esc(o.id)+'">Reanudar ubicación</button>')+'<button type="button" class="btn btn-outline" data-pickup-arrived="'+esc(o.id)+'">Ya llegué a la tienda</button></section>':'<section class="order-live-tracking is-waiting"><b>Tu pedido está listo para recoger</b><small>Indica cuándo salgas para que la tienda pueda estimar tu llegada.</small><button type="button" class="btn btn-primary" data-start-pickup-tracking="'+esc(o.id)+'">Voy en camino</button></section>';
  }
  const progress=status==="cancelado"?'<div class="order-progress cancelled"><span>Pedido cancelado</span></div>':'<div class="order-progress"><ol>'+method.steps.map((step,i)=>'<li class="'+(i<idx?"done":i===idx?"current":"")+'"><span>'+(i<idx?"✓":i+1)+'</span><small>'+method.labels[step]+'</small></li>').join("")+'</ol></div>';
  const parcelInfo=o.metodo_entrega==="encomienda"?'<div class="buyer-parcel-meta">'+(o.empresa_encomienda?'<span>Empresa: '+esc(o.empresa_encomienda)+'</span>':"")+'<span>Envío: '+money(o.costo_envio)+'</span></div>':"";
  const confirmReceipt=(o.metodo_entrega==="recogida"&&status==="listo_recoger")||(o.metodo_entrega==="encomienda"&&status==="despachado");
  const receiptLabel=o.metodo_entrega==="recogida"?"Confirmar que recogí mi pedido":"Confirmar que recibí mi encomienda";
  const details=(o.detalle_pedido||[]).map(d=>'<span>'+esc(d.nombre_producto)+' × '+formatQuantity(d.cantidad,d.unidad_medida)+'</span>').join("");
  const storeName=o.negocios?.nombre||"Tienda local";
  
   const deliveryAddress=[o.direccion_texto,o.colonia,o.municipio,o.departamento].filter(Boolean).join(", ");
   const deliveryInfo=method.title==="Recogida en local"
    ?'<div class="buyer-order-recipient-line"><span>Recoge:</span><b>'+esc(o.nombre_receptor||"Persona autorizada")+'</b></div>'
    :'<section class="buyer-order-recipient"><div><small>Recibe</small><b>'+esc(o.nombre_receptor||"No indicado")+'</b></div><div><small>Contacto</small><b>'+(o.telefono_receptor?esc(o.telefono_receptor):"No registrado")+'</b></div><details class="buyer-order-address"><summary>Ver dirección y referencias</summary><p>'+esc(deliveryAddress||"Dirección no disponible")+'</p>'+(o.referencias?'<small>Referencia: '+esc(o.referencias)+'</small>':"")+(o.notas_comprador?'<small>Nota: '+esc(o.notas_comprador)+'</small>':"")+'</details></section>';
   const historyHtml=renderOrderHistory(o);

   const created=o.creado_en?new Date(o.creado_en).toLocaleString("es-SV",{dateStyle:"medium",timeStyle:"short"}):"Fecha no disponible";
  const searchText=[o.id,storeName,...(o.detalle_pedido||[]).map(d=>d.nombre_producto)].join(" ").toLocaleLowerCase("es");
  return '<article class="order-card buyer-order buyer-order-enhanced" data-order-category="'+category+'" data-order-search="'+esc(searchText)+'"><header class="buyer-order-head"><div><small>PEDIDO · '+esc(created)+'</small><b>Pedido #'+esc(String(o.id).slice(0,8).toUpperCase())+'</b></div><span class="status status-'+category+'">'+esc(statusLabel)+'</span></header><div class="buyer-order-summary"><div><b>'+esc(storeName)+'</b><small>'+method.title+'</small></div><strong>'+money(o.total)+'</strong></div>'+deliveryInfo+'<p class="buyer-order-explanation">'+esc(explanationFor(o,status))+'</p>'+trackingPanel+parcelInfo+progress+historyHtml+'<details class="buyer-order-details"><summary>Ver productos y detalles <span>'+((o.detalle_pedido||[]).length)+' artículo(s)</span></summary><div class="buyer-order-products">'+(details||'<span>Sin detalle de productos disponible.</span>')+'</div><div class="buyer-order-costs"><span>Productos <b>'+money(o.subtotal)+'</b></span><span>Envío <b>'+money(o.costo_envio)+'</b></span><span>Total <b>'+money(o.total)+'</b></span></div></details><div class="buyer-order-actions">'+(o.estado_envio==="pendiente_confirmacion"&&o.metodo_entrega==="encomienda"?'<button class="btn btn-primary" data-confirm-parcel="'+esc(o.id)+'">Aceptar costo de encomienda</button>':"")+(confirmReceipt?'<button class="btn btn-primary" data-confirm-receipt="'+esc(o.id)+'">'+receiptLabel+'</button>':"")+(status==="recibido"?'<button class="btn btn-outline" data-cancel="'+esc(o.id)+'">Cancelar pedido</button>':"")+'</div></article>';
 };
 const counts={todos:orders.length,pendientes:0,preparacion:0,"en-ruta":0,completados:0,cancelados:0};
 orders.forEach(o=>counts[categoryFor(String(o.estado||"recibido"))]++);
 const activeCount=counts.pendientes+counts.preparacion+counts["en-ruta"];
  counts.activos=activeCount;
 const sortedOrders=[...orders].sort((a,b)=>{const active=status=>!["completados","cancelados"].includes(categoryFor(String(status||"recibido")));return Number(active(b.estado))-Number(active(a.estado))||new Date(b.creado_en||0)-new Date(a.creado_en||0)});
  const screen=$("#pageScreen");if(!screen)return;screen.innerHTML='<section class="buyer-orders-intro buyer-orders-page-intro"><div class="buyer-orders-page-copy"><span>HISTORIAL DE COMPRAS</span><h1>Mis pedidos</h1><p>Consulta el avance de cada compra, revisa sus detalles y confirma cuando recibas tus productos.</p></div><div class="buyer-orders-page-symbol" aria-hidden="true"><svg class="buyer-orders-page-svg" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false"><path d="M18.5 8.5H38L47 17.5V47.5C47 50 45 52 42.5 52H18.5C16 52 14 50 14 47.5V13C14 10.5 16 8.5 18.5 8.5Z" fill="#F8FCF8" stroke="#176B55" stroke-width="2.3" stroke-linejoin="round"/><path d="M38 9V18H47" stroke="#176B55" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M22 26H38M22 33H34M22 40H31" stroke="#78A68A" stroke-width="2.6" stroke-linecap="round"/><circle cx="43.5" cy="44.5" r="10" fill="#E4F2E6" stroke="#176B55" stroke-width="2.2"/><path d="M39 44.5L42.2 47.5L48.2 41.5" stroke="#176B55" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div></section><div class="buyer-order-stats"><button type="button" data-order-filter="activos" aria-label="Ver pedidos activos"><strong>'+activeCount+'</strong><span>Activos</span></button><button type="button" data-order-filter="completados" aria-label="Ver pedidos completados"><strong>'+counts.completados+'</strong><span>Completados</span></button><button type="button" data-order-filter="cancelados" aria-label="Ver pedidos cancelados"><strong>'+counts.cancelados+'</strong><span>Cancelados</span></button></div><div class="orders-toolbar orders-toolbar-enhanced"><label class="buyer-order-search"><span aria-hidden="true">⌕</span><input id="buyerOrdersSearch" type="search" placeholder="Buscar por tienda, producto o pedido" autocomplete="off"></label><button class="btn btn-outline" id="refreshBuyerOrders" type="button" aria-label="Actualizar pedidos">↻</button></div>'+(orders.length?'<div id="buyerOrdersList" aria-live="polite">'+sortedOrders.map(renderOrder).join("")+'</div><p id="buyerOrdersEmpty" class="buyer-orders-empty" hidden>No encontramos pedidos con esos criterios.</p>':'<div class="buyer-orders-empty buyer-orders-first"><span>🛍️</span><h3>Todavía no tienes pedidos</h3><p>Cuando completes una compra, podrás seguirla desde aquí.</p><button type="button" class="btn btn-primary" id="exploreFromOrders">Explorar tiendas</button></div>');
 const root=$("#pageScreen");if(!root)return;
 const orderCount=global.document.createElement("p");orderCount.id="buyerOrdersCount";orderCount.className="buyer-orders-count";orderCount.setAttribute("aria-live","polite");const listForCount=$("#buyerOrdersList");if(listForCount)listForCount.before(orderCount);
 $("#refreshBuyerOrders")?.addEventListener("click",()=>buyerOrdersPage({preserveView:true}));
 $("#exploreFromOrders")?.addEventListener("click",()=>showPage("home"));
 let selectedFilter=previousFilter;
  root.querySelectorAll(".buyer-order-stats [data-order-filter]").forEach(button=>{const active=selectedFilter!=="todos"&&button.dataset.orderFilter===selectedFilter;button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active))});
 const applyOrderFilters=()=>{
  const query=String($("#buyerOrdersSearch")?.value||"").trim().toLocaleLowerCase("es");
  let visible=0;
  root.querySelectorAll(".buyer-order").forEach(card=>{
   const categoryMatch=selectedFilter==="todos"||(selectedFilter==="activos"?["pendientes","preparacion","en-ruta"].includes(card.dataset.orderCategory):card.dataset.orderCategory===selectedFilter);
   const searchMatch=!query||(card.dataset.orderSearch||"").includes(query);
   const show=categoryMatch&&searchMatch;card.hidden=!show;if(show)visible++;
  });
  const count=$("#buyerOrdersCount");if(count)count.textContent=visible+" de "+orders.length+" pedido(s)";
  const empty=$("#buyerOrdersEmpty");if(empty){empty.hidden=visible!==0;empty.textContent=query?"No encontramos pedidos con esos criterios.":selectedFilter==="activos"?"No tienes pedidos activos. Puedes consultar tus compras anteriores en el historial.":selectedFilter==="completados"?"Todavía no tienes pedidos completados.":"No tienes pedidos cancelados."}
 };
 root.querySelectorAll(".buyer-order-stats [data-order-filter]").forEach(button=>button.addEventListener("click",()=>{
  selectedFilter=selectedFilter===button.dataset.orderFilter?"todos":button.dataset.orderFilter;
  root.querySelectorAll(".buyer-order-stats [data-order-filter]").forEach(item=>{const active=selectedFilter!=="todos"&&item.dataset.orderFilter===selectedFilter;item.classList.toggle("active",active);item.setAttribute("aria-pressed",String(active))});
  applyOrderFilters();
 }));
 const searchBox=$("#buyerOrdersSearch");if(searchBox){searchBox.value=previousSearch;searchBox.addEventListener("input",applyOrderFilters)}
 root.querySelectorAll("[data-start-pickup-tracking]").forEach(button=>button.addEventListener("click",()=>orderTracking.beginOrderLocationTracking(button.dataset.startPickupTracking,"pickup",button,()=>buyerOrdersPage())));
 root.querySelectorAll("[data-pickup-arrived]").forEach(button=>button.addEventListener("click",()=>orderTracking.confirmPickupArrival(button.dataset.pickupArrived,button)));
  root.querySelectorAll("[data-stop-pickup-tracking]").forEach(button=>button.addEventListener("click",()=>orderTracking.endOrderLocationTracking(button.dataset.stopPickupTracking,"pickup",button,()=>buyerOrdersPage())));
 root.querySelectorAll("[data-route-estimate]").forEach(element=>orderTracking.renderOrderRouteEstimate(element));
 if(buyerOrderTrackingChannel)db.removeChannel(buyerOrderTrackingChannel);
 buyerOrderTrackingChannel=orderTracking.bindOrderTrackingRealtime(()=>{if($("#buyerOrdersList")&&getActiveWorkspace()==="comprador"&&getActiveTab()==="pedidos")buyerOrdersPage({preserveView:true})});
 applyOrderFilters();
 root.querySelectorAll("[data-cancel]").forEach(b=>b.onclick=async()=>{
  if(!global.confirm("¿Cancelar este pedido y devolver el stock?"))return;
  b.disabled=true;const {error}=await db.rpc("cancelar_pedido_comprador",{p_pedido_id:b.dataset.cancel});
  if(error){notify(error.message);b.disabled=false}else{notify("Pedido cancelado");buyerOrdersPage()}
 });
 root.querySelectorAll("[data-confirm-parcel]").forEach(b=>b.onclick=async()=>{
  b.disabled=true;b.textContent="Confirmando costo…";
  const {error}=await db.rpc("confirmar_costo_encomienda",{p_pedido_id:b.dataset.confirmParcel});
  if(error){notify(error.message||"No se pudo confirmar el costo.");b.disabled=false;b.textContent="Aceptar costo de encomienda"}else{notify("Costo de encomienda acordado.");buyerOrdersPage()}
 });
 root.querySelectorAll("[data-confirm-receipt]").forEach(b=>b.onclick=async()=>{
  if(!global.confirm("¿Confirmas que recibiste tu pedido?"))return;
  b.disabled=true;b.textContent="Registrando recepción…";
  const {error}=await db.rpc("confirmar_recepcion_pedido",{p_pedido_id:b.dataset.confirmReceipt});
  if(error){notify(error.message||"No se pudo registrar la recepción.");b.disabled=false;b.textContent="Confirmar recepción"}else{notify("Recepción registrada correctamente.");buyerOrdersPage()}
 });
} return Object.freeze({buyerOrdersPage,ensureBuyerOrdersRealtime,stopBuyerOrdersRealtime})}global.CercaSvBuyerOrders=Object.freeze({create})})(window);