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
  ["negocios","Negocios","⌖"]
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
  if(nav){
   nav.classList.add("rider-nav-actions");
   const notification=$("#notificationBtn");
   if(notification){notification.hidden=false;notification.style.display="";notification.setAttribute("aria-hidden","false");}
   let profile=$("#riderProfileButton");
   if(!profile){profile=document.createElement("button");profile.type="button";profile.id="riderProfileButton";profile.className="rider-profile-button";profile.innerHTML='<span aria-hidden="true">♙</span><span>Mi perfil</span>';nav.append(profile);}
   profile.onclick=()=>{activeWorkspaceTab="cuenta";persistWorkspaceState?.();showPage("account");bindRiderAccountBack();};
  }
 }
 function restoreHeader(){
  ["#loginBtn","#locationBtn","#cartBtn","#sellerBtn"].forEach(selector=>{
   const element=$(selector);
   if(element){element.hidden=false;element.removeAttribute("aria-hidden");element.style.display=""}
  });
  $(".search")?.removeAttribute("hidden");
  $(".topline")?.removeAttribute("hidden");
  $(".nav-actions")?.classList.remove("rider-nav-actions");
  $("#riderProfileButton")?.remove();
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
  if(!isRider()||activeWorkspaceTab!=="negocios")return;
  showPage("courier");
  const section=$(".courier-workspace");
  if(!section)return;
  const heading=section.querySelector(".courier-page-heading h1"),description=section.querySelector(".courier-page-heading p");
  if(heading)heading.textContent="Negocios";
  if(description)description.textContent="Explora los comercios afiliados y consulta sus puntos de recogida.";
  const host=$("#courierAssignments");
  if(!host)return;
  host.innerHTML='<section class="rider-business-directory"><header class="rider-business-directory-head"><div><span class="courier-eyebrow">RED CERCASV</span><h2>Negocios afiliados</h2><p>Ubicaciones de comercios aprobados que puedes atender.</p></div><button type="button" class="btn btn-outline" id="riderRefreshBusinesses">↻ Actualizar</button></header><div class="rider-business-map-wrap"><div id="riderBusinessMap" class="rider-navigation-map" role="application" aria-label="Mapa de negocios afiliados"></div><p class="rider-navigation-status" id="riderBusinessMapStatus" aria-live="polite">Consultando negocios aprobados…</p></div><div class="rider-business-list" id="riderBusinessList"><div class="rider-business-loading"><span class="store-loader"></span><p>Cargando directorio…</p></div></div></section>';
  const refresh=host.querySelector("#riderRefreshBusinesses");
  refresh?.addEventListener("click",()=>renderBusinessMap());
  const status=host.querySelector("#riderBusinessMapStatus");
  const list=host.querySelector("#riderBusinessList");
  const mapHost=host.querySelector("#riderBusinessMap");
  try{
   const query=db.from("negocios").select("id,nombre,categoria,direccion_texto,municipio,departamento,latitud,longitud").eq("estado","aprobado").order("nombre",{ascending:true});
   const timeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error("La consulta tardó demasiado. Comprueba tu conexión e inténtalo de nuevo.")),15000));
   const result=await Promise.race([query,timeout]);
   if(!host.isConnected||!isRider()||activeWorkspaceTab!=="negocios")return;
   if(result.error)throw result.error;
   const businesses=(result.data||[]).map(item=>({...item,lat:Number(item.latitud),lng:Number(item.longitud)}));
   if(!businesses.length){
    if(status)status.textContent="Aún no hay negocios aprobados disponibles.";
    if(mapHost)mapHost.innerHTML='<div class="rider-business-map-empty">No hay ubicaciones para mostrar todavía.</div>';
    if(list)list.innerHTML='<div class="rider-business-empty"><span>⌖</span><b>Aún no hay comercios afiliados</b><p>Cuando se aprueben negocios en CercaSV, aparecerán aquí.</p></div>';
    return;
   }
   const located=businesses.filter(item=>Number.isFinite(item.lat)&&Number.isFinite(item.lng));
   if(list)list.innerHTML=businesses.map(item=>{
    const address=[item.direccion_texto,item.municipio,item.departamento].filter(Boolean).join(", ");
    const hasCoords=Number.isFinite(item.lat)&&Number.isFinite(item.lng);
    return '<article class="rider-business-card"><div class="rider-business-card-icon">⌂</div><div class="rider-business-card-copy"><b>'+escapeHtml(item.nombre||"Negocio CercaSV")+'</b><span>'+escapeHtml(item.categoria||"Negocio local")+'</span><small>'+escapeHtml(address||"Dirección no registrada")+'</small></div>'+(hasCoords?'<button type="button" class="btn btn-outline" data-business-locate="'+escapeHtml(item.id)+'">Ver mapa</button>':'<span class="rider-business-no-location">Sin ubicación</span>')+'</article>';
   }).join("");
   if(status)status.textContent=located.length+" de "+businesses.length+" negocio"+(businesses.length===1?"":"s")+" con ubicación registrada.";
   if(!located.length){
    if(mapHost)mapHost.innerHTML='<div class="rider-business-map-empty">Los negocios están aprobados, pero todavía no registran coordenadas.</div>';
    return;
   }
   if(!window.L||!mapHost){
    if(status)status.textContent+=" El mapa no está disponible; consulta las direcciones en la lista.";
    if(mapHost)mapHost.innerHTML='<div class="rider-business-map-empty">No se pudo iniciar el mapa. La lista de negocios sigue disponible.</div>';
    return;
   }
   if(courierRiderNavigationMap){courierRiderNavigationMap.remove();courierRiderNavigationMap=null}
   const map=L.map(mapHost,{scrollWheelZoom:false}).setView([located[0].lat,located[0].lng],13);
   courierRiderNavigationMap=map;
   L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
   const markers=new Map();
   located.forEach(item=>{
    const marker=L.marker([item.lat,item.lng]).addTo(map);
    marker.bindPopup("<b>"+escapeHtml(item.nombre||"Negocio")+"</b><br>"+escapeHtml([item.direccion_texto,item.municipio,item.departamento].filter(Boolean).join(", "))+(item.categoria?"<br>"+escapeHtml(item.categoria):""));
    markers.set(String(item.id),marker);
   });
   if(located.length>1)map.fitBounds(L.featureGroup([...markers.values()]).getBounds().pad(.18));
   host.querySelectorAll("[data-business-locate]").forEach(button=>button.addEventListener("click",()=>{
    const marker=markers.get(String(button.dataset.businessLocate));
    if(!marker)return;
    map.setView(marker.getLatLng(),16);
    marker.openPopup();
   }));
   requestAnimationFrame(()=>map.invalidateSize());
  }catch(error){
   if(!host.isConnected||!isRider()||activeWorkspaceTab!=="negocios")return;
   console.error("Rider business directory:",error);
   if(status)status.textContent="No se pudieron cargar los negocios: "+(error?.message||"Error de conexión");
   if(mapHost)mapHost.innerHTML='<div class="rider-business-map-empty">No se pudo cargar el mapa.</div>';
   if(list)list.innerHTML='<div class="rider-business-empty"><b>No pudimos cargar los negocios</b><p>'+escapeHtml(error?.message||"Comprueba tu conexión e inténtalo de nuevo.")+'</p><button type="button" class="btn btn-primary" id="riderRetryBusinesses">Reintentar</button></div>';
   host.querySelector("#riderRetryBusinesses")?.addEventListener("click",()=>renderBusinessMap());
  }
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
  host.querySelectorAll(".courier-work-overview,.courier-filter-toolbar,.rider-orders-overview").forEach(node=>node.remove());
  const cards=[...host.querySelectorAll(".courier-delivery-card")];
  const counts={todos:cards.length,recogida:0,curso:0,completados:0,incidencias:0,pendientes:0,rechazadas:0,resueltas:0};
  cards.forEach(card=>{
   const status=statusOf(card);
   if(status==="assigned")counts.recogida++;
   else if(["accepted","picked_up"].includes(status))counts.curso++;
   else if(status==="delivered")counts.completados++;
   else if(status==="incident"){counts.incidencias++;counts.pendientes++;}else if(status==="rejected"){counts.incidencias++;counts.rechazadas++;}else if(status==="cancelled"&&String(card.textContent||"").includes("Resolución:")){counts.incidencias++;counts.resueltas++;}
  });
  const overview=document.createElement("section");
  overview.className="rider-orders-overview";
  overview.innerHTML='<div class="rider-orders-overview-copy"><span class="courier-eyebrow">GESTIÓN DE REPARTOS</span><h2>Tu historial de pedidos</h2><p>Consulta cada asignación, su estado y los datos de entrega.</p></div><div class="rider-orders-stats"><article><strong>'+counts.todos+'</strong><span>Total</span></article><article><strong>'+counts.recogida+'</strong><span>Por recoger</span></article><article><strong>'+counts.curso+'</strong><span>En curso</span></article><article><strong>'+counts.completados+'</strong><span>Entregados</span></article></div>';
  host.prepend(overview);
  const toolbar=document.createElement("section");
  toolbar.className="courier-filter-toolbar rider-orders-toolbar";
  toolbar.innerHTML='<label class="rider-orders-search"><span aria-hidden="true">⌕</span><input type="search" id="riderOrdersSearch" placeholder="Buscar por pedido, cliente o dirección" autocomplete="off" aria-label="Buscar pedidos"></label><div class="rider-orders-filter-head"><b>Filtrar por estado</b><small>'+counts.todos+' asignaciones</small></div><div class="rider-orders-filter-options" role="group" aria-label="Filtrar mis pedidos">'+[
   ["todos","Todos",counts.todos],["recogida","Por recoger",counts.recogida],["curso","En curso",counts.curso],["completados","Entregados",counts.completados],["incidencias","Incidencias",counts.incidencias],["pendientes","Pendientes",counts.pendientes],["rechazadas","Rechazadas",counts.rechazadas],["resueltas","Resueltas",counts.resueltas]
  ].map(([key,label,count],index)=>'<button type="button" class="'+(index===0?"active":"")+'" data-rider-filter="'+key+'">'+label+' <span>'+count+'</span></button>').join("")+'</div>';
  overview.after(toolbar);
  const empty=document.createElement("div");
  empty.className="rider-orders-filter-empty";
  empty.hidden=true;
  empty.innerHTML='<b>No encontramos pedidos</b><p>Prueba con otro término o cambia el filtro.</p>';
  toolbar.after(empty);
  cards.forEach(card=>{
   card.classList.add("rider-order-detail-trigger");
   card.setAttribute("role","button");
   card.setAttribute("tabindex","0");
   card.setAttribute("aria-label","Abrir detalle del pedido "+(card.querySelector(".courier-delivery-card-head b")?.textContent||""));
   const openDetail=()=>{
    if(host.querySelector(".rider-order-detail-backdrop"))return;
    const backdrop=document.createElement("div");
    backdrop.className="rider-order-detail-backdrop";
    const panel=document.createElement("section");
    panel.className="rider-order-detail-panel";
    panel.setAttribute("role","dialog");
    panel.setAttribute("aria-modal","true");
    panel.setAttribute("aria-label","Detalle del pedido");
    const header=document.createElement("header");
    header.className="rider-order-detail-header";
    const title=document.createElement("div");
    title.innerHTML='<span class="courier-eyebrow">DETALLE DE ASIGNACIÓN</span><h2>Información del pedido</h2>';
    const close=document.createElement("button");
    close.type="button";close.className="rider-order-detail-close";close.setAttribute("aria-label","Cerrar detalle");close.textContent="×";
    header.append(title,close);
    const body=document.createElement("div");
    body.className="rider-order-detail-body";
    const clone=card.cloneNode(true);
    clone.removeAttribute("role");clone.removeAttribute("tabindex");clone.removeAttribute("aria-label");
    clone.classList.remove("rider-order-detail-trigger");
    clone.querySelectorAll("button").forEach(button=>button.remove());
    body.append(clone);
    const history=document.createElement("section");
    history.className="rider-order-timeline";
    history.innerHTML='<header><span class="courier-eyebrow">SEGUIMIENTO</span><h3>Historial de la entrega</h3></header><p class="rider-order-timeline-loading">Cargando movimientos…</p>';
    body.append(history);
    panel.append(header,body);backdrop.append(panel);host.append(backdrop);
    const onKey=event=>{if(event.key==="Escape")closeDetail()};
    const closeDetail=()=>{backdrop.remove();document.removeEventListener("keydown",onKey)};
    close.addEventListener("click",closeDetail);
    backdrop.addEventListener("click",event=>{if(event.target===backdrop)closeDetail()});
    document.addEventListener("keydown",onKey);
    close.focus();
    const assignmentId=card.dataset.assignmentId;
    if(assignmentId){
     db.from("delivery_assignment_events").select("previous_status,new_status,notes,created_at,confirmation_verified").eq("assignment_id",assignmentId).order("created_at",{ascending:true}).then(({data,error})=>{
      if(!history.isConnected)return;
      if(error){history.innerHTML='<header><span class="courier-eyebrow">SEGUIMIENTO</span><h3>Historial de la entrega</h3></header><p class="rider-order-timeline-empty">No se pudo cargar la cronología. Comprueba tu conexión e inténtalo de nuevo.</p>';return}
      const events=data||[];
      const labels={assigned:"Reparto asignado",accepted:"Reparto aceptado",picked_up:"Pedido recogido",delivered:"Entrega confirmada",incident:"Incidencia reportada",rejected:"Reparto rechazado",cancelled:"Asignación cancelada"};
      const date=value=>new Date(value).toLocaleString("es-SV",{dateStyle:"medium",timeStyle:"short"});
      const list=events.map((item,index)=>'<li class="'+(index===events.length-1?"is-latest":"")+'"><span class="rider-order-timeline-marker"></span><div><b>'+escapeHtml(labels[item.new_status]||item.new_status)+'</b><time>'+escapeHtml(date(item.created_at))+'</time>'+(item.previous_status?'<small>Estado anterior: '+escapeHtml(labels[item.previous_status]||item.previous_status)+'</small>':"")+(item.new_status==="delivered"?(item.confirmation_verified?'<span class="rider-order-proof">✓ Código de entrega validado</span>':'<span class="rider-order-proof is-pending">Entrega registrada; confirmación no disponible</span>'):"")+(item.notes?'<p>'+escapeHtml(item.notes)+'</p>':"")+'</div></li>').join("");
      history.innerHTML='<header><span class="courier-eyebrow">SEGUIMIENTO</span><h3>Historial de la entrega</h3></header>'+(events.length?'<ol>'+list+'</ol>':'<p class="rider-order-timeline-empty">Este pedido es anterior al registro de movimientos. Su historial detallado estará disponible para las nuevas actualizaciones.</p>');
     });
    }else{
     history.innerHTML='<header><span class="courier-eyebrow">SEGUIMIENTO</span><h3>Historial de la entrega</h3></header><p class="rider-order-timeline-empty">No encontramos el identificador de esta asignación para consultar sus movimientos.</p>';
    }
   };
   card.addEventListener("click",event=>{if(event.target.closest("button,a,input,select,textarea"))return;openDetail()});
   card.addEventListener("keydown",event=>{if((event.key==="Enter"||event.key===" ")&&event.target===card){event.preventDefault();openDetail()}});
  });
  let currentFilter="todos",query="";
  const matches=(card,filter)=>{\n   const status=statusOf(card);
   if(filter==="todos")return true;
   if(filter==="recogida")return status==="assigned";
   if(filter==="curso")return ["accepted","picked_up"].includes(status);
   if(filter==="completados")return status==="delivered";
   if(filter==="incidencias")return status==="incident"||status==="rejected"||(status==="cancelled"&&String(card.textContent||"").includes("Resolución:"));
   if(filter==="pendientes")return status==="incident";
   if(filter==="rechazadas")return status==="rejected";
   if(filter==="resueltas")return status==="cancelled"&&String(card.textContent||"").includes("Resolución:");
   return true;
  };
  const apply=()=>{
   let visible=0;
   cards.forEach(card=>{
    const status=statusOf(card);
    const text=(card.textContent||"").toLocaleLowerCase("es");
    const show=matches(card,currentFilter)&&(!query||text.includes(query));
    card.hidden=!show;
    if(show)visible++;
   });
   empty.hidden=visible!==0;
   empty.querySelector("b").textContent=query?"No encontramos coincidencias":"No hay pedidos en esta categoría";
   empty.querySelector("p").textContent=query?"Prueba con otro nombre, número de pedido o dirección.":"Cuando existan pedidos en esta categoría, aparecerán aquí.";
   const summary=toolbar.querySelector(".rider-orders-filter-head small");
   if(summary)summary.textContent=visible+" de "+counts.todos+" pedidos";
  };
  toolbar.querySelectorAll("[data-rider-filter]").forEach(button=>button.addEventListener("click",()=>{
   currentFilter=button.dataset.riderFilter;
   toolbar.querySelectorAll("[data-rider-filter]").forEach(item=>{
    const active=item===button;item.classList.toggle("active",active);item.setAttribute("aria-pressed",String(active));
   });
   apply();
  }));
  const search=toolbar.querySelector("#riderOrdersSearch");
  search?.addEventListener("input",()=>{query=search.value.trim().toLocaleLowerCase("es");apply()});
  apply();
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
