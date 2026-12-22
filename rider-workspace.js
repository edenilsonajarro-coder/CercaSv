/* CercaSV Rider · navegación y pantallas operativas independientes */
(function(root){
 "use strict";
 const originalCourierPanel=root.courierPanel;
 const originalRenderWorkspaceNav=root.renderWorkspaceNav;
 if(typeof originalCourierPanel!=="function"||typeof originalRenderWorkspaceNav!=="function"){
  console.error("CercaSV Rider: no se encontraron los controladores base.");
  return;
 }
 const items=[
  ["trabajo","Trabajo","▣"],
  ["pedidos","Mis pedidos","▤"],
  ["rendimiento","Rendimiento","↗"],
  ["negocios","Negocios","⌖"],
  ["cuenta","Mi cuenta","♙"]
 ];
 let assignmentObserver=null,observerHost=null,observerFrame=0;
 const $=selector=>document.querySelector(selector);
 const isRider=()=>activeWorkspace==="repartidor";
 const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
 function hideBuyerHeader(){
  ["#loginBtn","#locationBtn","#cartBtn","#sellerBtn"].forEach(selector=>{
   const element=$(selector);
   if(element){element.hidden=true;element.setAttribute("aria-hidden","true");element.style.display="none"}
  });
  $(".search")?.setAttribute("hidden","");
  $(".topline")?.setAttribute("hidden","");
  const nav=$(".nav-actions");
  if(nav)nav.classList.add("rider-nav-actions");
 }
 function restoreHeader(){
  ["#loginBtn","#locationBtn","#cartBtn","#sellerBtn"].forEach(selector=>{
   const element=$(selector);
   if(element){element.hidden=false;element.removeAttribute("aria-hidden");element.style.display=""}
  });
  $(".search")?.removeAttribute("hidden");
  $(".topline")?.removeAttribute("hidden");
  $(".nav-actions")?.classList.remove("rider-nav-actions");
 }
 function renderRiderNav(){
  const renderInto=(target,desktop)=>{
   if(!target)return;
   target.innerHTML=items.map(([key,label,icon])=>'<button type="button" class="bottom-tab '+(activeWorkspaceTab===key?"active":"")+'" data-rider-tab="'+key+'" aria-label="'+label+'" aria-current="'+(activeWorkspaceTab===key?"page":"false")+'"><span class="bottom-tab-icon" aria-hidden="true">'+icon+'</span><span>'+label+'</span></button>').join("")+(desktop?'<button type="button" class="desktop-workspace-switch" id="riderWorkspaceSwitch">Cambiar espacio</button>':"");
   target.dataset.workspace="repartidor";
   target.querySelectorAll("[data-rider-tab]").forEach(button=>button.addEventListener("click",()=>openTab(button.dataset.riderTab)));
   target.querySelector("#riderWorkspaceSwitch")?.addEventListener("click",()=>workspaceSelector());
  };
  renderInto($("#bottomNav"),false);
  renderInto($("#desktopWorkspaceNav"),true);
  const desktop=$("#desktopWorkspaceNav");
  if(desktop)desktop.hidden=!user;
  hideBuyerHeader();
 }
 function openTab(tab){
  if(!items.some(item=>item[0]===tab))return;
  activeWorkspaceTab=tab;
  persistWorkspaceState?.();
  renderRiderNav();
  if(tab==="cuenta"){showPage("account");bindRiderAccountBack();return}
  if(tab==="negocios"){renderBusinessMap();return}
  root.courierPanel();
 }
 async function renderBusinessMap(){
  if(!isRider())return;
  showPage("courier");
  const section=$(".courier-workspace");
  if(!section)return;
  const heading=section.querySelector(".courier-page-heading h1"),description=section.querySelector(".courier-page-heading p");
  if(heading)heading.textContent="Negocios";
  if(description)description.textContent="Ubica los comercios afiliados a CercaSV y sus puntos de recogida.";
  const host=$("#courierAssignments");
  if(!host)return;
  host.innerHTML='<section class="rider-navigation-panel rider-business-map-panel"><div class="rider-navigation-heading"><div><span class="courier-eyebrow">MAPA DE COMERCIOS</span><h2>Negocios CercaSV</h2><p>Ubicaciones registradas por los comercios y aprobadas para aparecer en la plataforma.</p></div><span class="rider-navigation-pin" aria-hidden="true">⌖</span></div><div id="riderBusinessMap" class="rider-navigation-map" role="application" aria-label="Mapa de negocios afiliados"></div><p class="rider-navigation-status" id="riderBusinessMapStatus" aria-live="polite">Cargando ubicaciones…</p></section>';
  const {data,error}=await db.from("negocios").select("id,nombre,categoria,direccion_texto,municipio,departamento,latitud,longitud").eq("estado","aprobado").not("latitud","is",null).not("longitud","is",null);
  if(!host.isConnected||activeWorkspaceTab!=="negocios")return;
  const mapHost=host.querySelector("#riderBusinessMap"),status=host.querySelector("#riderBusinessMapStatus");
  if(error){if(status)status.textContent="No se pudieron cargar los negocios: "+(error.message||"Error de conexión");return}
  const businesses=(data||[]).filter(item=>Number.isFinite(Number(item.latitud))&&Number.isFinite(Number(item.longitud)));
  if(!businesses.length){if(status)status.textContent="Todavía no hay negocios aprobados con coordenadas registradas.";mapHost?.remove();return}
  if(!window.L||!mapHost){if(status)status.textContent="El mapa no está disponible en este momento.";return}
  if(courierRiderNavigationMap){courierRiderNavigationMap.remove();courierRiderNavigationMap=null}
  const map=L.map(mapHost,{scrollWheelZoom:false}).setView([Number(businesses[0].latitud),Number(businesses[0].longitud)],13);
  courierRiderNavigationMap=map;
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
  const markers=businesses.map(item=>{
   const marker=L.marker([Number(item.latitud),Number(item.longitud)]).addTo(map);
   marker.bindPopup("<b>"+escapeHtml(item.nombre||"Negocio")+"</b><br>"+escapeHtml([item.direccion_texto,item.municipio,item.departamento].filter(Boolean).join(", "))+(item.categoria?"<br>"+escapeHtml(item.categoria):""));
   return marker;
  });
  if(markers.length>1)map.fitBounds(L.featureGroup(markers).getBounds().pad(.18));
  if(status)status.textContent=businesses.length+" negocio"+(businesses.length===1?"":"s")+" con ubicación registrada.";
 }
 function bindRiderAccountBack(){
  const old=$("#riderAccountBack");
  if(!old)return;
  const button=old.cloneNode(true);
  button.textContent="← Volver a Trabajo";
  old.replaceWith(button);
  button.addEventListener("click",()=>openTab("trabajo"));
 }
 function countStatuses(host){
  const counts={assigned:0,accepted:0,picked_up:0,delivered:0,incident:0,rejected:0,cancelled:0};
  host.querySelectorAll(".courier-delivery-card").forEach(card=>{
   const badge=card.querySelector(".courier-status-badge");
   const status=[...(badge?.classList||[])].find(name=>name.startsWith("is-"))?.slice(3);
   if(status&&Object.prototype.hasOwnProperty.call(counts,status))counts[status]++;
  });
  return counts;
 }
 function statusOf(card){
  const badge=card.querySelector(".courier-status-badge");
  return [...(badge?.classList||[])].find(name=>name.startsWith("is-"))?.slice(3)||"other";
 }
 function applyWorkView(host){
  const cards=[...host.querySelectorAll(".courier-delivery-card")];
  const counts=countStatuses(host);
  const active=counts.accepted+counts.picked_up;
  const assigned=counts.assigned;
  host.querySelectorAll(".courier-work-overview,.courier-filter-toolbar,.rider-active-deliveries-heading").forEach(node=>node.remove());
  const overview=document.createElement("section");
  overview.className="courier-work-overview";
  overview.innerHTML='<header><div><span class="courier-eyebrow">CENTRO DE OPERACIONES</span><h2>Entregas que requieren atención</h2><p>Prioriza recogidas, entregas en curso y cualquier incidencia abierta.</p></div><button type="button" class="btn btn-outline" id="riderOpenAllOrders">Ver todos los pedidos →</button></header><div class="courier-work-metrics"><article><strong>'+assigned+'</strong><span>Por recoger</span></article><article><strong>'+active+'</strong><span>En curso</span></article><article><strong>'+counts.incident+'</strong><span>Incidencias</span></article></div>';
  host.prepend(overview);
  overview.querySelector("#riderOpenAllOrders")?.addEventListener("click",()=>openTab("pedidos"));
  cards.forEach(card=>{
   const status=statusOf(card);
   card.hidden=!["assigned","accepted","picked_up","incident"].includes(status);
  });
  const visible=cards.filter(card=>!card.hidden);
  if(visible.length){
   const heading=document.createElement("div");
   heading.className="rider-active-deliveries-heading";
   heading.innerHTML='<div><b>Asignaciones activas</b><span>'+visible.length+' '+(visible.length===1?"entrega":"entregas")+'</span></div><small>Las entregas completadas están en Mis pedidos.</small>';
   const first=visible[0];
   first.before(heading);
  }
  const empty=host.querySelector(".courier-empty-state");
  if(empty){
   const title=empty.querySelector("h2");
   if(title)title.textContent="No tienes entregas pendientes";
   const paragraph=empty.querySelector("p");
   if(paragraph)paragraph.textContent="Tu espacio de trabajo está al día. Las nuevas asignaciones aparecerán aquí.";
  }
 }
 function applyOrdersView(host){
  host.querySelectorAll(".courier-work-overview,.courier-filter-toolbar").forEach(node=>node.remove());
  const cards=[...host.querySelectorAll(".courier-delivery-card")];
  cards.forEach(card=>{card.hidden=false});
  const toolbar=document.createElement("div");
  toolbar.className="courier-filter-toolbar";
  toolbar.innerHTML='<span>Filtrar pedidos</span><div role="group" aria-label="Filtrar mis pedidos">'+[
   ["todos","Todos"],["recogida","Por recoger"],["curso","En curso"],["completados","Completados"],["incidencias","Incidencias"]
  ].map(([key,label],index)=>'<button type="button" class="'+(index===0?"active":"")+'" data-rider-filter="'+key+'">'+label+'</button>').join("")+'</div>';
  host.prepend(toolbar);
  const matches=(status,filter)=>{
   if(filter==="todos")return true;
   if(filter==="recogida")return status==="assigned";
   if(filter==="curso")return ["accepted","picked_up"].includes(status);
   if(filter==="completados")return status==="delivered";
   if(filter==="incidencias")return ["incident","rejected","cancelled"].includes(status);
   return true;
  };
  toolbar.querySelectorAll("[data-rider-filter]").forEach(button=>button.addEventListener("click",()=>{
   const filter=button.dataset.riderFilter;
   toolbar.querySelectorAll("button").forEach(item=>item.classList.toggle("active",item===button));
   cards.forEach(card=>card.hidden=!matches(statusOf(card),filter));
  }));
 }
 async function renderDailyWorkSummary(host){
  if(!host||!isRider()||activeWorkspaceTab!=="trabajo")return;
  host.querySelector("#riderDailySummary")?.remove();
  const panel=document.createElement("section");
  panel.className="rider-daily-summary";
  panel.id="riderDailySummary";
  panel.innerHTML='<header><div><span class="courier-eyebrow">RESUMEN DE HOY</span><h2>Tu jornada de hoy</h2><p>Actividad de trabajo y entregas completadas durante el día.</p></div></header><div class="rider-daily-summary-grid"><article><small>Tiempo activo</small><strong>—</strong></article><article><small>Tiempo en pausa</small><strong>—</strong></article><article><small>Entregas completadas</small><strong>—</strong></article></div>';
  host.prepend(panel);
  const start=new Date();start.setHours(0,0,0,0);
  const end=new Date(start);end.setDate(end.getDate()+1);
  const startIso=start.toISOString(),endIso=end.toISOString();
  const [sessionsResult,deliveriesResult]=await Promise.all([
   db.from("courier_work_sessions").select("status,state_changed_at,total_active_seconds,total_pause_seconds").gte("started_at",startIso).lt("started_at",endIso),
   db.from("courier_delivery_orders").select("assignment_status,assignment_updated_at").eq("assignment_status","delivered").gte("assignment_updated_at",startIso).lt("assignment_updated_at",endIso)
  ]);
  if(!panel.isConnected||!isRider()||activeWorkspaceTab!=="trabajo")return;
  if(sessionsResult.error||deliveriesResult.error){
   panel.querySelector(".rider-daily-summary-grid").innerHTML='<p class="rider-daily-summary-error">No se pudo completar el resumen de hoy. Puedes actualizarlo más tarde.</p>';
   return;
  }
  const now=Date.now();
  const active=(sessionsResult.data||[]).reduce((sum,row)=>sum+(Number(row.total_active_seconds)||0)+(row.status==="active"?Math.max(0,Math.floor((now-new Date(row.state_changed_at).getTime())/1000)):0),0);
  const paused=(sessionsResult.data||[]).reduce((sum,row)=>sum+(Number(row.total_pause_seconds)||0)+(row.status==="paused"?Math.max(0,Math.floor((now-new Date(row.state_changed_at).getTime())/1000)):0),0);
  const duration=value=>{const total=Math.max(0,Math.floor(value)),hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60);return hours?hours+" h "+minutes+" min":minutes+" min"};
  panel.querySelector(".rider-daily-summary-grid").innerHTML='<article><small>Tiempo activo</small><strong>'+duration(active)+'</strong></article><article><small>Tiempo en pausa</small><strong>'+duration(paused)+'</strong></article><article><small>Entregas completadas</small><strong>'+((deliveriesResult.data||[]).length)+'</strong></article>';
 }
 async function renderWorkHistory(host){
  if(!host||!isRider()||activeWorkspaceTab!=="trabajo")return;
  host.querySelector("#riderWorkHistory")?.remove();
  const panel=document.createElement("section");
  panel.className="rider-work-history";
  panel.id="riderWorkHistory";
  panel.innerHTML='<header><div><span class="courier-eyebrow">REGISTRO DE ACTIVIDAD</span><h2>Historial de jornadas</h2><p>Consulta tus sesiones recientes y los motivos de pausa o cierre.</p></div><button type="button" class="btn btn-outline" id="riderRefreshWorkHistory">↻ Actualizar</button></header><div class="rider-work-history-content"><p class="courier-performance-loading">Cargando historial…</p></div>';
  host.append(panel);
  panel.querySelector("#riderRefreshWorkHistory")?.addEventListener("click",()=>renderWorkHistory(host));
  const content=panel.querySelector(".rider-work-history-content");
  const {data:sessions,error}=await db.from("courier_work_sessions").select("id,started_at,ended_at,status,total_active_seconds,total_pause_seconds,last_reason").order("started_at",{ascending:false}).limit(8);
  if(!panel.isConnected||!isRider()||activeWorkspaceTab!=="trabajo")return;
  if(error){content.innerHTML='<p class="courier-performance-loading">No se pudo cargar el historial: '+escapeHtml(error.message||"Error de conexión")+'</p>';return}
  const rows=sessions||[];
  if(!rows.length){content.innerHTML='<div class="rider-work-history-empty"><span>◷</span><b>Aún no hay jornadas registradas</b><p>Cuando inicies tu primera jornada, aparecerá aquí.</p></div>';return}
  const ids=rows.map(row=>row.id);
  const {data:events,error:eventError}=await db.from("courier_work_events").select("session_id,event_type,reason,created_at").in("session_id",ids).order("created_at",{ascending:false});
  if(!panel.isConnected||!isRider()||activeWorkspaceTab!=="trabajo")return;
  const grouped=new Map();
  (events||[]).forEach(event=>{const key=String(event.session_id);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(event)});
  const date=value=>value?new Date(value).toLocaleString("es-SV",{dateStyle:"medium",timeStyle:"short"}):"En curso";
  const duration=value=>{const seconds=Math.max(0,Number(value)||0),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);return hours?hours+" h "+minutes+" min":minutes+" min"};
  const eventLabels={started:"Jornada iniciada",paused:"Pausa iniciada",resumed:"Jornada reanudada",ended:"Jornada finalizada",auto_paused:"Pausa automática"};
  content.innerHTML=rows.map(row=>{
   const status=row.status==="active"?"Activa":row.status==="paused"?"En pausa":"Finalizada";
   const stateClass=row.status==="active"?"active":row.status==="paused"?"paused":"ended";
   const history=(grouped.get(String(row.id))||[]).map(event=>'<li><span class="rider-work-history-dot"></span><div><b>'+escapeHtml(eventLabels[event.event_type]||event.event_type)+'</b><small>'+escapeHtml(date(event.created_at))+'</small>'+(event.reason?'<p>'+escapeHtml(event.reason)+'</p>':"")+'</div></li>').join("");
   return '<article class="rider-work-history-session"><div class="rider-work-history-session-head"><div><b>'+escapeHtml(date(row.started_at))+'</b><small>'+(row.ended_at?"Finalizó: "+escapeHtml(date(row.ended_at)):"Jornada sin cerrar")+'</small></div><span class="rider-work-history-status is-'+stateClass+'">'+status+'</span></div><div class="rider-work-history-stats"><div><small>Tiempo activo</small><strong>'+duration(row.total_active_seconds)+'</strong></div><div><small>Tiempo en pausa</small><strong>'+duration(row.total_pause_seconds)+'</strong></div></div>'+(row.last_reason?'<p class="rider-work-history-last-reason"><b>Último motivo:</b> '+escapeHtml(row.last_reason)+'</p>':"")+(history?'<details><summary>Ver movimientos ('+(grouped.get(String(row.id))||[]).length+')</summary><ol>'+history+'</ol></details>':'<small class="rider-work-history-no-events">'+(eventError?"No se pudieron cargar los movimientos.":"Sin movimientos adicionales.")+'</small>')+'</article>';
  }).join("");
 }
 async function renderPerformance(host){
  host.innerHTML='<div class="courier-performance-loading">Consultando tu actividad de reparto…</div>';
  const {data,error}=await db.from("courier_delivery_orders").select("assignment_status,assigned_at,order_id").order("assigned_at",{ascending:false});
  if(error){
   host.innerHTML='<div class="courier-empty-state"><span>!</span><h2>No pudimos cargar tu rendimiento</h2><p>'+escapeHtml(error.message||"Error de conexión")+'</p><button type="button" class="btn btn-outline" id="riderRetryPerformance">Reintentar</button></div>';
   host.querySelector("#riderRetryPerformance")?.addEventListener("click",()=>renderPerformance(host));
   return;
  }
  const rows=data||[],since=Date.now()-30*86400000;
  const recent=rows.filter(row=>row.assigned_at&&new Date(row.assigned_at).getTime()>=since);
  const count=status=>recent.filter(row=>row.assignment_status===status).length;
  const delivered=count("delivered"),assigned=count("assigned"),accepted=count("accepted"),picked=count("picked_up"),incidents=count("incident"),rejected=count("rejected"),cancelled=count("cancelled");
  const active=accepted+picked,closed=delivered+incidents+rejected+cancelled;
  const success=closed?Math.round(delivered/closed*100):0;
  host.innerHTML='<section class="courier-performance"><header><div><span class="courier-eyebrow">TUS RESULTADOS</span><h2>Rendimiento</h2><p>Asignaciones registradas en los últimos 30 días.</p></div><span class="courier-performance-period">30 días</span></header><div class="courier-performance-grid"><article><span>Entregas completadas</span><strong>'+delivered+'</strong><small>Pedidos entregados</small></article><article><span>Entregas en curso</span><strong>'+active+'</strong><small>'+accepted+' aceptadas · '+picked+' recogidas</small></article><article><span>Por recoger</span><strong>'+assigned+'</strong><small>Asignaciones pendientes</small></article><article><span>Incidencias</span><strong>'+incidents+'</strong><small>'+rejected+' rechazadas · '+cancelled+' canceladas</small></article></div><section class="courier-performance-success"><div><span>Finalización exitosa</span><strong>'+success+'%</strong></div><div class="courier-performance-track"><i style="width:'+success+'%"></i></div><small>'+(closed?delivered+' entregas completadas de '+closed+' asignaciones finalizadas.':'Aún no hay asignaciones finalizadas para calcular este indicador.')+'</small></section><p class="courier-performance-note">El periodo se calcula por fecha de asignación y usa los estados actuales registrados. No mide duración de entrega ni representa ingresos o remuneración.</p><div class="courier-performance-actions"><button type="button" class="btn btn-outline" id="riderRefreshPerformance">↻ Actualizar datos</button><button type="button" class="btn btn-outline" id="riderPerformanceOrders">Consultar mis pedidos</button></div></section>';
  host.querySelector("#riderPerformanceOrders")?.addEventListener("click",()=>openTab("pedidos"));
  host.querySelector("#riderRefreshPerformance")?.addEventListener("click",()=>renderPerformance(host));
 }
 function decorateCurrentTab(){
  if(!isRider())return;
  const section=$(".courier-workspace"),host=$("#courierAssignments");
  if(!section||!host)return;
  const heading=section.querySelector(".courier-page-heading h1"),description=section.querySelector(".courier-page-heading p");
  if(activeWorkspaceTab==="trabajo"){
   if(heading)heading.textContent="Trabajo";
   if(description)description.textContent="Tu jornada de reparto y las entregas que requieren atención.";
   applyWorkView(host);
  }else if(activeWorkspaceTab==="pedidos"){
   if(heading)heading.textContent="Mis pedidos";
   if(description)description.textContent="Consulta tus asignaciones y filtra por estado.";
   applyOrdersView(host);
  }
 }
 function observeAssignments(){
  const host=$("#courierAssignments");
  if(!host)return;
  if(assignmentObserver&&observerHost===host)return;
  assignmentObserver?.disconnect();
  observerHost=host;
  assignmentObserver=new MutationObserver(()=>{
   if(observerFrame)return;
   observerFrame=requestAnimationFrame(()=>{
    observerFrame=0;
    if(!isRider()||!observerHost?.isConnected)return;
    assignmentObserver.disconnect();
    decorateCurrentTab();
    assignmentObserver.observe(observerHost,{childList:true,subtree:true});
   });
  });
  assignmentObserver.observe(host,{childList:true,subtree:true});
 }
 root.renderWorkspaceNav=function(){
  if(!isRider())restoreHeader();
  originalRenderWorkspaceNav();
  if(isRider())renderRiderNav();
 };
 root.courierPanel=async function(){
  if(!user){authModal?.();return}
  if(activeWorkspaceTab==="cuenta"){showPage("account");bindRiderAccountBack();return}
  if(activeWorkspaceTab==="negocios"){await renderBusinessMap();renderRiderNav();return}
  await originalCourierPanel();
  if(!isRider())return;
  const section=$(".courier-workspace");
  if(!section)return;
  const heading=section.querySelector(".courier-page-heading h1");
  if(heading)heading.textContent=activeWorkspaceTab==="rendimiento"?"Rendimiento":activeWorkspaceTab==="pedidos"?"Mis pedidos":"Trabajo";
  if(activeWorkspaceTab==="rendimiento"){
   if(typeof courierDeliveryRealtimeChannel!=="undefined"&&courierDeliveryRealtimeChannel){db.removeChannel(courierDeliveryRealtimeChannel);courierDeliveryRealtimeChannel=null}
   const description=section.querySelector(".courier-page-heading p");
   if(description)description.textContent="Consulta los resultados de tus entregas.";
   const host=$("#courierAssignments");
   if(host)await renderPerformance(host);
  }else{
   decorateCurrentTab();
   if(activeWorkspaceTab==="trabajo"){await renderDailyWorkSummary($("#courierAssignments"));await renderWorkHistory($("#courierAssignments"));}
   observeAssignments();
  }
  renderRiderNav();
 };
 root.CercaSvRiderWorkspace=Object.freeze({openTab,renderPerformance});
 if(isRider())renderRiderNav();
})(window);
