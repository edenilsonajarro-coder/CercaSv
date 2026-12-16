function readStoredJSON(key,fallback){
 try{const raw=localStorage.getItem(key);if(raw===null)return fallback;const value=JSON.parse(raw);return value??fallback}
 catch(error){console.warn("Local storage read failed:",key,error);return fallback}
}
function readStoredArray(key){const value=readStoredJSON(key,[]);return Array.isArray(value)?value:[]}
function saveStoredJSON(key,value){
 try{localStorage.setItem(key,JSON.stringify(value));return true}
 catch(error){console.warn("Local storage write failed:",key,error);return false}
}
const SUPABASE_URL="https://kxbcndsjfbngawzvhdpj.supabase.co";
const SUPABASE_KEY="sb_publishable_zRdDOMuJDegj8oWHtYdnKQ_CfNvTJKw";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
let notificationChannel=null,notificationUserId=null,notificationUnread=0,accountFavoriteIds=new Set();
const WORKSPACE_STATE_KEY="cercasv_active_workspace_v1";
const savedWorkspaceState=readStoredJSON(WORKSPACE_STATE_KEY,{});
const WORKSPACE_TABS={comprador:["inicio","pedidos","cuenta"],vendedor:["inicio","productos","pedidos","inventario","rendimiento"],repartidor:["repartos","cuenta"],admin:["productos","negocios","pedidos","usuarios","cuenta"]};
let activeWorkspace=["comprador","vendedor","repartidor","admin"].includes(savedWorkspaceState.workspace)?savedWorkspaceState.workspace:"comprador";
let activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace]?.includes(savedWorkspaceState.tab)?savedWorkspaceState.tab:(activeWorkspace==="vendedor"?"inicio":activeWorkspace==="admin"?"negocios":activeWorkspace==="repartidor"?"repartos":"inicio");
let activeBusinessSection=["inicio","productos","pedidos","inventario","rendimiento"].includes(savedWorkspaceState.businessSection)?savedWorkspaceState.businessSection:"inicio";
let workspaceRestorePending=true;
const $=s=>document.querySelector(s); const toast=$("#toast"); let timer,products=[],storeCache=new Map(),cart=readStoredArray("cercasv_cart"),user=null,profile=null,profileLoaded=false,authRefreshVersion=0,activeCategory="Todo";
let catalogOffset=0,catalogPageSize=24,catalogHasMore=false,catalogLoading=false,catalogRequestId=0,catalogSearchTimer=null;
function notify(m){toast.textContent=m;toast.style.display="block";clearTimeout(timer);timer=setTimeout(()=>toast.style.display="none",3500)}

const orderTrackingWatches=new Map(),orderRouteCache=new Map();
let buyerOrderTrackingChannel=null,sellerOrderTrackingChannel=null;
let buyerOrdersRealtimeChannel=null,buyerOrdersRealtimeUserId=null,buyerOrdersRefreshTimer=null,buyerOrdersLoadVersion=0;
function ensureBuyerOrdersRealtime(){if(!user?.id)return;if(buyerOrdersRealtimeChannel&&buyerOrdersRealtimeUserId===user.id)return;if(buyerOrdersRealtimeChannel)db.removeChannel(buyerOrdersRealtimeChannel);buyerOrdersRealtimeUserId=user.id;buyerOrdersRealtimeChannel=db.channel('buyer-orders-'+user.id).on('postgres_changes',{event:'*',schema:'public',table:'pedidos',filter:'comprador_id=eq.'+user.id},()=>{if(activeWorkspace!=='comprador'||activeWorkspaceTab!=='pedidos')return;clearTimeout(buyerOrdersRefreshTimer);buyerOrdersRefreshTimer=setTimeout(()=>{if($('#buyerOrdersList')&&activeWorkspace==='comprador'&&activeWorkspaceTab==='pedidos')buyerOrdersPage({preserveView:true})},250)}).subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')console.warn('Buyer orders Realtime:',status)})}
function stopBuyerOrdersRealtime(){clearTimeout(buyerOrdersRefreshTimer);buyerOrdersRefreshTimer=null;if(buyerOrdersRealtimeChannel)db.removeChannel(buyerOrdersRealtimeChannel);buyerOrdersRealtimeChannel=null;buyerOrdersRealtimeUserId=null;}
function trackingDistanceMeters(a,b){const rad=n=>n*Math.PI/180,lat1=rad(a.latitude),lat2=rad(b.latitude),dLat=lat2-lat1,dLon=rad(b.longitude-a.longitude),h=Math.sin(dLat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)**2;return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h))}
function stopOrderLocationWatch(orderId){
 const key=String(orderId),watch=orderTrackingWatches.get(key);if(!watch)return;
 if(watch.watchId!=null)navigator.geolocation?.clearWatch(watch.watchId);
 if(watch.heartbeatId)clearInterval(watch.heartbeatId);
 orderTrackingWatches.delete(key);
}
function stopAllOrderLocationWatches(){for(const key of [...orderTrackingWatches.keys()])stopOrderLocationWatch(key)}
function startOrderLocationWatch(orderId,trackingType,initialPosition){
 const key=String(orderId);stopOrderLocationWatch(key);
 let latest=initialPosition,lastSent=Date.now();
 const send=async()=>{
  if(!latest)return;
  const {coords}=latest;
  const {error}=await db.rpc("cercasv_set_order_tracking",{p_order_id:key,p_tracking_type:trackingType,p_action:"update",p_latitude:coords.latitude,p_longitude:coords.longitude,p_accuracy_m:Number.isFinite(coords.accuracy)?coords.accuracy:null});
  if(error)console.warn("Order tracking update:",error.message);else lastSent=Date.now();
 };
 const watchId=navigator.geolocation.watchPosition(position=>{latest=position;if(Date.now()-lastSent>=25000)send()},error=>console.warn("GPS tracking:",error.message),{enableHighAccuracy:true,maximumAge:10000,timeout:20000});
 const heartbeatId=setInterval(send,30000);
 orderTrackingWatches.set(key,{watchId,heartbeatId,trackingType});
}
function beginOrderLocationTracking(orderId,trackingType,button,onStarted){
 if(!navigator.geolocation){notify("Este navegador no permite compartir ubicación.");return}
 if(button){button.disabled=true;button.textContent="Obteniendo ubicación…"}
 navigator.geolocation.getCurrentPosition(async position=>{
  const {coords}=position;
  const {error}=await db.rpc("cercasv_set_order_tracking",{p_order_id:String(orderId),p_tracking_type:trackingType,p_action:"update",p_latitude:coords.latitude,p_longitude:coords.longitude,p_accuracy_m:Number.isFinite(coords.accuracy)?coords.accuracy:null});
  if(error){notify(error.message||"No se pudo iniciar el seguimiento.");if(button){button.disabled=false;button.textContent=trackingType==="pickup"?"Voy en camino":"Compartir ubicación"}return}
  startOrderLocationWatch(orderId,trackingType,position);orderRouteCache.delete(String(orderId));
  notify(trackingType==="pickup"?"Compartes tu ubicación con la tienda mientras te acercas.":"Ubicación compartida con el comprador.");
  if(onStarted)onStarted();
 },error=>{
  const message=error.code===1?"No concediste permiso para compartir tu ubicación.":error.code===2?"No pudimos obtener tu ubicación. Comprueba el GPS.":"La ubicación tardó demasiado. Intenta nuevamente.";
  notify(message);if(button){button.disabled=false;button.textContent=trackingType==="pickup"?"Voy en camino":"Compartir ubicación"}
 },{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
}
async function endOrderLocationTracking(orderId,trackingType,button,onEnded){
 if(button){button.disabled=true;button.textContent="Deteniendo…"}
 const {error}=await db.rpc("cercasv_set_order_tracking",{p_order_id:String(orderId),p_tracking_type:trackingType,p_action:"stop"});
 if(error){notify(error.message||"No se pudo detener el seguimiento.");if(button){button.disabled=false;button.textContent="Dejar de compartir ubicación"}return}
 stopOrderLocationWatch(orderId);orderRouteCache.delete(String(orderId));notify("Dejaste de compartir tu ubicación.");
 if(onEnded)onEnded();
}
async function confirmPickupArrival(orderId,button){
 if(button){button.disabled=true;button.textContent="Confirmando llegada…"}
 const {error}=await db.rpc("cercasv_set_order_tracking",{p_order_id:String(orderId),p_tracking_type:"pickup",p_action:"arrived"});
 if(error){notify(error.message||"No se pudo confirmar la llegada.");if(button){button.disabled=false;button.textContent="Ya llegué a la tienda"}return}
 stopOrderLocationWatch(orderId);orderRouteCache.delete(String(orderId));notify("La tienda ya puede ver que llegaste.");buyerOrdersPage();
}
async function renderOrderRouteEstimate(element){
 const orderId=String(element?.dataset.routeEstimate||""),trackingType=element?.dataset.trackingType;
 if(!orderId||!trackingType)return;
 const cached=orderRouteCache.get(orderId);
 if(cached&&Date.now()-cached.time<60000){paintOrderRouteEstimate(element,cached.data,cached.error);return}
 element.querySelector(".tracking-eta")?.replaceChildren(document.createTextNode("Calculando ruta…"));
 try{
  const result=await db.functions.invoke("cercasv-route-estimate",{body:{order_id:orderId,tracking_type:trackingType}});
  const data=result.data||null,error=result.error||null;
  orderRouteCache.set(orderId,{time:Date.now(),data,error});
  paintOrderRouteEstimate(element,data,error);
 }catch(error){
  orderRouteCache.set(orderId,{time:Date.now(),data:null,error});
  paintOrderRouteEstimate(element,null,error);
 }
}
function paintOrderRouteEstimate(element,data,error){
 const target=element?.querySelector(".tracking-eta");if(!target)return;
 if(data?.duration_min!=null){
  target.textContent=data.duration_min+" min aprox. · "+(data.distance_m/1000).toFixed(1)+" km por carretera";
  const attribution=element.querySelector(".tracking-attribution");if(attribution)attribution.textContent=data.attribution||"";
 }else{
  const message=data?.error||error?.message||"No se pudo calcular la ruta.";
  target.textContent=message.includes("ORS_API_KEY")?"Estimación de ruta pendiente de configurar.":message;
 }
}
function bindOrderTrackingRealtime(onChange){
 return db.channel("buyer-order-tracking-"+Math.random().toString(36).slice(2))
  .on("postgres_changes",{event:"*",schema:"public",table:"order_tracking"},()=>onChange())
  .subscribe();
}
window.addEventListener("pagehide",stopAllOrderLocationWatches);

function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function money(v){return new Intl.NumberFormat("es-SV",{style:"currency",currency:"USD"}).format(Number(v)||0)}
function modal(title,html,options={}){const previous=$("#modal");if(previous)previous.remove();document.body.classList.add("modal-open");const fullScreen=options.fullScreen??(document.body.classList.contains("profile-mode")||/solicitar tienda|agregar producto|editar producto|confirmar compra|nueva dirección|editar dirección|mis pedidos|panel vendedor|administración/i.test(String(title)));document.body.insertAdjacentHTML("beforeend",'<div class="modal-backdrop '+(fullScreen?'modal-backdrop-full':'')+'" id="modal"><section class="modal '+(fullScreen?'modal-fullscreen':'')+'" role="dialog" aria-modal="true" aria-labelledby="modalTitle" tabindex="-1"><div class="modal-header"><h2 id="modalTitle">'+esc(title)+'</h2><button class="modal-close" aria-label="Cerrar" id="closeModal" type="button">×</button></div><div class="modal-content">'+html+'</div></section></div>');const root=$("#modal"),close=()=>{root?.remove();document.body.classList.remove("modal-open");document.removeEventListener("keydown",onKey)};const onKey=e=>{if(e.key==="Escape")close()};const closeButton=$("#closeModal");if(closeButton)closeButton.onclick=close;if(root)root.addEventListener("click",e=>{if(e.target===root)close()});document.addEventListener("keydown",onKey);requestAnimationFrame(()=>closeButton?.focus({preventScroll:true}))}
function hasRole(role){const target=String(role||'').trim().toLowerCase();return String(profile?.rol||'').trim().toLowerCase()===target||(Array.isArray(profile?.roles)&&profile.roles.some(value=>String(value||'').trim().toLowerCase()===target))}
function updateCartBadge(){
 const button=$("#cartBtn");if(!button)return;
 let badge=$("#cartBadge");
 const count=cart.reduce((n,x)=>n+Number(x.qty||0),0);
 if(count>0){if(!badge){badge=document.createElement("span");badge.id="cartBadge";badge.className="notification-badge cart-badge";button.appendChild(badge)}badge.textContent=count>99?"99+":String(count);button.setAttribute("aria-label","Carrito con "+count+" productos")}
 else{badge?.remove();button.setAttribute("aria-label","Carrito vacío")}
}
function saveCart(){saveStoredJSON("cercasv_cart",cart);updateCartBadge()}
function render(items){const host=$("#emptyState");if(!host)return;host.onclick=async e=>{const store=e.target.closest(".store-link");if(store){openStore(store.dataset.store);return}const add=e.target.closest(".add-cart"),fav=e.target.closest(".favorite-toggle"),detail=e.target.closest(".product-detail");if(add){addCart(add.dataset.id);return}if(fav){const id=String(fav.dataset.favorite);fav.disabled=true;const saved=await toggleFavorite(id);fav.disabled=false;if(saved===null)return;fav.textContent=saved?"♥":"♡";fav.classList.toggle("is-saved",saved);fav.setAttribute("aria-pressed",saved?"true":"false");fav.setAttribute("aria-label",saved?"Quitar de favoritos":"Guardar en favoritos");return}if(detail){const p=findCachedProduct(detail.dataset.id);if(p)productDetail(p)}};const count=$("#catalogCount");if(count)count.textContent=items.length+(catalogHasMore?"+":"")+" productos"+(catalogLoading?" cargados":"");const favorites=new Set([...readStoredArray("cercasv_favorites").map(String),...accountFavoriteIds]);if(!items.length){host.className="empty-products catalog-empty";host.innerHTML='<div class="big">🛍️</div><h3>No encontramos productos</h3><p>Prueba cambiar la búsqueda, quitar algún filtro o explorar otras categorías.</p><button class="btn btn-outline" id="clearCatalogFilters">Limpiar filtros</button>';$("#clearCatalogFilters")?.addEventListener("click",clearCatalogFilters);renderCatalogPagination(host);return}host.className="product-grid";host.innerHTML=items.map(p=>'<article class="product-card catalog-card"><button class="favorite-toggle '+(favorites.has(String(p.id))?"is-saved":"")+'" data-favorite="'+esc(p.id)+'" aria-label="Guardar en favoritos" aria-pressed="'+(favorites.has(String(p.id))?"true":"false")+'">'+(favorites.has(String(p.id))?"♥":"♡")+'</button><button class="product-detail" type="button" data-id="'+esc(p.id)+'" aria-label="Ver detalles de '+esc(p.nombre)+'"><div class="product-symbol">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async" fetchpriority="low" width="640" height="640" referrerpolicy="no-referrer">':'<span class="product-placeholder">🛍️</span>')+'</div><div class="catalog-card-info"><h3>'+esc(p.nombre)+'</h3><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong><span class="stock">'+(Number(p.stock)>0?"Disponible":"Agotado")+'</span></div></button><button type="button" class="product-store store-link" data-store="'+esc(p.negocio_id||p.negocios?.id||"")+'">'+esc(p.negocios?.nombre||"Negocio local")+'</button><button type="button" class="btn btn-primary add-cart" data-id="'+esc(p.id)+'" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>'+(Number(p.stock)>0?"Agregar al carrito":"Agotado")+'</button></article>').join("");renderCatalogPagination(host)}
function renderCatalogPagination(host){const old=$("#catalogPagination");old?.remove();if(!catalogHasMore&&!catalogLoading)return;const note=document.createElement("div");note.id="catalogPagination";note.className="catalog-pagination";note.innerHTML='<p>Has cargado '+products.length+' productos que coinciden con tus filtros. Hay más resultados disponibles.</p><button type="button" class="btn btn-outline" id="loadMoreCatalog" '+(catalogLoading?"disabled":"")+'>'+(catalogLoading?"Cargando…":"Cargar más productos")+'</button>';host.insertAdjacentElement("afterend",note);note.querySelector("button")?.addEventListener("click",()=>loadMoreCatalog())}
function findCachedProduct(id){const key=String(id),found=products.find(x=>String(x.id)===key);if(found)return found;for(const cached of storeCache.values()){const item=(cached.items||[]).find(x=>String(x.id)===key);if(item)return item}return null}
async function openStore(storeId){
 if(!storeId){notify("No se encontró la tienda.");return}
 const main=$("main.wrap");if(!main)return;
 let screen=$("#pageScreen");
 if(!screen){screen=document.createElement("section");screen.id="pageScreen";screen.className="page-screen";main.appendChild(screen)}
 [...main.children].filter(x=>x!==screen).forEach(x=>x.hidden=true);
 screen.hidden=false;document.body.classList.add("profile-mode");
 document.querySelectorAll(".search,.quick-links").forEach(x=>x.hidden=true);
 document.querySelectorAll(".bottom-tab").forEach(x=>x.classList.remove("active"));
 $("#modal")?.remove();document.body.classList.remove("modal-open");
 screen.innerHTML='<button type="button" class="storefront-back" id="storefrontBack">← Volver a tiendas</button><div class="store-loading"><span class="store-loader"></span><p>Estamos preparando esta tienda…</p></div>';
 $("#storefrontBack")?.addEventListener("click",()=>showPage("home"));
 let cached=storeCache.get(String(storeId));
 let shop,items,error,itemsError;
 if(cached&&Date.now()-cached.time<60000){shop=cached.shop;items=cached.items;error=null;itemsError=null}
 else{
  const [shopResult,itemsResult]=await Promise.all([
   db.from("negocios").select("id,nombre,descripcion,municipio,departamento,telefono,direccion_texto,horario_atencion,categoria,modalidad_atencion,metodos_entrega,logo_url,portada_url,estado").eq("id",storeId).maybeSingle(),
   db.from("productos").select("id,negocio_id,nombre,descripcion,precio,stock,unidad_medida,imagen_url,imagenes,categoria_id,creado_en,negocios(id,nombre,municipio,departamento),categorias(nombre)").eq("negocio_id",storeId).eq("activo",true).gt("stock",0).order("creado_en",{ascending:false})
  ]);
  shop=shopResult.data;items=itemsResult.data;error=shopResult.error;itemsError=itemsResult.error;
  if(!error&&shop)storeCache.set(String(storeId),{shop,items:items||[],time:Date.now()});
 }
 if(error||!shop){
  notify(error?.message||"No encontramos esta tienda.");
  screen.innerHTML='<button type="button" class="storefront-back" id="storefrontBack">← Volver a tiendas</button><div class="empty-products"><h3>No encontramos esta tienda</h3><p>Puede que ya no esté disponible.</p></div>';
  $("#storefrontBack")?.addEventListener("click",()=>showPage("home"));return;
 }
 if(itemsError){console.error("Store products:",itemsError);notify("No se pudieron cargar los productos de esta tienda.");}
 const list=items||[],cats=["Todos",...new Set(list.map(x=>x.categorias?.nombre).filter(Boolean))];
 const location=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
 const delivery=(shop.metodos_entrega||(shop.modalidad_atencion==="recogida"?["recogida"]:shop.modalidad_atencion==="delivery"?["delivery"]:["delivery","recogida"])).map(m=>({delivery:"Delivery",recogida:"Recogida en local",encomienda:"Envío por encomienda"}[m]||m)).join(" · ");
 const logo=shop.logo_url||shop.imagen_url||"",cover=shop.portada_url||shop.banner_url||"";
 screen.innerHTML='<button type="button" class="storefront-back" id="storefrontBack">← Volver a tiendas</button><div class="storefront"><div class="store-cover" '+(cover?'style="background-image:linear-gradient(90deg,rgba(8,43,101,.72),rgba(8,43,101,.12)),url(&quot;'+esc(cover)+'&quot;)"':'')+'><span>TIENDA LOCAL · CERCASV</span></div><div class="store-profile"><div class="store-avatar">'+(logo?'<img src="'+esc(logo)+'" alt="Logo de '+esc(shop.nombre)+'">':'<span>'+esc((shop.nombre||"T").trim().charAt(0).toUpperCase())+'</span>')+'</div><div class="store-identity"><h3>'+esc(shop.nombre)+'</h3><p>'+esc(shop.categoria||"Negocio local")+(location?" · "+esc(location):"")+'</p></div></div><div class="store-description">'+esc(shop.descripcion||"Descubre los productos de este negocio local.")+'</div><div class="store-facts">'+(delivery?'<span>↗ '+esc(delivery)+'</span>':"")+(shop.telefono?'<span>☎ '+esc(shop.telefono)+'</span>':"")+(shop.direccion_texto?'<span>⌖ '+esc(shop.direccion_texto)+'</span>':"")+(shop.horario_atencion?'<span>◷ '+esc(shop.horario_atencion)+'</span>':"")+(location?'<span>⌖ '+esc(location)+'</span>':"")+'</div><div class="store-catalog-head"><div><h4>Catálogo de esta tienda</h4><small>'+list.length+' producto'+(list.length===1?"":"s")+' disponible'+(list.length===1?"":"s")+'</small></div><label>Ordenar <select id="storeSort"><option value="newest">Recientes</option><option value="price-asc">Menor precio</option><option value="price-desc">Mayor precio</option><option value="name">Nombre A–Z</option></select></label></div><div class="store-category-tabs" id="storeCategories">'+cats.map((cat,i)=>'<button type="button" class="'+(i===0?"active":"")+'" data-store-category="'+esc(cat)+'">'+esc(cat)+'</button>').join("")+'</div><div class="store-product-grid" id="storeProducts">'+(list.length?list.map(storeProductCard).join(""):'<div class="empty-products"><h3>Esta tienda aún no tiene productos</h3><p>Vuelve pronto para descubrir sus novedades.</p></div>')+'</div></div>';
 $("#storefrontBack")?.addEventListener("click",()=>showPage("home"));
 let category="Todos",sort="newest";
 const draw=()=>{let visible=list.filter(x=>category==="Todos"||x.categorias?.nombre===category);if(sort==="price-asc")visible.sort((x,y)=>Number(x.precio)-Number(y.precio));else if(sort==="price-desc")visible.sort((x,y)=>Number(y.precio)-Number(x.precio));else if(sort==="name")visible.sort((x,y)=>String(x.nombre).localeCompare(String(y.nombre),"es"));else visible.sort((x,y)=>new Date(y.creado_en||0)-new Date(x.creado_en||0));const host=screen.querySelector("#storeProducts");if(host)host.innerHTML=visible.length?visible.map(storeProductCard).join(""):'<div class="empty-products"><h3>No hay productos en esta categoría</h3><p>Prueba otra categoría.</p></div>'};
 screen.querySelector("#storeCategories")?.addEventListener("click",e=>{const btn=e.target.closest("[data-store-category]");if(!btn)return;category=btn.dataset.storeCategory;screen.querySelectorAll("#storeCategories button").forEach(x=>x.classList.toggle("active",x===btn));draw()});
 screen.querySelector("#storeSort")?.addEventListener("change",e=>{sort=e.target.value;draw()});
 screen.querySelector("#storeProducts")?.addEventListener("click",e=>{const add=e.target.closest("[data-store-add]"),detail=e.target.closest("[data-store-detail]");if(add){addCart(add.dataset.storeAdd);return}if(detail){const product=list.find(x=>String(x.id)===detail.dataset.storeDetail);if(product)productDetail(product)}});
}
function storeProductCard(p){return '<article class="store-product-card"><button type="button" class="store-product-open" data-store-detail="'+esc(p.id)+'"><div class="store-product-image">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async" fetchpriority="low" width="640" height="640">':'<span>🛍️</span>')+'</div><b>'+esc(p.nombre)+'</b><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong></button><button type="button" class="btn btn-primary" data-store-add="'+esc(p.id)+'">Agregar</button></article>'}
async function productDetail(p){
 const saved=readStoredArray("cercasv_favorites").map(String).includes(String(p.id))||accountFavoriteIds.has(String(p.id));
 const photos=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];
 const storeId=p.negocio_id||p.negocios?.id||"";
 const cachedStore=storeId?storeCache.get(String(storeId)):null;
 const relatedPromise=!storeId?Promise.resolve({data:[],error:null}):cachedStore&&Date.now()-cachedStore.time<60000
  ?Promise.resolve({data:(cachedStore.items||[]).filter(x=>String(x.id)!==String(p.id)&&Number(x.stock)>0).slice(0,8),error:null})
  :db.from("productos").select("id,negocio_id,nombre,descripcion,precio,stock,unidad_medida,imagen_url,imagenes,categoria_id,creado_en,negocios(id,nombre,municipio,departamento),categorias(nombre)").eq("negocio_id",storeId).eq("activo",true).gt("stock",0).neq("id",p.id).order("creado_en",{ascending:false}).limit(8);
 const [reviewsResult,eligibleResult,relatedResult]=await Promise.all([
  db.from("resenas_productos").select("id,pedido_id,puntuacion,comentario,creado_en").eq("producto_id",p.id).eq("visible",true).order("creado_en",{ascending:false}).limit(20),
  user?db.from("pedidos").select("id,detalle_pedido!inner(producto_id)").eq("comprador_id",user.id).eq("estado","entregado").eq("detalle_pedido.producto_id",p.id).limit(1).maybeSingle():Promise.resolve({data:null,error:null}),
  relatedPromise
 ]);
 const relatedProducts=relatedResult.data||[];
 if(relatedResult.error)console.warn("Store cross-sell products:",relatedResult.error);
 const reviews=reviewsResult.data||[];
 if(reviewsResult.error)console.error("Reviews:",reviewsResult.error);
 if(eligibleResult.error)console.error("Review eligibility:",eligibleResult.error);
 const eligibleOrder=eligibleResult.data||null;
 const alreadyReviewed=!!eligibleOrder&&reviews.some(r=>String(r.pedido_id)===String(eligibleOrder.id));
 const average=reviews.length?reviews.reduce((n,r)=>n+Number(r.puntuacion),0)/reviews.length:0;
 const stars=n=>"★".repeat(Math.max(0,Math.min(5,Math.round(n))))+"☆".repeat(5-Math.max(0,Math.min(5,Math.round(n))));
 const reviewHtml='<section class="product-reviews"><div class="reviews-heading"><h4>Opiniones de compradores</h4><strong>'+(reviews.length?average.toFixed(1)+' / 5':'Sin calificaciones')+'</strong></div>'+(reviews.length?'<div class="reviews-summary"><span>'+stars(average)+'</span><small>'+reviews.length+' reseña'+(reviews.length===1?'':'s')+'</small></div>':'<p class="reviews-empty">Todavía no hay reseñas. Sé el primero en compartir tu experiencia.</p>')+'<div class="reviews-list">'+reviews.map(r=>'<article class="review-item"><div><b>'+stars(r.puntuacion)+'</b><small>Compra verificada · '+new Date(r.creado_en).toLocaleDateString("es-SV")+'</small></div>'+(r.comentario?'<p>'+esc(r.comentario)+'</p>':'<p class="review-no-comment">Sin comentario escrito.</p>')+'</article>').join("")+'</div>'+(eligibleOrder&&!alreadyReviewed?'<form id="productReviewForm" class="review-form"><h4>Califica tu compra</h4><label>Puntuación<select name="puntuacion" required><option value="5">5 · Excelente</option><option value="4">4 · Muy bueno</option><option value="3">3 · Bueno</option><option value="2">2 · Regular</option><option value="1">1 · Malo</option></select></label><label>Comentario (opcional)<textarea name="comentario" maxlength="1500" rows="3" placeholder="¿Cómo fue tu experiencia con este producto?"></textarea></label><button class="btn btn-primary" type="submit">Publicar reseña</button></form>':alreadyReviewed?'<p class="review-thanks">Ya calificaste este producto por esta compra.</p>':user?'<p class="review-hint">Podrás calificarlo cuando tu pedido figure como entregado.</p>':'<p class="review-hint">Inicia sesión y realiza una compra para poder dejar una reseña verificada.</p>')+'</section>';
 const storeName=p.negocios?.nombre||"Negocio local";
 const storeLocation=[p.negocios?.municipio,p.negocios?.departamento].filter(Boolean).join(", ");
 const crossSellHtml=storeId?'<section class="product-store-cross-sell"><div class="cross-sell-heading"><div><span>COMPRA EN UN SOLO LUGAR</span><h4>También puedes llevar de '+esc(storeName)+'</h4><p>Agrega otros productos de esta tienda a tu carrito.</p></div><button type="button" class="cross-sell-store-link" id="detailViewStore">Ver tienda</button></div>'+(relatedProducts.length?'<div class="store-product-grid product-cross-sell-grid" id="detailStoreProducts">'+relatedProducts.slice(0,4).map(storeProductCard).join("")+'</div>':'<p class="cross-sell-empty">Esta tienda no tiene otros productos disponibles por ahora.</p>')+'</section>':"";
 modal("Detalle del producto",'<div class="product-detail-view"><div class="product-detail-image" id="detailMainImage">'+(photos[0]?'<img src="'+esc(photos[0])+'" alt="'+esc(p.nombre)+'" decoding="async" fetchpriority="high" width="800" height="600">':'<span>🛍️</span>')+'</div><div class="product-detail-gallery">'+photos.map((url,i)=>'<button type="button" data-detail-photo="'+i+'" class="'+(i===0?"active":"")+'"><img src="'+esc(url)+'" alt="Foto '+(i+1)+'" loading="lazy" decoding="async" width="160" height="160"></button>').join("")+'</div><div class="product-store-summary"><div><span>VENDIDO POR</span><strong>'+esc(storeName)+'</strong><small>'+esc(storeLocation||"Negocio local")+'</small></div><button type="button" class="product-store store-link" id="detailStore" data-store="'+esc(storeId)+'">Conocer tienda ↗</button></div><h3>'+esc(p.nombre)+'</h3><strong class="product-detail-price">'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong><p>'+esc(p.descripcion||"Consulta directamente con el negocio para conocer más detalles de este producto.")+'</p><p class="product-detail-stock">'+(Number(p.stock)>0?"Disponibles: "+formatQuantity(p.stock,p.unidad_medida):"Producto agotado")+'</p><div class="product-detail-purchase"><div class="product-quantity-control"><span>Cantidad <small>('+esc(unitLabel(p.unidad_medida))+')</small></span><div class="product-quantity-stepper"><button type="button" id="detailQtyMinus" aria-label="Reducir cantidad" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>−</button><output id="detailQty" aria-live="polite">'+(Number(p.stock)>=unitStep(p)?formatQuantity(unitStep(p),p.unidad_medida):"0")+'</output><button type="button" id="detailQtyPlus" aria-label="Aumentar cantidad" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>＋</button></div></div><div class="product-detail-subtotal"><small>Subtotal</small><strong id="detailSubtotal">'+money(Number(p.precio)*(Number(p.stock)>0?Math.min(unitStep(p),Number(p.stock)):0))+'</strong></div></div><div class="product-detail-actions"><button class="btn btn-outline" id="detailFavorite">'+(saved?"♥ Guardado":"♡ Guardar favorito")+'</button><button class="btn btn-primary" id="detailAdd" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>'+(Number(p.stock)>0?"Agregar al carrito":"Agotado")+'</button></div>'+crossSellHtml+reviewHtml+'</div>');
 $("#modal")?.querySelectorAll("[data-detail-photo]").forEach(b=>b.onclick=()=>{$("#detailMainImage").innerHTML='<img src="'+esc(photos[Number(b.dataset.detailPhoto)])+'" alt="'+esc(p.nombre)+'" decoding="async" fetchpriority="high" width="800" height="600">';$("#modal").querySelectorAll("[data-detail-photo]").forEach(x=>x.classList.toggle("active",x===b))});
 $("#detailStore")?.addEventListener("click",()=>openStore(p.negocio_id||p.negocios?.id));
 $("#detailViewStore")?.addEventListener("click",()=>openStore(storeId));
 $("#detailStoreProducts")?.addEventListener("click",e=>{const add=e.target.closest("[data-store-add]"),detail=e.target.closest("[data-store-detail]");if(add){const product=relatedProducts.find(x=>String(x.id)===String(add.dataset.storeAdd));if(product)addCart(product);return}if(detail){const product=relatedProducts.find(x=>String(x.id)===detail.dataset.storeDetail);if(product)productDetail(product)}});
 $("#detailFavorite")?.addEventListener("click",async()=>{const button=$("#detailFavorite");if(!button)return;button.disabled=true;const saved=await toggleFavorite(p.id);button.disabled=false;if(saved===null)return;button.textContent=saved?"♥ Guardado":"♡ Guardar favorito";button.setAttribute("aria-pressed",saved?"true":"false")});
 const detailStep=unitStep(p),detailStock=Number(p.stock)||0;let detailQuantity=detailStock>=detailStep?detailStep:0;const syncDetailQuantity=()=>{const output=$("#detailQty"),subtotal=$("#detailSubtotal");if(output)output.textContent=formatQuantity(detailQuantity,p.unidad_medida);if(subtotal)subtotal.textContent=money(Number(p.precio)*detailQuantity);const minus=$("#detailQtyMinus"),plus=$("#detailQtyPlus");if(minus)minus.disabled=detailQuantity<=unitStep(p);if(plus)plus.disabled=detailQuantity+unitStep(p)>Number(p.stock)+1e-8};$("#detailQtyMinus")?.addEventListener("click",()=>{detailQuantity=Math.max(unitStep(p),Number((detailQuantity-unitStep(p)).toFixed(3)));syncDetailQuantity()});$("#detailQtyPlus")?.addEventListener("click",()=>{detailQuantity=Math.min(Number(p.stock),Number((detailQuantity+unitStep(p)).toFixed(3)));syncDetailQuantity()});$("#detailAdd")?.addEventListener("click",()=>{if(addCart(p,detailQuantity)){$("#modal")?.remove();document.body.classList.remove("modal-open")}});syncDetailQuantity();
 $("#productReviewForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector("button[type=submit]");button.disabled=true;button.textContent="Publicando…";
  const fd=new FormData(form),rating=Number(fd.get("puntuacion")),comment=String(fd.get("comentario")||"").trim();
  const {error}=await db.from("resenas_productos").insert({pedido_id:eligibleOrder.id,producto_id:p.id,negocio_id:p.negocio_id||p.negocios?.id,nombre_producto:p.nombre,puntuacion:rating,comentario:comment});
  if(error){console.error("Publish review:",error);notify(error.code==="23505"?"Ya existe una reseña para este producto y pedido.":"No se pudo publicar la reseña. Verifica tu compra e inténtalo de nuevo.");button.disabled=false;button.textContent="Publicar reseña";return}
  notify("Reseña publicada. Gracias por compartir tu experiencia.");await productDetail(p);
 });
}

let catalogCategories=[],catalogCategoriesLoaded=false;
async function loadCatalogCategories(){
 const host=$("#catalogCategories");if(!host||catalogCategoriesLoaded)return;
 host.innerHTML='<button type="button" class="category-pill active" data-category="Todo">Todo</button>';
 const {data,error}=await db.from("categorias").select("id,nombre").eq("activa",true).order("nombre",{ascending:true});
 if(error){console.warn("Catalog categories:",error);return}
 catalogCategoriesLoaded=true;catalogCategories=(data||[]).filter(x=>x.nombre);
 renderCatalogCategories();
}
function renderCatalogCategories(){
 const host=$("#catalogCategories");if(!host)return;
 const categories=["Todo",...catalogCategories.map(x=>x.nombre)];
 host.innerHTML=categories.map(name=>'<button type="button" class="category-pill '+(activeCategory===name?"active":"")+'" data-category="'+esc(name)+'" aria-pressed="'+(activeCategory===name?"true":"false")+'">'+esc(name)+'</button>').join("");
}
let featuredStores=[],featuredStoresCache=null,featuredStoresCacheKey="",featuredStoresCacheAt=0;
let featuredProductsById=new Map(),featuredProductsCache=null,featuredProductsCacheKey="",featuredProductsCacheAt=0;
async function loadFeaturedStoreProducts(stores,{force=false}={}){
 const ids=(stores||[]).map(s=>String(s.id)).filter(Boolean);if(!ids.length)return new Map();
 const key=ids.slice().sort().join(",");
 if(!force&&featuredProductsCache&&featuredProductsCacheKey===key&&Date.now()-featuredProductsCacheAt<120000)return featuredProductsCache;
 const {data,error}=await db.from("productos").select("id,negocio_id,nombre,precio,stock,unidad_medida,imagen_url").in("negocio_id",ids).eq("activo",true).gt("stock",0).order("creado_en",{ascending:false}).limit(240);
 if(error){console.warn("Featured store products:",error);return new Map(ids.map(id=>[id,[]]))}
 const grouped=new Map(ids.map(id=>[id,[]]));
 (data||[]).forEach(p=>{const list=grouped.get(String(p.negocio_id));if(list&&list.length<3)list.push(p)});
 featuredProductsById=new Map((data||[]).map(p=>[String(p.id),p]));
 featuredProductsCache=grouped;featuredProductsCacheKey=key;featuredProductsCacheAt=Date.now();return grouped;
}
function renderFeaturedStoreCards(stores,productsByStore,area,hasGps,shopDistance){
 const host=$("#featuredStores");if(!host)return;
 host.setAttribute("aria-busy","false");
 host.innerHTML=stores.map(shop=>{
  const location=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
  const methods=shop.metodos_entrega||(shop.modalidad_atencion==="recogida"?["recogida"]:shop.modalidad_atencion==="delivery"?["delivery"]:["delivery","recogida"]);
  const products=productsByStore?.get(String(shop.id))||[];
  const image=shop.logo_url||"",initial=String(shop.nombre||"T").trim().charAt(0).toUpperCase();
  const km=hasGps?shopDistance(shop):Number.POSITIVE_INFINITY,distance=Number.isFinite(km)?" · "+km.toFixed(1)+" km aprox.":"";
  const description=String(shop.descripcion||"").trim()||"Negocio local de "+(location||area)+". Descubre sus productos disponibles.";
  const productsHtml=products.length?'<div class="featured-products-grid">'+products.map(p=>'<article class="featured-product"><button type="button" class="featured-product-open" data-featured-product="'+esc(p.id)+'" aria-label="Ver '+esc(p.nombre)+'"><span class="featured-product-image">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="" loading="lazy" decoding="async" width="120" height="120">':'<span>🛍️</span>')+'</span><span class="featured-product-name">'+esc(p.nombre)+'</span><strong>'+money(p.precio)+' <small>/ '+esc(unitLabel(p.unidad_medida))+'</small></strong></button><button type="button" class="featured-product-add" data-featured-add="'+esc(p.id)+'" aria-label="Agregar '+esc(p.nombre)+' al carrito">＋</button></article>').join("")+'</div>':'<p class="featured-products-empty">'+(productsByStore?'No hay productos disponibles para mostrar todavía.':'Cargando productos de esta tienda…')+'</p>';
  return '<article class="featured-store-card"><header class="featured-store-heading"><div class="featured-store-logo">'+(image?'<img src="'+esc(image)+'" alt="" loading="lazy" decoding="async">':'<span>'+esc(initial)+'</span>')+'</div><div class="featured-store-title"><h3>'+esc(shop.nombre)+'</h3><div class="featured-store-meta"><span class="store-approved-label"><i></i> Aprobada</span><span>'+esc(shop.categoria||"Negocio local")+'</span></div></div></header><p class="featured-store-description">'+esc(description)+'</p><div class="featured-store-location">⌖ '+esc(location||area)+esc(distance)+'</div><section class="featured-store-products"><div class="featured-store-products-head"><h4>Productos que ofrece</h4><span>'+products.length+' destacados</span></div>'+productsHtml+'</section><footer class="featured-store-footer">'+(methods.includes("delivery")?'<span>🚚 Entrega</span>':"")+(methods.includes("recogida")?'<span>⌂ Recogida</span>':"")+'<button type="button" class="featured-store-visit" data-featured-store="'+esc(shop.id)+'">Ver tienda y catálogo completo <span>→</span></button></footer></article>';
 }).join("");
 host.onclick=e=>{
  const detail=e.target.closest("[data-featured-product]");
  if(detail){const p=featuredProductsById.get(String(detail.dataset.featuredProduct));if(p)productDetail(p);return}
  const add=e.target.closest("[data-featured-add]");
  if(add){const p=featuredProductsById.get(String(add.dataset.featuredAdd));if(p)addCart(p);return}
  const store=e.target.closest("[data-featured-store]");if(store)openStore(store.dataset.featuredStore);
 };
}
async function loadFeaturedStores({force=false}={}){
 const host=$("#featuredStores"),count=$("#storesCount");if(!host)return;
 const location=readStoredJSON("cercasv_location",catalogLocation)||catalogLocation;
 const department=String(location?.departamento||"Cabañas").trim(),municipality=String(location?.municipio||"").trim();
 const hasGps=location?.mode==="gps"&&location.latitud!=null&&location.longitud!=null&&Number.isFinite(Number(location.latitud))&&Number.isFinite(Number(location.longitud));
 const userLat=hasGps?Number(location.latitud):null,userLon=hasGps?Number(location.longitud):null;
 const cacheKey=[department,municipality,hasGps?userLat.toFixed(3):"",hasGps?userLon.toFixed(3):""].join("|");
 const distanceKm=(lat1,lon1,lat2,lon2)=>{const rad=n=>n*Math.PI/180,dLat=rad(lat2-lat1),dLon=rad(lon2-lon1),a=Math.sin(dLat/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dLon/2)**2;return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a))};
 const shopDistance=shop=>Number.isFinite(Number(shop.latitud))&&Number.isFinite(Number(shop.longitud))?distanceKm(userLat,userLon,Number(shop.latitud),Number(shop.longitud)):Number.POSITIVE_INFINITY;
 let base=featuredStoresCacheKey===cacheKey&&featuredStoresCache&&Date.now()-featuredStoresCacheAt<120000?featuredStoresCache:null;
 if(force)base=null;
 if(!base){
  host.setAttribute("aria-busy","true");
  host.innerHTML='<div class="stores-loading"><span class="store-loader"></span><p>Buscando negocios de tu zona…</p></div>';
  let request=db.from("negocios").select("id,nombre,descripcion,municipio,departamento,categoria,logo_url,portada_url,metodos_entrega,modalidad_atencion,latitud,longitud").eq("estado","aprobado");
  if(department)request=request.eq("departamento",department);if(municipality&&!hasGps)request=request.eq("municipio",municipality);
  const {data,error}=await request.limit(48);
  if(error){host.setAttribute("aria-busy","false");console.warn("Featured stores:",error);if(count)count.textContent="";host.innerHTML='<div class="stores-empty"><span>⌂</span><h3>No pudimos cargar los negocios</h3><p>Comprueba tu conexión e inténtalo de nuevo.</p><button type="button" class="btn btn-outline" id="retryFeaturedStores">Reintentar</button></div>';$("#retryFeaturedStores")?.addEventListener("click",()=>loadFeaturedStores({force:true}));return}
  base=data||[];featuredStoresCache=base;featuredStoresCacheKey=cacheKey;featuredStoresCacheAt=Date.now();
 }
 const query=String($("#searchInput")?.value||"").trim();
 let productMatchedStores=[];
 if(query){
  const {data:catalogMatches,error:catalogError}=await db.rpc("cercasv_search_public_catalog",{
   p_query:query,p_category:"Todo",p_department:department,p_municipality:municipality,
   p_min_price:null,p_max_price:null,p_sort:"newest",p_offset:0,p_limit:48
  });
  if(catalogError)console.warn("Product discovery search:",catalogError);
  else{
   const matchedIds=[...new Set((catalogMatches||[]).map(item=>String(item.negocio_id||item.negocios?.id||"")).filter(Boolean))];
   const knownIds=new Set(base.map(shop=>String(shop.id)));
   productMatchedStores=base.filter(shop=>matchedIds.includes(String(shop.id)));
   const missingIds=matchedIds.filter(id=>!knownIds.has(id));
   if(missingIds.length){
    const {data:matchedShops,error:matchedShopsError}=await db.from("negocios")
     .select("id,nombre,descripcion,municipio,departamento,categoria,logo_url,portada_url,metodos_entrega,modalidad_atencion,latitud,longitud")
     .eq("estado","aprobado").in("id",missingIds);
    if(matchedShopsError)console.warn("Product-matched stores:",matchedShopsError);
    else productMatchedStores=matchedShops||[];
   }
  }
 }
 const searchableStores=[...base,...productMatchedStores];
 featuredStores=searchableStores.filter(shop=>!query||[shop.nombre,shop.categoria,shop.descripcion].some(value=>String(value||"").toLocaleLowerCase("es").includes(query))||productMatchedStores.some(match=>String(match.id)===String(shop.id)));
 if(hasGps)featuredStores.sort((a,b)=>shopDistance(a)-shopDistance(b)||String(a.nombre||"").localeCompare(String(b.nombre||""),"es"));else featuredStores.sort((a,b)=>String(a.nombre||"").localeCompare(String(b.nombre||""),"es"));
 if(count)count.textContent=featuredStores.length+(featuredStores.length===48?"+":"")+" negocio"+(featuredStores.length===1?"":"s");
 const area=[municipality,department].filter(Boolean).join(", ")||"tu zona",headerLocation=$("#locationLabel");
 if(headerLocation)headerLocation.textContent=hasGps?"Cerca de mí":municipality||"Cabañas";
 const heading=$("#storesHeading"),subtitle=$("#storesLocationLabel");
 if(heading)heading.textContent=query?"Tiendas que coinciden":"Tiendas cerca de ti";
 if(subtitle)subtitle.textContent=query?"Negocios que coinciden con “"+query+"” en "+(hasGps?"tu zona":area):hasGps?"Negocios disponibles ordenados por distancia desde tu ubicación":"Negocios en "+area;
 if(!featuredStores.length){host.setAttribute("aria-busy","false");host.innerHTML='<div class="stores-empty"><span>⌂</span><h3>'+(query?'No encontramos tiendas para “'+esc(query)+'”':'Aún no hay negocios en '+esc(hasGps?"tu zona":area))+'</h3><p>'+(query?'Prueba con otro nombre, categoría o busca un producto.':'Estamos preparando nuevos negocios locales para esta zona.')+'</p></div>';return}
 renderFeaturedStoreCards(featuredStores,null,area,hasGps,shopDistance);
 const productsByStore=await loadFeaturedStoreProducts(featuredStores,{force});
 if(productsByStore.size)renderFeaturedStoreCards(featuredStores,productsByStore,area,hasGps,shopDistance);
}
let catalogLocation=readStoredJSON("cercasv_location",{departamento:"Cabañas",municipio:"Ilobasco"})||{departamento:"Cabañas",municipio:"Ilobasco"};
let catalogMinPrice="",catalogMaxPrice="",catalogSort="newest";
async function loadMoreCatalog(){
 if(catalogLoading||!catalogHasMore)return;
 const requestId=catalogRequestId;catalogLoading=true;const host=$("#emptyState");if(host)renderCatalogPagination(host);
 try{
  const {data,error}=await db.rpc("cercasv_search_public_catalog",{p_query:($("#searchInput")?.value||"").trim(),p_category:activeCategory,p_department:catalogLocation?.departamento||"",p_municipality:catalogLocation?.municipio||"",p_min_price:catalogMinPrice===""?null:Number(catalogMinPrice),p_max_price:catalogMaxPrice===""?null:Number(catalogMaxPrice),p_sort:catalogSort,p_offset:catalogOffset,p_limit:catalogPageSize});
  if(requestId!==catalogRequestId)return;if(error){console.error("Public catalog search:",error);notify("No se pudo cargar el catálogo. Intenta nuevamente.");return}
  const page=data||[];products=products.concat(page);catalogOffset+=page.length;catalogHasMore=page.length===catalogPageSize;render(products);renderCatalogActiveFilters();
 }finally{if(requestId===catalogRequestId){catalogLoading=false;const currentHost=$("#emptyState");if(currentHost)renderCatalogPagination(currentHost)}}
}
async function filter(){return}

function scheduleCatalogFilter(){clearTimeout(catalogSearchTimer);catalogSearchTimer=setTimeout(()=>loadFeaturedStores(),220)}
function renderCatalogActiveFilters(){
 const active=$("#catalogActiveFilters");if(!active)return;const tags=[];
 if(activeCategory!=="Todo")tags.push(activeCategory);if(catalogMinPrice)tags.push("Desde "+money(catalogMinPrice));if(catalogMaxPrice)tags.push("Hasta "+money(catalogMaxPrice));
 active.innerHTML=tags.map(x=>'<span class="active-filter-tag">'+esc(x)+'</span>').join("")+(tags.length?'<button type="button" id="clearActiveCatalog">Limpiar</button>':"");
 $("#clearActiveCatalog")?.addEventListener("click",clearCatalogFilters);
}
function clearCatalogFilters(){catalogMinPrice="";catalogMaxPrice="";activeCategory="Todo";catalogSort="newest";renderCatalogCategories();const sort=$("#catalogSort");if(sort)sort.value=catalogSort;filter()}
function openCatalogFilters(){
 modal("Filtrar productos",'<form id="catalogFilterForm" class="form-grid"><p>Encuentra productos dentro del presupuesto que tienes en mente.</p><div class="catalog-price-fields"><label>Precio mínimo (USD)<input name="min" type="number" min="0" step="0.01" placeholder="Ej. 5" value="'+esc(catalogMinPrice)+'"></label><label>Precio máximo (USD)<input name="max" type="number" min="0" step="0.01" placeholder="Ej. 50" value="'+esc(catalogMaxPrice)+'"></label></div><button class="btn btn-primary" type="submit">Aplicar filtros</button><button class="btn btn-outline" type="button" id="resetCatalogFilters">Limpiar filtros</button></form>');
 $("#catalogFilterForm")?.addEventListener("submit",e=>{e.preventDefault();const fd=new FormData(e.currentTarget),min=String(fd.get("min")||"").trim(),max=String(fd.get("max")||"").trim();if(min&&Number(min)<0||max&&Number(max)<0){notify("Los precios no pueden ser negativos.");return}if(min&&max&&Number(min)>Number(max)){notify("El precio mínimo no puede superar el máximo.");return}catalogMinPrice=min;catalogMaxPrice=max;$("#modal")?.remove();document.body.classList.remove("modal-open");filter()});
 $("#resetCatalogFilters")?.addEventListener("click",()=>{catalogMinPrice="";catalogMaxPrice="";$("#modal")?.remove();document.body.classList.remove("modal-open");filter()});
}
async function load(){storeCache.clear();featuredStoresCache=null;await loadFeaturedStores({force:true})}

async function registerAccountActivity(){
 if(!user)return true;
 const {data,error}=await db.rpc("registrar_actividad_cuenta");
 if(error){console.error("Account activity:",error);return true}
 if(data?.ok===false){
  const status=data.estado;
  await db.auth.signOut();
  user=null;profile=null;updateNav();
  notify(status==="pendiente_eliminacion"?"Tu cuenta está pendiente de eliminación. Contacta al administrador para recuperarla.":"Tu cuenta está suspendida por inactividad. Contacta al administrador para reactivarla.");
  return false;
 }
 return true;
}
async function refreshNotificationCount(){
 if(!user){notificationUnread=0;updateNotificationBadge();return}
 const {count,error}=await db.from("notificaciones").select("id",{count:"exact",head:true}).eq("usuario_id",user.id).eq("leida",false);
 if(error){console.error("Unread notifications:",error);return}
 notificationUnread=count||0;updateNotificationBadge();
}
function updateNotificationBadge(){
 const button=$("#notificationBtn");if(!button)return;
 let badge=$("#notificationBadge");
 if(notificationUnread>0){if(!badge){badge=document.createElement("span");badge.id="notificationBadge";badge.className="notification-badge";button.appendChild(badge)}badge.textContent=notificationUnread>99?"99+":String(notificationUnread);button.setAttribute("aria-label",notificationUnread+" notificaciones sin leer")}
 else{badge?.remove();button.setAttribute("aria-label","Notificaciones")}
}
function watchNotifications(){
 const nextId=user?.id||null;
 if(notificationUserId===nextId&&notificationChannel)return;
 if(notificationChannel){db.removeChannel(notificationChannel);notificationChannel=null}
 notificationUserId=nextId;notificationUnread=0;updateNotificationBadge();
 if(!nextId)return;
 refreshNotificationCount();
 notificationChannel=db.channel("cercasv-notificaciones-"+nextId)
  .on("postgres_changes",{event:"INSERT",schema:"public",table:"notificaciones",filter:"usuario_id=eq."+nextId},payload=>{
   notificationUnread+=1;updateNotificationBadge();
   const category=notificationCategory(payload.new?.tipo),preferences=getNotificationPreferences();
   if(preferences[category]){const title=payload.new?.titulo||"Nueva notificación";const message=payload.new?.mensaje||"Tienes una actualización en CercaSV.";notify(title+": "+message);}
  })
  .on("postgres_changes",{event:"UPDATE",schema:"public",table:"notificaciones",filter:"usuario_id=eq."+nextId},()=>refreshNotificationCount())
  .subscribe(status=>{if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.warn("Notification realtime status:",status)});
}
async function refreshAuth(){const version=++authRefreshVersion;profileLoaded=false;const {data,error}=await db.auth.getSession();if(version!==authRefreshVersion)return;if(error){console.error('Session refresh:',error);user=null;profile=null;profileLoaded=true;watchNotifications();updateNav();await restoreSavedWorkspace();await enforcePasswordChange();return}const sessionUser=data.session?.user||null;user=sessionUser;profile=null;if(!sessionUser){accountFavoriteIds=new Set();profileLoaded=true;watchNotifications();updateNav();await restoreSavedWorkspace();return}const result=await db.from('perfiles').select('*').eq('id',sessionUser.id).maybeSingle();if(version!==authRefreshVersion)return;if(result.error)console.error('Profile refresh:',result.error);profile=result.data||null;profileLoaded=true;const active=await registerAccountActivity();if(version!==authRefreshVersion)return;if(active)watchNotifications();updateNav();await restoreSavedWorkspace();refreshAccountFavoriteCache();await enforcePasswordChange();}

let passwordGateActive=false;
async function enforcePasswordChange(){
 const required=user?.app_metadata?.cercasv_password_change_required===true;
 if(!required){document.getElementById("forcedPasswordChange")?.remove();passwordGateActive=false;return}
 if(passwordGateActive||!user)return;passwordGateActive=true;
 const root=document.createElement("div");root.id="forcedPasswordChange";root.style.cssText="position:fixed;inset:0;z-index:100000;background:rgba(8,18,35,.96);display:grid;place-items:center;padding:20px;overflow:auto";
 root.innerHTML='<section role="dialog" aria-modal="true" style="width:min(100%,460px);background:#fff;color:#142033;border-radius:20px;padding:26px"><h2>Crea tu contraseña personal</h2><p>Debes reemplazar la contraseña temporal antes de continuar.</p><form id="forcedPasswordForm" class="form-grid"><label>Nueva contraseña<input name="password" type="password" minlength="10" pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{10,}" required autocomplete="new-password"></label><small>Mínimo 10 caracteres, una mayúscula, una minúscula y un número.</small><label>Confirmar contraseña<input name="confirm" type="password" minlength="10" required autocomplete="new-password"></label><p id="forcedPasswordError" role="alert"></p><button class="btn btn-primary" type="submit">Guardar mi contraseña</button></form></section>';
 document.body.append(root);const form=root.querySelector("#forcedPasswordForm"),button=form.querySelector("button"),error=root.querySelector("#forcedPasswordError");
 form.addEventListener("submit",async e=>{e.preventDefault();const data=new FormData(form),password=String(data.get("password")||"");if(password!==String(data.get("confirm")||"")){error.textContent="Las contraseñas no coinciden.";return}button.disabled=true;button.textContent="Actualizando…";try{const {data:result,error:failure}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"complete_password_change",password}});if(failure||!result?.success)throw new Error(result?.error||failure?.message||"No se pudo guardar la contraseña.");await db.auth.signOut();user=null;profile=null;profileLoaded=false;passwordGateActive=false;root.remove();updateNav();authModal("login")}catch(err){error.textContent=err.message||"No se pudo guardar la contraseña.";button.disabled=false;button.textContent="Guardar mi contraseña"}});
}

async function courierPanel(){
 if(!user){authModal();return}
 modal("Mis repartos",'<div id="courierAssignments"><p class="admin-empty">Cargando tus asignaciones…</p></div>',{fullScreen:true});
 const host=$("#courierAssignments");if(!host)return;
 const render=async()=>{
  host.innerHTML='<p class="admin-empty">Actualizando asignaciones…</p>';
  const {data,error}=await db.from("courier_delivery_orders").select("*").order("assigned_at",{ascending:false});
  if(error){host.innerHTML='<p class="admin-empty">No se pudieron cargar tus repartos: '+esc(error.message)+'</p>';return}
  const rows=data||[];
  const trackingByOrder=new Map();
  if(rows.length){const {data:trackingRows,error:trackingError}=await db.from("order_tracking").select("order_id,status,updated_at,expires_at").in("order_id",rows.map(r=>r.order_id));if(trackingError)console.warn("Courier tracking:",trackingError.message);(trackingRows||[]).forEach(row=>trackingByOrder.set(String(row.order_id),row))}
  if(!rows.length){host.innerHTML='<div class="empty-products"><h3>No tienes repartos asignados</h3><p>Cuando un negocio te asigne una entrega, aparecerá aquí.</p><button type="button" class="btn btn-outline" id="courierRefresh">Actualizar</button></div>';$("#courierRefresh")?.addEventListener("click",render);return}
  const labels={assigned:"Asignado",accepted:"Aceptado",picked_up:"Pedido recogido",delivered:"Entregado",incident:"Incidencia",cancelled:"Cancelado"};
  host.innerHTML='<div class="seller-orders-toolbar"><b>'+rows.length+' asignación(es)</b><button type="button" class="btn btn-outline" id="courierRefresh">Actualizar</button></div>'+rows.map(r=>{
   const next=r.assignment_status==="assigned"?["accepted","incident"]:r.assignment_status==="accepted"?(r.order_status==="en_camino"?["picked_up","incident"]:["incident"]):r.assignment_status==="picked_up"?["delivered","incident"]:[];
   const buttons=next.map(st=>'<button type="button" class="btn '+(st==="incident"?"btn-outline":"btn-primary")+'" data-courier-status="'+st+'" data-assignment="'+esc(r.assignment_id)+'">'+({accepted:"Aceptar reparto",picked_up:"Confirmar recogida",delivered:"Marcar entregado",incident:"Reportar incidencia"}[st])+'</button>').join("");
   const items=Array.isArray(r.items)?r.items.map(x=>'<li>'+esc(x.nombre_producto)+' × '+formatQuantity(x.cantidad,x.unidad_medida)+'</li>').join(""):"";
   const address=[r.direccion_texto,r.colonia,r.municipio,r.departamento].filter(Boolean).join(", ");
   const tracking=trackingByOrder.get(String(r.order_id)),trackingActive=tracking?.status==="active"&&new Date(tracking.expires_at).getTime()>Date.now();
   const trackingButton=r.assignment_status==="picked_up"&&r.order_status==="en_camino"?(trackingActive&&orderTrackingWatches.has(String(r.order_id))?'<span class="courier-tracking-active">● Ubicación compartida</span><button type="button" class="btn btn-outline" data-stop-delivery-tracking="'+esc(r.order_id)+'">Dejar de compartir</button>':'<button type="button" class="btn btn-outline" data-start-delivery-tracking="'+esc(r.order_id)+'">'+(trackingActive?"Reanudar ubicación":"Compartir ubicación")+"</button>"):"";
   return '<article class="order-card seller-order-card"><div class="seller-order-top"><b>Entrega '+esc(String(r.order_id).slice(0,8))+'</b><span class="status">'+esc(labels[r.assignment_status]||r.assignment_status)+'</span></div><div class="seller-order-section"><b>Cliente</b><span>'+esc(r.nombre_receptor||"Sin nombre")+'</span>'+(r.telefono_receptor?'<a href="tel:'+esc(r.telefono_receptor)+'">'+esc(r.telefono_receptor)+'</a>':"")+'<span>'+esc(address||"Dirección no disponible")+'</span>'+(r.referencias?'<span>Referencia: '+esc(r.referencias)+'</span>':"")+'</div><div class="seller-order-section"><b>Productos</b><ul>'+items+'</ul></div>'+(r.notas_comprador?'<div class="seller-order-note"><b>Indicaciones</b><p>'+esc(r.notas_comprador)+'</p></div>':"")+(r.assignment_status==="accepted"&&r.order_status!=="en_camino"?'<small>Esperando que el negocio marque el pedido como “En camino”.</small>':"")+(r.assignment_notes?'<div class="seller-order-note"><b>Notas del reparto</b><p>'+esc(r.assignment_notes)+'</p></div>':"")+'<small class="seller-order-date">Asignado: '+esc(new Date(r.assigned_at).toLocaleString("es-SV"))+'</small><div class="business-shortcuts">'+buttons+trackingButton+'</div></article>';
  }).join("");
  $("#courierRefresh")?.addEventListener("click",render);
  host.querySelectorAll("[data-start-delivery-tracking]").forEach(button=>button.addEventListener("click",()=>beginOrderLocationTracking(button.dataset.startDeliveryTracking,"delivery",button,()=>render())));
  host.querySelectorAll("[data-stop-delivery-tracking]").forEach(button=>button.addEventListener("click",()=>endOrderLocationTracking(button.dataset.stopDeliveryTracking,"delivery",button,()=>render())));
  host.querySelectorAll("[data-courier-status]").forEach(button=>button.addEventListener("click",async()=>{
   const next=button.dataset.courierStatus;
   let note=null;
   if(next==="incident"){note=prompt("Describe brevemente la incidencia:");if(note===null)return;if(!note.trim()){notify("Debes describir la incidencia.");return}}
   button.disabled=true;
   const {error}=await db.rpc("cercasv_update_delivery_assignment",{p_assignment_id:button.dataset.assignment,p_new_status:next,p_notes:note});
   if(error){notify(error.message||"No se pudo actualizar el reparto.");button.disabled=false;return}
   if(next==="delivered"){const assignment=await db.from("delivery_assignments").select("order_id").eq("id",button.dataset.assignment).maybeSingle();stopOrderLocationWatch(assignment.data?.order_id)}
   notify(({accepted:"Reparto aceptado",picked_up:"Recogida confirmada",delivered:"Entrega completada",incident:"Incidencia registrada"})[next]);
   await render();
  }));
 };
 await render();
}

function persistWorkspaceState(){saveStoredJSON(WORKSPACE_STATE_KEY,{workspace:activeWorkspace,tab:activeWorkspaceTab,businessSection:activeBusinessSection,updatedAt:Date.now()})}
function workspaceAllowed(workspace){
 if(!user)return workspace==="comprador";
 if(workspace==="comprador")return hasRole("comprador")||hasRole("admin")||hasRole("vendedor")||hasRole("repartidor");
 if(workspace==="vendedor")return hasRole("vendedor")||hasRole("admin");
 if(workspace==="repartidor")return hasRole("repartidor")||hasRole("admin");
 if(workspace==="admin")return hasRole("admin");
 return false;
}
function defaultWorkspaceForUser(){if(hasRole("admin"))return"admin";if(hasRole("vendedor"))return"vendedor";if(hasRole("repartidor"))return"repartidor";return"comprador"}
async function restoreSavedWorkspace(){
 if(!workspaceRestorePending||!profileLoaded)return;
 workspaceRestorePending=false;
 if(!user){activeWorkspace="comprador";activeWorkspaceTab="inicio";activeBusinessSection="inicio";showPage("home");renderWorkspaceNav();persistWorkspaceState();return}
 if(!workspaceAllowed(activeWorkspace)){activeWorkspace=defaultWorkspaceForUser();activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0]}
 if(!WORKSPACE_TABS[activeWorkspace]?.includes(activeWorkspaceTab))activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0];
 if(activeWorkspace==="vendedor"){activeBusinessSection=allowedBusinessSection(savedWorkspaceState.businessSection||activeWorkspaceTab);activeWorkspaceTab=activeBusinessSection;showPage("business");renderWorkspaceNav()}
 else if(activeWorkspace==="admin"){renderWorkspaceNav();if(activeWorkspaceTab==="cuenta")showPage("account");else{const tab={negocios:"shops",productos:"products",pedidos:"orders",usuarios:"users"}[activeWorkspaceTab]||"shops";await adminPanel(tab)}}
 else if(activeWorkspace==="repartidor"){renderWorkspaceNav();if(activeWorkspaceTab==="cuenta")showPage("account");else await courierPanel()}
 else{renderWorkspaceNav();if(activeWorkspaceTab==="pedidos")showPage("orders");else if(activeWorkspaceTab==="cuenta")showPage("account");else showPage("home")}
 persistWorkspaceState();
}
function workspaceSelector(){
 if(!user){authModal();return}
 const spaces=[
  ...(hasRole("comprador")?[{role:"comprador",title:"Comprar",description:"Explora negocios, gestiona tus pedidos y favoritos.",icon:"🛍️",action:()=>{activeWorkspace="comprador";activeWorkspaceTab="inicio";showPage("home");renderWorkspaceNav()}}]:[]),
  ...(hasRole("vendedor")?[{role:"vendedor",title:"Mi negocio",description:"Productos, inventario, pedidos y ventas.",icon:"🏪",action:()=>{activeWorkspace="vendedor";activeWorkspaceTab="inicio";activeBusinessSection="inicio";showPage("business");renderWorkspaceNav()}}]:[]),
  ...(hasRole("repartidor")?[{role:"repartidor",title:"Mis repartos",description:"Acepta entregas, confirma recogidas y reporta incidencias.",icon:"🚚",action:()=>{activeWorkspace="repartidor";activeWorkspaceTab="repartos";courierPanel();renderWorkspaceNav()}}]:[]),
  ...(hasRole("admin")?[{role:"admin",title:"Administración",description:"Usuarios, negocios, catálogo y operaciones de CercaSV.",icon:"⚙️",action:()=>{activeWorkspace="admin";activeWorkspaceTab="negocios";adminPanel("shops");renderWorkspaceNav()}}]:[])
 ];
 modal("Tus espacios CercaSV",'<div class="workspace-selector"><p class="workspace-intro">Elige el espacio al que quieres entrar. Solo aparecen los accesos autorizados para tu cuenta.</p><div class="workspace-grid">'+spaces.map(x=>'<button type="button" class="workspace-card" data-workspace="'+x.role+'"><span class="workspace-icon">'+x.icon+'</span><span class="workspace-copy"><b>'+x.title+'</b><small>'+x.description+'</small></span><span class="workspace-arrow">›</span></button>').join("")+'</div><p class="workspace-footnote">Una sola cuenta, varios espacios. Tus permisos no cambian al seleccionar una opción.</p></div>',{fullScreen:false});
 const screen=$("#modal .modal-content");
 screen?.querySelectorAll("[data-workspace]").forEach(button=>button.addEventListener("click",()=>{const target=spaces.find(x=>x.role===button.dataset.workspace);if(target){$("#closeModal")?.click();target.action();persistWorkspaceState()}}));
}
async function openBusinessSection(section){
 const allowed=["inicio","productos","pedidos","inventario","rendimiento"];
 activeBusinessSection=allowed.includes(section)?section:"inicio";
 activeWorkspace="vendedor";activeWorkspaceTab=activeBusinessSection;renderWorkspaceNav();showPage("business");persistWorkspaceState();
}
function allowedBusinessSection(section){return ["inicio","productos","pedidos","inventario","rendimiento"].includes(section)?section:"inicio"}
function organizeBusinessWorkspace(root,shop,list,sales,pending,permissions){
 const selector=root.querySelector(".business-switcher-label"),hero=root.querySelector(".business-store-hero");
 const summaryHeading=root.querySelector(".business-section-heading:not(.business-products-heading)");
 const metrics=root.querySelector(".business-metrics-enhanced"),shortcuts=root.querySelector(".business-shortcuts-enhanced");
 const productsHeading=root.querySelector(".business-products-heading"),productList=root.querySelector(".business-product-list");
 if(!shortcuts||!hero||!metrics)return;
 const makePanel=(key,title,description)=>{
  const panel=document.createElement("section");panel.className="business-workspace-panel";panel.dataset.businessSection=key;
  panel.innerHTML='<header class="business-panel-heading"><div><span>GESTIÓN DEL NEGOCIO</span><h2>'+esc(title)+'</h2><p>'+esc(description)+'</p></div></header>';return panel;
 };
 const home=makePanel("inicio","Inicio","Resumen operativo y tareas que necesitan atención.");
 const products=makePanel("productos","Productos","Administra el catálogo, los precios y la publicación.");
 const orders=makePanel("pedidos","Pedidos","Atiende las compras y actualiza su estado.");
 const inventory=makePanel("inventario","Inventario","Controla existencias, compras y movimientos.");
 const performance=makePanel("rendimiento","Rendimiento","Consulta las ventas y el comportamiento de tu tienda.");
 home.prepend(hero);if(summaryHeading)home.append(summaryHeading);home.append(metrics);
 const orderButton=shortcuts.querySelector("#businessOrders"),purchaseButton=shortcuts.querySelector("#businessInventoryPurchase");
 const movementButton=shortcuts.querySelector("#businessInventoryManual"),historyButton=shortcuts.querySelector("#businessInventoryHistory");
 const addButton=shortcuts.querySelector("#businessAddProduct"),brandButton=shortcuts.querySelector("#businessEditBrandCard");
 const previewButton=shortcuts.querySelector("#businessPreviewCard"),membersButton=shortcuts.querySelector("#businessMembers");
 if(orderButton){const box=document.createElement("div");box.className="business-section-action";box.innerHTML='<div><b>Pedidos por atender</b><small>'+Number(pending)+' pedido(s) requieren seguimiento.</small></div>';box.append(orderButton);orders.append(box);
  const statusLabels={recibido:"Nuevo",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",listo_recoger:"Listo para recoger",recogido:"Recogido",cancelado:"Cancelado",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido"};
  const recent=(sales||[]).slice(0,6);
  orders.insertAdjacentHTML("beforeend",'<div class="business-recent-orders"><h3>Actividad reciente</h3>'+(recent.length?recent.map(o=>'<article><div><b>Pedido #'+esc(String(o.id).slice(0,8))+'</b><small>'+esc(statusLabels[o.estado]||o.estado)+' · '+esc(new Date(o.creado_en).toLocaleString("es-SV",{dateStyle:"short",timeStyle:"short"}))+'</small></div><strong>'+money(o.total)+'</strong></article>').join(""):'<p class="business-section-empty">Todavía no hay pedidos registrados.</p>')+'</div>');
 }else orders.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene acceso a los pedidos de esta tienda.</p>');
 if(purchaseButton||movementButton||historyButton){const actions=document.createElement("div");actions.className="business-shortcuts business-shortcuts-enhanced business-inventory-actions";[purchaseButton,movementButton,historyButton].filter(Boolean).forEach(button=>actions.append(button));inventory.append(actions)}
 else inventory.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene permisos para administrar el inventario.</p>');
 const outOfStock=list.filter(p=>Number(p.stock)<=0).length,inStock=list.filter(p=>Number(p.stock)>0).length;
 inventory.querySelector(".business-panel-heading")?.insertAdjacentHTML("afterend",'<div class="business-inventory-overview"><div><strong>'+list.length+'</strong><span>Productos registrados</span></div><div><strong>'+inStock+'</strong><span>Con existencias</span></div><div><strong>'+outOfStock+'</strong><span>Agotados</span></div></div>');
 const stockRows=[...list].sort((a,b)=>Number(a.stock)-Number(b.stock)).slice(0,8);
 inventory.insertAdjacentHTML("beforeend",'<div class="business-stock-list"><h3>Existencias por producto</h3>'+(stockRows.length?stockRows.map(p=>'<article><div><b>'+esc(p.nombre)+'</b><small>'+esc(unitLabel(p.unidad_medida))+'</small></div><strong class="'+(Number(p.stock)<=0?"is-empty":"")+'">'+formatQuantity(p.stock,p.unidad_medida||"unidad")+'</strong></article>').join(""):'<p class="business-section-empty">No hay productos registrados.</p>')+'</div>');
 if(productsHeading&&productList)products.append(productsHeading,productList);else products.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene permisos para administrar el catálogo.</p>');
 if(permissions.canViewStats)performance.insertAdjacentHTML("beforeend",'<div id="businessPerformanceContent"><div class="business-performance-card"><div class="business-performance-icon">↗</div><div><b>Estadísticas de ventas</b><p>Ventas entregadas, pedidos, ticket promedio y productos más vendidos. Las ventas no equivalen a ganancias.</p></div><button type="button" class="btn btn-primary" id="businessOpenAnalytics">Cargar rendimiento</button></div></div>');
 else performance.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene acceso a las estadísticas.</p>');
 const homeActions=document.createElement("div");homeActions.className="business-shortcuts business-shortcuts-enhanced";
 [addButton,brandButton,previewButton,membersButton].filter(Boolean).forEach(button=>homeActions.append(button));
 if(homeActions.children.length){const heading=document.createElement("div");heading.className="business-section-heading";heading.innerHTML='<div><h2>Accesos rápidos</h2><p>Acciones frecuentes de tu tienda</p></div>';home.append(heading,homeActions)}
 shortcuts.remove();
 [home,products,orders,inventory,performance].forEach(panel=>root.append(panel));
 root.querySelectorAll("[data-business-section]").forEach(panel=>{panel.hidden=panel.dataset.businessSection!==allowedBusinessSection(activeBusinessSection)});
 root.querySelector("#businessOpenAnalytics")?.addEventListener("click",()=>sellerAnalytics(shop,30,root.querySelector("#businessPerformanceContent")));
 if(activeBusinessSection==="rendimiento"&&permissions.canViewStats)sellerAnalytics(shop,30,root.querySelector("#businessPerformanceContent"));
 if(selector)root.prepend(selector);
}
function renderWorkspaceNav(){
 const nav=$("#bottomNav"),desktop=$("#desktopWorkspaceNav");
 if(!nav&&!desktop)return;
 const configs={
  comprador:[
   ["inicio","Inicio","⌂",()=>showPage("home")],
   ["pedidos","Pedidos","▣",()=>showPage("orders")],
   ["cuenta","Mi perfil","♙",()=>showPage("account")],
  ],
  vendedor:[
   ["inicio","Inicio","⌂",()=>openBusinessSection("inicio")],
   ["productos","Productos","▤",()=>openBusinessSection("productos")],
   ["pedidos","Pedidos","▣",()=>openBusinessSection("pedidos")],
   ["inventario","Inventario","▥",()=>openBusinessSection("inventario")],
   ["rendimiento","Rendimiento","▥",()=>openBusinessSection("rendimiento")]
  ],
  repartidor:[
   ["repartos","Mis repartos","🚚",()=>courierPanel()],
   ["cuenta","Cuenta","♙",()=>showPage("account")]
  ],
  admin:[
   ["productos","Productos","▤",()=>adminPanel("products")],
   ["negocios","Negocios","⌂",()=>adminPanel("shops")],
   ["pedidos","Pedidos","▣",()=>adminPanel("orders")],
   ["usuarios","Usuarios","♙",()=>adminPanel("users")],
   ["cuenta","Cuenta","♙",()=>showPage("account")]
  ]
 };
 const config=configs[activeWorkspace]||configs.comprador;
 const renderInto=target=>{
  if(!target)return;
  target.innerHTML=config.map(([key,label,icon])=>'<button type="button" class="bottom-tab '+(key===activeWorkspaceTab?"active":"")+'" data-workspace-tab="'+key+'" aria-label="'+label+'" aria-current="'+(key===activeWorkspaceTab?"page":"false")+'"><span class="bottom-tab-icon" aria-hidden="true">'+icon+'</span><span>'+label+'</span></button>').join("")+(target===desktop?'<button type="button" class="desktop-workspace-switch" id="desktopWorkspaceSwitch">Cambiar espacio</button>':"");
  target.querySelectorAll("[data-workspace-tab]").forEach(button=>{
   const item=config.find(x=>x[0]===button.dataset.workspaceTab);if(!item)return;
   button.addEventListener("click",async()=>{activeWorkspaceTab=item[0];renderWorkspaceNav();$("#modal")?.remove();document.body.classList.remove("modal-open");try{await item[3]();persistWorkspaceState()}catch(error){console.error("Workspace navigation:",error);notify("No se pudo abrir esta sección. Inténtalo de nuevo.")}});
  });
  target.dataset.workspace=activeWorkspace;
 };
 renderInto(nav);renderInto(desktop);
 if(desktop){desktop.hidden=!user;$("#desktopWorkspaceSwitch")?.addEventListener("click",workspaceSelector)}
}
function updateNav(){
 const login=$("#loginBtn");if(login){login.hidden=false;login.textContent=user?"Mi perfil":"Ingresar";login.onclick=()=>user?accountMenu():authModal("login")}
 const seller=$("#sellerBtn");
 if(seller){
  const label=user?(hasRole("admin")||hasRole("vendedor")||hasRole("repartidor")?"Mis espacios":"Mi negocio"):"Vender";
  seller.innerHTML='<svg class="cs-icon" aria-hidden="true"><use href="#cs-store"/></svg><span class="action-label">'+label+'</span>';
  seller.title=user?"Abrir los espacios autorizados de tu cuenta":"Crear una cuenta para vender";
  seller.hidden=false;
  seller.onclick=async()=>{
   if(!user){authModal("registro");return}
   if(!profileLoaded){try{await refreshAuth()}catch(error){console.error("Seller access verification:",error);notify("No se pudieron verificar tus permisos. Intenta nuevamente.");return}}
   if(!user){authModal("login");return}
   if(hasRole("admin")||hasRole("vendedor")||hasRole("repartidor"))workspaceSelector();
   else sellerPanel();
  };
 }
 const cartButton=$("#cartBtn");if(cartButton)cartButton.onclick=cartModal;
 if(profileLoaded&&user&&!workspaceAllowed(activeWorkspace)){activeWorkspace=defaultWorkspaceForUser();activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0];persistWorkspaceState()}
 if(profileLoaded&&!user){activeWorkspace="comprador";activeWorkspaceTab="inicio";activeBusinessSection="inicio";persistWorkspaceState()}
 renderWorkspaceNav();
 updateNotificationBadge();saveCart();
}
function passwordRecoveryRequestModal(){
 modal("Solicitar recuperación de cuenta",'<form id="passwordRecoveryRequestForm" class="form-grid"><p>Escribe el correo asociado a tu cuenta. Administración revisará la solicitud y verificará tu identidad.</p><label>Correo electrónico<input name="email" type="email" required maxlength="254"></label><p id="passwordRecoveryRequestMessage" role="status" aria-live="polite"></p><button class="btn btn-primary" type="submit">Enviar solicitud</button><button class="btn btn-outline" type="button" id="backToLoginFromRecovery">Volver a ingresar</button></form>');
 $("#backToLoginFromRecovery")?.addEventListener("click",()=>authModal("login"));
 $("#passwordRecoveryRequestForm")?.addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),message=$("#passwordRecoveryRequestMessage"),email=String(new FormData(form).get("email")||"").trim().toLowerCase();if(!email||button.disabled)return;button.disabled=true;button.textContent="Enviando…";const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"create_request",email}});if(error||!data?.success){message.textContent=data?.error||error?.message||"No se pudo registrar la solicitud.";button.disabled=false;button.textContent="Reintentar";return}form.innerHTML='<div class="recovery-request-success"><h3>Solicitud recibida</h3><p>Si los datos corresponden a una cuenta, administración podrá revisar la solicitud.</p><button class="btn btn-primary" type="button" id="recoveryRequestDone">Entendido</button></div>';$("#recoveryRequestDone")?.addEventListener("click",()=>authModal("login"))});
}
function authModal(mode="login"){modal(mode==="registro"?"Crear cuenta CercaSV":"Ingresar a CercaSV",'<form id="authForm" class="form-grid"><label>Correo<input name="email" type="email" required autocomplete="email"></label><label>Contraseña<input name="password" type="password" minlength="6" required autocomplete="'+(mode==="registro"?"new-password":"current-password")+'"></label>'+(mode==="registro"?'<label>Nombre completo<input name="nombre" required></label>':'')+'<button class="btn btn-primary" type="submit">'+(mode==="registro"?"Crear cuenta":"Ingresar")+'</button><button class="btn btn-outline" type="button" id="switchAuth">'+(mode==="registro"?"Ya tengo cuenta":"Crear cuenta")+'</button>'+(mode==="login"?'<button class="btn btn-outline" type="button" id="forgotPassword">Olvidé mi contraseña</button>':'')+'</form>');
if($("#switchAuth"))$("#switchAuth").onclick=()=>authModal(mode==="registro"?"login":"registro");if(mode==="login")$("#forgotPassword")?.addEventListener("click",passwordRecoveryRequestModal);$("#authForm").onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');if(button.disabled)return;const fd=new FormData(form),email=String(fd.get("email")||"").trim().toLowerCase(),password=String(fd.get("password")||"");button.disabled=true;button.textContent=mode==="registro"?"Creando cuenta…":"Ingresando…";try{let result;if(mode==="registro"){result=await db.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+window.location.pathname,data:{nombre_completo:String(fd.get("nombre")||"").trim(),rol:"comprador"}}})}else{result=await db.auth.signInWithPassword({email,password})}if(result.error){const code=result.error.code||"",message=result.error.message||"";if(code==="over_email_send_rate_limit"||message.toLowerCase().includes("email rate limit"))notify("Se alcanzó el límite de correos de confirmación. Espera antes de volver a intentarlo o configura SMTP.");else if(code==="invalid_credentials"||message.toLowerCase().includes("invalid login credentials"))notify("Correo o contraseña incorrectos. Revisa los datos o utiliza «Olvidé mi contraseña».");else notify(message);return}if(mode==="registro"&&result.data.user&&Array.isArray(result.data.user.identities)&&result.data.user.identities.length===0){notify("Ese correo ya está registrado. Inicia sesión o recupera la contraseña.");return}if(mode==="registro"&&!result.data.session){$("#modal").remove();confirmationModal(email);return}if(mode==="login"&&result.data.user&&!result.data.user.email_confirmed_at){await db.auth.signOut();user=null;profile=null;updateNav();$("#modal").remove();confirmationModal(email);notify("Confirma tu correo antes de iniciar sesión.");return}$("#modal").remove();await refreshAuth();notify(mode==="registro"?"Cuenta creada. Si te pide confirmar correo, revisa tu bandeja.":"Sesión iniciada");if(hasRole("vendedor"))sellerPanel()}catch(error){console.error("Authentication:",error);notify("No se pudo completar la operación. Comprueba tu conexión e inténtalo más tarde.")}finally{if(button.isConnected){button.disabled=false;button.textContent=mode==="registro"?"Crear cuenta":"Ingresar"}}}}
function confirmationModal(email){
modal("Confirma tu correo",'<p>Te enviamos un enlace de confirmación a <b>'+esc(email)+'</b>. Abre ese enlace para activar tu cuenta.</p><button class="btn btn-primary" id="resendConfirmation">Reenviar correo</button><button class="btn btn-outline" id="backToLogin">Volver a ingresar</button>');
if($("#resendConfirmation"))$("#resendConfirmation").onclick=async()=>{const {error}=await db.auth.resend({type:"signup",email,options:{emailRedirectTo:window.location.origin+window.location.pathname}});if(error)notify(error.message);else notify("Si el correo puede reenviarse, recibirás un nuevo enlace.");};
if($("#backToLogin"))$("#backToLogin").onclick=()=>authModal("login");
}
async function handlePasswordRecovery(){const hash=new URLSearchParams(window.location.hash.slice(1));const query=new URLSearchParams(window.location.search);if(hash.get("error")||query.get("error")){const message=hash.get("error_description")||query.get("error_description")||"El enlace no es válido o expiró.";modal("Enlace de recuperación",'<p>'+esc(message.replace(/\+/g," "))+'</p>'+ '<button class="btn btn-primary" id="retryRecovery">Solicitar otro enlace</button>');if($("#retryRecovery"))$("#retryRecovery").onclick=()=>{history.replaceState(null,"",window.location.pathname);authModal("login")};return}if(hash.get("type")!=="recovery")return;const {data,error}=await db.auth.getSession();if(error||!data.session){modal("Enlace de recuperación",'<p>La sesión de recuperación no está activa. Solicita un enlace nuevo e intenta de nuevo.</p><button class="btn btn-primary" id="retryRecovery">Solicitar otro enlace</button>');if($("#retryRecovery"))$("#retryRecovery").onclick=()=>{history.replaceState(null,"",window.location.pathname);authModal("login")};return}modal("Crear nueva contraseña",'<form id="newPasswordForm" class="form-grid"><label>Nueva contraseña<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><button class="btn btn-primary">Guardar contraseña</button></form>');$("#newPasswordForm").onsubmit=async e=>{e.preventDefault();const password=new FormData(e.target).get("password");const btn=e.target.querySelector("button");btn.disabled=true;const {error}=await db.auth.updateUser({password});if(error){notify(error.message);btn.disabled=false;return}await db.auth.signOut();user=null;profile=null;updateNav();history.replaceState(null,"",window.location.pathname+window.location.search);$("#modal").remove();notify("Contraseña actualizada. Ingresa con tu nueva contraseña.")}}
function accountMenu(){showPage("account")}
async function adminPanel(initialTab="shops"){
 if(!user||!hasRole("admin")){notify("Acceso exclusivo de administrador.");return}
 modal("Administración CercaSV",'<div class="admin-loading">Cargando usuarios, negocios, productos, pedidos y cuentas…</div>',{fullScreen:true});
 const [usersResult,shopsResult,productsResult,ordersResult,accountsResult]=await Promise.all([
  db.from("perfiles").select("id,nombre_completo,correo,rol,roles,creado_en").order("creado_en",{ascending:false}),
  db.from("negocios").select("id,nombre,descripcion,municipio,departamento,estado,propietario_id,creado_en").order("creado_en",{ascending:false}),
  db.from("productos").select("id,nombre,precio,stock,activo,negocio_id").order("creado_en",{ascending:false}),
  db.from("pedidos").select("id,estado,total,subtotal,costo_envio,comprador_id,negocio_id,municipio,departamento,nombre_receptor,creado_en").order("creado_en",{ascending:false}).limit(100),
  db.from("cuentas_estado").select("usuario_id,ultima_actividad,estado,suspendida_en,eliminacion_programada_en")
 ]);
 const failure=[usersResult,shopsResult,productsResult,ordersResult,accountsResult].find(x=>x.error);
 if(failure){
  const message=String(failure.error.message||"Error desconocido");
  const content=$("#modal .modal-content");
  if(content)content.innerHTML='<div class="empty-products"><h3>No se pudo cargar la administración</h3><p>Ocurrió un problema al consultar los datos. No se modificó ninguna cuenta ni negocio.</p><small>Detalle: '+esc(message)+'</small><button type="button" class="btn btn-outline" id="retryAdminPanel">Reintentar</button></div>';
  $("#retryAdminPanel")?.addEventListener("click",()=>adminPanel(initialTab));
  notify("No se pudo cargar el panel de administración.");return
 }
 const {data:recoveryData,error:recoveryLoadError}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"list_requests"}});
 if(recoveryLoadError)console.error("Password recovery requests:",recoveryLoadError);
 const recoveryRequests=recoveryData?.requests||[];const {data:riderApps,error:riderAppsError}=await db.from("rider_applications").select("*").order("created_at",{ascending:false}).limit(100);if(riderAppsError)console.warn("Rider applications:",riderAppsError);
 const users=usersResult.data||[],shops=shopsResult.data||[],items=productsResult.data||[],orders=ordersResult.data||[],accounts=accountsResult.data||[];
 const byId=new Map(users.map(x=>[String(x.id),x])),shopById=new Map(shops.map(x=>[String(x.id),x])),accountById=new Map(accounts.map(x=>[String(x.usuario_id),x]));
 const roleLabel=p=>(Array.isArray(p.roles)&&p.roles.length?p.roles:[p.rol||"comprador"]).map(x=>({admin:"Administrador",vendedor:"Vendedor",comprador:"Comprador",repartidor:"Repartidor"}[x]||x)).join(" · ");
 const statusLabel=x=>({pendiente:"Pendiente",aprobado:"Aprobado",rechazado:"Rechazado",recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",cancelado:"Cancelado"}[x]||x||"—");
 const fmtDate=x=>x?new Date(x).toLocaleDateString("es-SV",{day:"2-digit",month:"short",year:"numeric"}):"—";
 const daysSince=x=>x?Math.max(0,Math.floor((Date.now()-new Date(x).getTime())/86400000)):0;
 const shopHtml=shops.map(s=>'<article class="seller-product admin-row"><div><b>'+esc(s.nombre)+'</b><p>'+esc([s.municipio,s.departamento].filter(Boolean).join(", "))+' · '+esc(statusLabel(s.estado))+'</p><small>'+esc(byId.get(String(s.propietario_id))?.nombre_completo||"Propietario sin perfil")+' · '+fmtDate(s.creado_en)+'</small></div>'+(s.estado==="pendiente"?'<div class="admin-row-actions"><button class="btn btn-primary" data-approve="'+esc(s.id)+'">Aprobar</button><button class="btn btn-outline" data-reject="'+esc(s.id)+'">Rechazar</button></div>':'')+'</article>').join("");
 const userHtml=users.map(p=>{const owned=shops.filter(s=>String(s.propietario_id)===String(p.id));const bought=orders.filter(o=>String(o.comprador_id)===String(p.id)).length;return '<article class="seller-product admin-row admin-user-row" data-user-search="'+esc([p.nombre_completo,p.correo,roleLabel(p)].join(" ").toLowerCase())+'"><div><b>'+esc(p.nombre_completo||"Usuario sin nombre")+'</b><p>'+esc(p.correo||"Sin correo disponible")+'</p><small>'+esc(roleLabel(p))+' · '+fmtDate(p.creado_en)+'</small></div><div class="admin-user-stats"><span>'+owned.length+' tienda(s)</span><span>'+bought+' pedido(s)</span></div><div class="admin-row-actions">'+(p.correo?'<button type="button" class="btn btn-outline" data-reset-user="'+esc(p.id)+'">Generar contraseña temporal</button>':'<small>Sin correo para recuperación</small>')+'</div></article>'}).join("");
 const accountHtml=users.filter(p=>!hasRoleForProfile(p,"admin")).map(p=>{const a=accountById.get(String(p.id));const days=daysSince(a?.ultima_actividad);const state=a?.estado||"sin_registro";const label=state==="activa"?"Activa":state==="suspendida"?"Suspendida":state==="pendiente_eliminacion"?"Pendiente de eliminación":"Sin actividad registrada";return '<article class="seller-product admin-row admin-account-row"><div><b>'+esc(p.nombre_completo||"Usuario sin nombre")+'</b><p>'+esc(p.correo||"Sin correo disponible")+'</p><small>'+label+' · Última actividad: '+fmtDate(a?.ultima_actividad)+' · '+days+' día(s) sin actividad</small>'+(a?.eliminacion_programada_en?'<small>Eliminación programada: '+fmtDate(a.eliminacion_programada_en)+'</small>':'')+'</div>'+(state==="suspendida"||state==="pendiente_eliminacion"?'<button class="btn btn-outline" data-reactivate-account="'+esc(p.id)+'">Reactivar</button>':'')+'</article>'}).join("");
 const recoveryHtml=recoveryRequests.map(r=>'<article class="seller-product admin-row recovery-request-row"><div><b>'+esc(r.nombre||"Cuenta sin perfil")+'</b><p>'+esc(r.email)+' · '+esc(r.phone||"Sin teléfono registrado")+'</p><small>Solicitud: '+fmtDate(r.created_at)+' · Estado: '+esc(({pending:"Pendiente",rejected:"Rechazada",reset_issued:"Contraseña temporal emitida",completed:"Completada"}[r.status]||r.status))+'</small></div>'+(r.status==="pending"&&r.user_id?'<div class="admin-row-actions"><button type="button" class="btn btn-primary" data-recovery-reset="'+esc(r.id)+'">Verificar y restablecer</button><button type="button" class="btn btn-outline" data-recovery-reject="'+esc(r.id)+'">Rechazar</button></div>':r.status==="pending"&&!r.user_id?'<small>No existe un perfil asociado a este correo.</small>':"")+'</article>').join("");
 const productHtml=items.map(p=>'<article class="seller-product admin-row"><div><b>'+esc(p.nombre)+'</b><p>'+money(p.precio)+' · Stock '+Number(p.stock||0)+' · '+(p.activo?"Publicado":"Pausado")+'</p><small>'+esc(shopById.get(String(p.negocio_id))?.nombre||"Negocio no disponible")+'</small></div></article>').join("");
 const orderHtml=orders.map(o=>{const buyer=byId.get(String(o.comprador_id)),shop=shopById.get(String(o.negocio_id));return '<article class="seller-product admin-row"><div><b>Pedido #'+esc(String(o.id).slice(0,8).toUpperCase())+' · '+money(o.total)+'</b><p>'+esc(buyer?.nombre_completo||o.nombre_receptor||"Comprador")+' → '+esc(shop?.nombre||"Negocio")+'</p><small>'+esc(statusLabel(o.estado))+' · '+esc([o.municipio,o.departamento].filter(Boolean).join(", "))+' · '+fmtDate(o.creado_en)+'</small></div></article>'}).join("");
 const content='<div class="admin-dashboard"><div class="business-metrics business-metrics-enhanced admin-metrics"><div><strong>'+users.length+'</strong><small>Usuarios</small></div><div><strong>'+shops.filter(x=>x.estado==="pendiente").length+'</strong><small>Solicitudes pendientes</small></div><div><strong>'+items.length+'</strong><small>Productos</small></div><div><strong>'+orders.length+'</strong><small>Pedidos recientes</small></div></div><div class="admin-tabs" role="tablist"><button type="button" class="active" data-admin-tab="shops">Negocios ('+shops.length+')</button><button type="button" data-admin-tab="users">Usuarios ('+users.length+')</button><button type="button" data-admin-tab="products">Productos ('+items.length+')</button><button type="button" data-admin-tab="orders">Pedidos ('+orders.length+')</button><button type="button" data-admin-tab="qa">Entorno QA</button><button type="button" data-admin-tab="accounts">Cuentas ('+accounts.length+')</button><button type="button" data-admin-tab="riders">Repartidores (' + (riderApps||[]).filter(x=>['pending','in_review'].includes(x.status)).length + ')</button><button type="button" data-admin-tab="recovery">Recuperaciones ('+recoveryRequests.filter(x=>x.status==="pending").length+')</button></div><div id="adminTabContent"><section data-admin-panel="shops"><h3>Solicitudes y negocios</h3>'+(shopHtml||'<p>No hay negocios registrados.</p>')+'</section><section data-admin-panel="users" hidden><h3>Usuarios registrados</h3><input id="adminUserSearch" type="search" placeholder="Buscar por nombre, correo o rol"><div id="adminUsersList">'+(userHtml||'<p>No hay usuarios.</p>')+'</div></section><section data-admin-panel="products" hidden><h3>Catálogo completo</h3>'+(productHtml||'<p>No hay productos.</p>')+'</section><section data-admin-panel="orders" hidden><h3>Pedidos recientes</h3><p>Se muestran los últimos '+orders.length+' pedidos.</p>'+(orderHtml||'<p>Aún no hay pedidos.</p>')+'</section><section data-admin-panel="accounts" hidden><h3>Control de inactividad</h3><p>Política definida: suspender a los 30 días y programar eliminación a los 45 días. Las cuentas de administrador quedan excluidas.</p><p>El procesamiento automático todavía está pendiente de activar; aquí puedes revisar actividad y reactivar cuentas suspendidas.</p>'+(accountHtml||'<p>No hay cuentas registradas para seguimiento.</p>')+'</section><section data-admin-panel="riders" hidden><h3>Solicitudes de repartidores</h3><p>Verifica identidad, licencia y documentación antes de aprobar.</p><div id="adminRiderApplications"></div></section><section data-admin-panel="recovery" hidden><h3>Solicitudes de recuperación</h3><p>Verifica la identidad con el teléfono que ya consta en la cuenta o mediante verificación presencial. No uses un número proporcionado en la propia solicitud.</p><div id="adminRecoveryList"></div></section><section data-admin-panel="qa" hidden><h3>Cuentas temporales de prueba</h3><p>Genera las ocho identidades QA. Se crean con correo confirmado y contraseña aleatoria porque example.com no recibe mensajes.</p><p><strong>Importante:</strong> guarda las contraseñas que aparezcan. No se podrán recuperar por email.</p><button type="button" class="btn btn-primary" id="provisionQaUsers">Crear cuentas QA</button><div id="qaProvisionResult" aria-live="polite"></div></section></div></div>';
 const root=$("#modal .modal-content");if(!root)return;root.innerHTML=content;
 const riderHost=$("#adminRiderApplications");if(riderHost){riderHost.innerHTML=(riderApps||[]).length?(riderApps||[]).map(r=>'<article class="seller-product admin-row rider-admin-row"><div><b>'+esc(r.full_name)+'</b><p>'+esc(r.dui)+' · '+esc(r.phone)+' · '+esc(r.vehicle_brand+' '+r.vehicle_model)+' · '+esc(r.vehicle_plate)+'</p><small>'+esc(r.residence_zone)+' · '+esc(({pending:"Pendiente",in_review:"En revisión",approved:"Aprobada",rejected:"Rechazada",suspended:"Suspendida"}[r.status]||r.status))+'</small>'+(r.admin_notes?'<small>'+esc(r.admin_notes)+'</small>':'')+'</div><div class="admin-row-actions"><button class="btn btn-outline" data-rider-docs="'+esc(r.id)+'">Ver documentos</button>'+(['pending','in_review'].includes(r.status)?'<button class="btn btn-outline" data-rider-action="in_review" data-rider-id="'+esc(r.id)+'">En revisión</button><button class="btn btn-primary" data-rider-action="approved" data-rider-id="'+esc(r.id)+'">Aprobar</button><button class="btn btn-outline" data-rider-action="rejected" data-rider-id="'+esc(r.id)+'">Rechazar</button>':'')+(r.status==="approved"?'<button class="btn btn-outline" data-rider-action="suspended" data-rider-id="'+esc(r.id)+'">Suspender</button>':'')+'</div></article>').join(""):'<p>No hay solicitudes.</p>';}root.querySelectorAll("[data-rider-docs]").forEach(b=>b.onclick=async()=>{const r=(riderApps||[]).find(x=>x.id===b.dataset.riderDocs);if(!r)return;const links=[];for(const [key,path] of Object.entries(r.document_paths||{})){const {data,error}=await db.storage.from("rider-documents").createSignedUrl(path,300);if(!error)links.push('<a class="btn btn-outline" target="_blank" rel="noopener" href="'+esc(data.signedUrl)+'">'+esc(({dui_front:"DUI frente",dui_back:"DUI reverso",license_file:"Licencia",vehicle_card:"Tarjeta de circulación"}[key]||key))+'</a>');else notify("No se pudo abrir un documento.")}modal("Documentos · "+r.full_name,'<div class="rider-document-links">'+links.join("")+'</div>')});root.querySelectorAll("[data-rider-action]").forEach(b=>b.onclick=async()=>{const decision=b.dataset.riderAction,note=(decision==="rejected"||decision==="suspended")?prompt("Observaciones para el solicitante:"):"";if((decision==="rejected"||decision==="suspended")&&note===null)return;b.disabled=true;const {error}=await db.rpc("cercasv_review_rider_application",{p_application_id:b.dataset.riderId,p_decision:decision,p_admin_notes:note||null});if(error){notify("No se pudo actualizar: "+error.message);b.disabled=false;return}notify(({in_review:"Solicitud en revisión",approved:"Repartidor aprobado",rejected:"Solicitud rechazada",suspended:"Acceso suspendido"})[decision]);adminPanel("riders")});const recoveryHost=$("#adminRecoveryList");if(recoveryHost)recoveryHost.innerHTML=recoveryHtml||"<p>No hay solicitudes de recuperación.</p>";
 root.querySelectorAll("[data-admin-tab]").forEach(btn=>btn.onclick=()=>{root.querySelectorAll("[data-admin-tab]").forEach(x=>x.classList.toggle("active",x===btn));root.querySelectorAll("[data-admin-panel]").forEach(x=>x.hidden=x.dataset.adminPanel!==btn.dataset.adminTab);if(["shops","users","products","orders"].includes(btn.dataset.adminTab)){activeWorkspace="admin";activeWorkspaceTab=({shops:"negocios",users:"usuarios",products:"productos",orders:"pedidos"})[btn.dataset.adminTab];persistWorkspaceState();renderWorkspaceNav()}});
 if(initialTab!=="shops")root.querySelector('[data-admin-tab="'+initialTab+'"]')?.click();
 $("#adminUserSearch")?.addEventListener("input",e=>{const q=e.target.value.trim().toLowerCase();root.querySelectorAll("[data-user-search]").forEach(row=>row.hidden=!row.dataset.userSearch.includes(q))});
 root.querySelectorAll("[data-reset-user]").forEach(button=>button.onclick=async()=>{
 if(!user||!hasRole("admin")){notify("Acceso exclusivo de administrador.");return}
 const target=users.find(p=>String(p.id)===String(button.dataset.resetUser));
 if(!target?.correo){notify("Esta cuenta no tiene un correo disponible.");return}
 if(!confirm("Generar una contraseña temporal para "+target.correo+"? La contraseña actual dejará de funcionar."))return;
 button.disabled=true;button.textContent="Generando…";
 const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"reset_password",user_id:target.id}});
 if(error||!data?.success){notify("No se pudo restablecer la contraseña: "+(data?.error||error?.message||"Error desconocido"));button.disabled=false;button.textContent="Reintentar";return}
 const output=document.createElement("div");output.className="admin-reset-result";
 const title=document.createElement("strong");title.textContent="Contraseña temporal generada";
 const note=document.createElement("p");note.textContent="Entrégala al usuario por un canal privado. Esta contraseña se muestra una sola vez.";
 const value=document.createElement("code");value.textContent=data.temporary_password;
 const copy=document.createElement("button");copy.type="button";copy.className="btn btn-primary";copy.textContent="Copiar contraseña";
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(data.temporary_password);copy.textContent="Copiada"}catch{notify("No se pudo copiar automáticamente. Selecciona la contraseña.")}};
 output.append(title,note,value,copy);button.closest(".admin-user-row")?.append(output);button.textContent="Contraseña generada";
});
 root.querySelectorAll("[data-recovery-reject]").forEach(button=>button.onclick=async()=>{
 if(!confirm("¿Rechazar esta solicitud de recuperación?"))return;button.disabled=true;
 const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"reject_request",request_id:button.dataset.recoveryReject}});
 if(error||!data?.success){notify("No se pudo rechazar la solicitud: "+(data?.error||error?.message||"Error"));button.disabled=false;return}
 notify("Solicitud rechazada.");adminPanel("recovery");
});
root.querySelectorAll("[data-recovery-reset]").forEach(button=>button.onclick=async()=>{
 const row=button.closest(".recovery-request-row"),phone=row?.querySelector("p")?.textContent||"";
 if(!confirm("Confirma que verificaste la identidad mediante el teléfono registrado o presencialmente. Datos: "+phone))return;
 const method=prompt("Método: escribe phone_call para llamada al teléfono registrado o in_person para verificación presencial.","phone_call");
 if(!["phone_call","in_person"].includes(String(method||"").trim())){notify("Método de verificación no válido.");return}
 if(method==="phone_call"&&!confirm("¿Confirmas que hablaste con el usuario en el número que ya estaba registrado en su cuenta?"))return;
 button.disabled=true;button.textContent="Restableciendo…";
 const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"reset_request",request_id:button.dataset.recoveryReset,verification_confirmed:true,verification_method:method}});
 if(error||!data?.success){notify("No se pudo restablecer: "+(data?.error||error?.message||"Error"));button.disabled=false;button.textContent="Reintentar";return}
 const output=document.createElement("div");output.className="admin-reset-result";
 const title=document.createElement("strong");title.textContent="Contraseña temporal generada";
 const note=document.createElement("p");note.textContent="Entrégala únicamente al usuario después de verificar su identidad. Se muestra una sola vez y exige cambiarla al iniciar sesión.";
 const value=document.createElement("code");value.textContent=data.temporary_password;
 const copy=document.createElement("button");copy.type="button";copy.className="btn btn-primary";copy.textContent="Copiar contraseña";
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(data.temporary_password);copy.textContent="Copiada"}catch{notify("No se pudo copiar automáticamente. Selecciona la contraseña.")}};
 output.append(title,note,value,copy);row?.append(output);button.remove();notify("Contraseña temporal generada. Entrégala por un canal privado.");
});
root.querySelector("#provisionQaUsers")?.addEventListener("click",async()=>{
  if(!confirm("Crear las ocho cuentas temporales de CercaSV? Se usarán correos example.com que no reciben mensajes."))return;
  const button=root.querySelector("#provisionQaUsers"),output=root.querySelector("#qaProvisionResult");
  button.disabled=true;button.textContent="Creando cuentas…";output.textContent="";
  const {data,error}=await db.functions.invoke("cercasv-qa-provision",{body:{action:"provision_qa_users"}});
  if(error||!data){output.textContent="No se pudieron crear las cuentas: "+(error?.message||"Error desconocido");button.disabled=false;button.textContent="Reintentar";return}
  const rows=(data.accounts||[]).map(x=>({email:x.email,rol:x.purpose,estado:x.status,...(x.password?{contraseña:x.password}:{}),...(x.message?{detalle:x.message}:{})}));
  const pre=document.createElement("pre");pre.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;background:#f3f4f6;border-radius:10px;font-size:13px";pre.textContent=JSON.stringify(rows,null,2);
  output.replaceChildren(pre);const note=document.createElement("p");note.textContent=data.warning||"";output.append(note);
  const clear=document.createElement("button");clear.type="button";clear.className="btn btn-outline";clear.textContent="Ocultar y limpiar contraseñas";clear.onclick=()=>{pre.textContent="Credenciales ocultadas. No se pueden recuperar desde este panel.";clear.remove()};output.append(clear);
  button.textContent="Proceso completado";notify(data.success?"Proceso QA completado. Guarda las contraseñas antes de ocultarlas.":"Proceso parcial: revisa los errores.");
});
 root.querySelectorAll("[data-approve]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.approve,"aprobado"));
 root.querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.reject,"rechazado"));
 root.querySelectorAll("[data-reactivate-account]").forEach(b=>b.onclick=async()=>{if(!confirm("¿Reactivar esta cuenta y reiniciar su periodo de inactividad?"))return;const {error}=await db.from("cuentas_estado").update({estado:"activa",ultima_actividad:new Date().toISOString(),suspendida_en:null,eliminacion_programada_en:null,actualizada_en:new Date().toISOString()}).eq("usuario_id",b.dataset.reactivateAccount);if(error){notify("No se pudo reactivar: "+error.message);return}notify("Cuenta reactivada.");adminPanel()});
}
function hasRoleForProfile(p,role){const target=String(role||'').trim().toLowerCase();return String(p?.rol||'').trim().toLowerCase()===target||(Array.isArray(p?.roles)&&p.roles.some(value=>String(value||'').trim().toLowerCase()===target))}

async function riderApplicationPanel(){if(!user){authModal();return}const {data:rows,error}=await db.from("rider_applications").select("*").eq("user_id",user.id).order("created_at",{ascending:false}).limit(1);if(error){notify("No se pudo consultar tu solicitud: "+error.message);return}const a=rows?.[0];const labels={pending:"Pendiente de revisión",in_review:"En revisión",approved:"Aprobada",rejected:"Necesita correcciones",suspended:"Suspendida"};if(a){renderProfileSubpage("Mi solicitud de repartidor",'<div class="rider-status-card"><div class="rider-status-icon">🚲</div><h3>'+esc(labels[a.status]||a.status)+'</h3><p>'+esc(({pending:"Recibimos tus datos. Administración revisará la información y los documentos.",in_review:"Estamos verificando tu identidad y los documentos.",approved:"Tu acceso de repartidor está habilitado.",rejected:"Tu solicitud requiere correcciones.",suspended:"Tu acceso de repartidor está suspendido."}[a.status]||"Consulta el estado de tu solicitud."))+'</p>'+(a.admin_notes?'<div class="rider-admin-note"><b>Observaciones</b><p>'+esc(a.admin_notes)+'</p></div>':'')+(a.status==="rejected"?'<button class="btn btn-primary" id="riderEditApplication">Corregir solicitud</button>':'')+'</div>',screen=>{screen.querySelector("#riderEditApplication")?.addEventListener("click",()=>riderApplicationForm(a))});return}riderApplicationForm()}
function riderApplicationForm(existing=null){const existingId=existing?.id||null,oldPaths=existing?.document_paths||{},value=(key,fallback="")=>esc(existing?.[key]??fallback),selected=(key,val,def)=>String(existing?.[key]??def)===val?"selected":"",docLabel=key=>oldPaths[key]?"Documento guardado. Selecciona otro archivo solo si deseas reemplazarlo.":"Adjunta este documento.";const html='<div class="rider-application-intro"><p>Completa tus datos para verificar tu identidad y el vehículo. Seguirás siendo comprador mientras revisamos la solicitud.</p><p class="rider-private-note">Tus documentos se almacenan de forma privada. Solo tú y administración podrán consultarlos.</p></div><form id="riderApplicationForm" class="form-grid rider-application-form"><h3>Datos personales</h3><label>Nombre completo<input name="full_name" required maxlength="120" value="'+value("full_name",profile?.nombre_completo||user?.user_metadata?.nombre_completo||"")+'"></label><label>DUI<input name="dui" required pattern="[0-9]{8}-[0-9]" maxlength="10" placeholder="00000000-0" value="'+value("dui")+'"></label><label>Teléfono<input name="phone" required type="tel" maxlength="25" value="'+value("phone",user?.user_metadata?.telefono||"")+'"></label><label>Zona de residencia<input name="residence_zone" required maxlength="160" placeholder="Municipio, colonia o zona" value="'+value("residence_zone")+'"></label><h3>Vehículo</h3><label>Tipo<select name="vehicle_type"><option value="motocicleta" '+selected("vehicle_type","motocicleta","motocicleta")+'>Motocicleta</option></select></label><label>Marca<input name="vehicle_brand" required maxlength="60" value="'+value("vehicle_brand")+'"></label><label>Modelo<input name="vehicle_model" required maxlength="60" value="'+value("vehicle_model")+'"></label><label>Año<input name="vehicle_year" type="number" min="1980" max="'+new Date().getFullYear()+'" value="'+value("vehicle_year")+'"></label><label>Placa<input name="vehicle_plate" required maxlength="20" value="'+value("vehicle_plate")+'"></label><label>Color<input name="vehicle_color" required maxlength="40" value="'+value("vehicle_color")+'"></label><h3>Documentación</h3><label>Número de licencia vigente<input name="license_number" required maxlength="40" value="'+value("license_number")+'"></label><label>DUI frente<small>'+docLabel("dui_front")+'</small><input name="dui_front" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.dui_front?"":"required")+'></label><label>DUI reverso<small>'+docLabel("dui_back")+'</small><input name="dui_back" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.dui_back?"":"required")+'></label><label>Licencia de conducir<small>'+docLabel("license_file")+'</small><input name="license_file" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.license_file?"":"required")+'></label><label>Tarjeta de circulación<small>'+docLabel("vehicle_card")+'</small><input name="vehicle_card" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.vehicle_card?"":"required")+'></label><h3>Disponibilidad y emergencia</h3><label>Contacto de emergencia<input name="emergency_name" required maxlength="120" value="'+value("emergency_name")+'"></label><label>Teléfono de emergencia<input name="emergency_phone" required type="tel" maxlength="25" value="'+value("emergency_phone")+'"></label><label>Disponibilidad<select name="availability"><option value="flexible" '+selected("availability","flexible","flexible")+'>Horario flexible</option><option value="morning" '+selected("availability","morning","flexible")+'>Mañanas</option><option value="afternoon" '+selected("availability","afternoon","flexible")+'>Tardes</option><option value="weekends" '+selected("availability","weekends","flexible")+'>Fines de semana</option></select></label><label class="rider-consent"><input type="checkbox" name="consent" required> Confirmo que la información es verdadera y autorizo su revisión conforme a la política de privacidad.</label><button class="btn btn-primary" id="submitRiderApplication">'+(existingId?"Enviar correcciones":"Enviar solicitud")+'</button></form>';renderProfileSubpage(existingId?"Corregir solicitud de repartidor":"Solicitud para ser repartidor",html,screen=>{const form=screen.querySelector("#riderApplicationForm");form.onsubmit=async e=>{e.preventDefault();const btn=screen.querySelector("#submitRiderApplication"),fd=new FormData(form),keys=["dui_front","dui_back","license_file","vehicle_card"],files={},paths={...oldPaths};for(const key of keys){const file=fd.get(key);if(file instanceof File&&file.size){if(!["image/jpeg","image/png","application/pdf"].includes(file.type)||file.size>10*1024*1024)return notify("Los documentos deben ser JPG, PNG o PDF de máximo 10 MB.");files[key]=file}else if(!paths[key])return notify("Adjunta todos los documentos solicitados.")}const dui=String(fd.get("dui")||"").trim();if(!/^\d{8}-\d$/.test(dui))return notify("El DUI debe tener formato 00000000-0.");btn.disabled=true;btn.textContent="Enviando…";const id=existingId||crypto.randomUUID(),uploaded=[],replaced=[];try{for(const [key,file] of Object.entries(files)){const ext=file.type==="application/pdf"?"pdf":file.type==="image/png"?"png":"jpg",path=user.id+"/"+id+"/"+key+"-"+Date.now()+"-"+crypto.randomUUID()+"."+ext;const {error}=await db.storage.from("rider-documents").upload(path,file,{contentType:file.type,upsert:false});if(error)throw error;uploaded.push(path);if(paths[key])replaced.push(paths[key]);paths[key]=path}const payload={user_id:user.id,full_name:String(fd.get("full_name")).trim(),dui,phone:String(fd.get("phone")).trim(),residence_zone:String(fd.get("residence_zone")).trim(),vehicle_type:String(fd.get("vehicle_type")),vehicle_brand:String(fd.get("vehicle_brand")).trim(),vehicle_model:String(fd.get("vehicle_model")).trim(),vehicle_year:fd.get("vehicle_year")?Number(fd.get("vehicle_year")):null,vehicle_plate:String(fd.get("vehicle_plate")).trim().toUpperCase(),vehicle_color:String(fd.get("vehicle_color")).trim(),license_number:String(fd.get("license_number")).trim(),emergency_name:String(fd.get("emergency_name")).trim(),emergency_phone:String(fd.get("emergency_phone")).trim(),availability:String(fd.get("availability")),document_paths:paths,status:"pending"};const result=existingId?await db.from("rider_applications").update(payload).eq("id",id).eq("user_id",user.id):await db.from("rider_applications").insert(payload);if(result.error)throw result.error;if(replaced.length)await db.storage.from("rider-documents").remove(replaced);notify("Solicitud enviada para revisión.");riderApplicationPanel()}catch(error){if(uploaded.length)await db.storage.from("rider-documents").remove(uploaded);notify("No se pudo enviar la solicitud: "+error.message);btn.disabled=false;btn.textContent=existingId?"Enviar correcciones":"Enviar solicitud"}}});}
function profilePanel(){
 if(!user){authModal();return}
 const name=profile?.nombre_completo||user.user_metadata?.nombre_completo||"",phone=user.user_metadata?.telefono||"";
 renderProfileSubpage("Datos personales",'<form id="profileForm" class="form-grid profile-subpage-form"><div class="profile-form-intro"><b>Información personal</b><small>Mantén tus datos actualizados para facilitar tus compras y entregas.</small></div><label>Nombre completo<input name="nombre" value="'+esc(name)+'" required maxlength="100" autocomplete="name"></label><label>Teléfono de contacto<input name="telefono" type="tel" value="'+esc(phone)+'" maxlength="25" autocomplete="tel" placeholder="Ej. 7000 0000"></label><label>Correo electrónico<input value="'+esc(user.email||"")+'" type="email" disabled></label><p>El correo se mantiene protegido. Para cambiarlo se necesita un proceso de confirmación por correo.</p><button class="btn btn-primary" id="saveProfileBtn">Guardar cambios</button></form>',screen=>{
  const form=screen.querySelector("#profileForm");
  form.onsubmit=async e=>{
   e.preventDefault();const f=new FormData(form),nombre=String(f.get("nombre")||"").trim(),telefono=String(f.get("telefono")||"").trim(),btn=screen.querySelector("#saveProfileBtn");
   if(!nombre){notify("Escribe tu nombre completo.");return}
   btn.disabled=true;btn.textContent="Guardando…";
   const previousName=profile?.nombre_completo||user.user_metadata?.nombre_completo||"";
   try{
    const {data,error}=await db.from("perfiles").update({nombre_completo:nombre}).eq("id",user.id).select("id").maybeSingle();
    if(error)throw error;if(!data)throw new Error("No se encontró tu perfil.");
    const authUpdate=await db.auth.updateUser({data:{nombre_completo:nombre,telefono}});
    if(authUpdate.error){
     const rollback=await db.from("perfiles").update({nombre_completo:previousName}).eq("id",user.id);
     if(rollback.error)throw new Error("No se pudo guardar el teléfono: "+authUpdate.error.message+". Tampoco se pudo restaurar el nombre anterior: "+rollback.error.message);
     throw authUpdate.error;
    }
    profile={...(profile||{}),nombre_completo:nombre};user=authUpdate.data.user||user;updateNav();showPage("account");notify("Datos personales actualizados.")
   }catch(error){notify("No se pudieron guardar los datos: "+(error?.message||"Error de conexión"));btn.disabled=false;btn.textContent="Guardar cambios"}
  };
 });
}
function unitLabel(unit,quantity=1){const key=String(unit||"unidad").trim().toLowerCase();const labels={unidad:["unidad","unidades"],unidades:["unidad","unidades"],libra:["lb","lb"],libras:["lb","lb"],media_libra:["½ lb","½ lb"],manojo:["manojo","manojos"],manojos:["manojo","manojos"],montón:["montón","montones"],montones:["montón","montones"],docena:["docena","docenas"],docenas:["docena","docenas"],paquete:["paquete","paquetes"],paquetes:["paquete","paquetes"],bolsa:["bolsa","bolsas"],bolsas:["bolsa","bolsas"],saco:["saco","sacos"],sacos:["saco","sacos"],jaba:["jaba","javas"],javas:["jaba","javas"],quintal:["quintal","quintales"],quintales:["quintal","quintales"],bandeja:["bandeja","bandejas"],bandejas:["bandeja","bandejas"]};const pair=labels[key];return pair?pair[Number(quantity)===1?0:1]:key.replace(/_/g," ")}function unitStep(p){const unit=String(p?.unidad_medida||p?.unit||"unidad").toLowerCase();return unit==="libra"||unit==="libras"||unit==="media_libra"?0.5:1}
function saleUnitOptions(selected="unidad"){
 const options=[["unidad","Por unidad"],["libra","Por libra (permite medias libras)"],["media_libra","Por media libra"],["manojo","Por manojo"],["montón","Por montón"],["docena","Por docena"],["paquete","Por paquete"],["bolsa","Por bolsa"],["bandeja","Por bandeja"]];
 return options.map(([value,label])=>'<option value="'+value+'" '+(value===selected?"selected":"")+'>'+label+'</option>').join("");
}function formatQuantity(q,unit){const quantity=Number(q)||0;return new Intl.NumberFormat("es-SV",{maximumFractionDigits:3}).format(quantity)+" "+unitLabel(unit,quantity)}function addCart(productOrId,requestedQty=null){
 const p=productOrId&&typeof productOrId==="object"?productOrId:findCachedProduct(productOrId);
 if(!p?.id)return;
 const id=String(p.id),step=unitStep(p),row=cart.find(x=>String(x.id)===id),stock=Number(p.stock)||0;
 if(stock<=0){notify("Este producto está agotado.");return false}
 const current=Number(row?.qty)||0,qty=requestedQty==null?step:Number(requestedQty);
 if(!Number.isFinite(qty)||qty<step||Math.abs(qty/step-Math.round(qty/step))>1e-8){notify("La cantidad no respeta la unidad de venta.");return false}
 if(current+qty>stock+1e-8){notify("Solo hay "+formatQuantity(stock,p.unidad_medida)+" disponibles.");return false}
 if(row){row.qty=Number((current+qty).toFixed(3));row.name=p.nombre;row.price=Number(p.precio);row.stock=stock;row.unit=p.unidad_medida||"unidad";row.image=p.imagen_url||row.image||null;row.business=p.negocios?.nombre||row.business;row.negocio_id=p.negocio_id||p.negocios?.id||row.negocio_id}
 else cart.push({id,qty:Number(qty.toFixed(3)),name:p.nombre,price:Number(p.precio),stock,image:p.imagen_url||null,business:p.negocios?.nombre||"Tienda local",negocio_id:p.negocio_id||p.negocios?.id||null,unit:p.unidad_medida||"unidad"});
 saveCart();notify(formatQuantity(qty,p.unidad_medida)+" agregado(s) al carrito");return true;
}
function cartModal(){
 if(!cart.length){modal("Tu carrito",'<div class="cart-empty-state"><div class="cart-empty-icon">🛍️</div><h3>Tu carrito está esperando</h3><p>Explora las tiendas de CercaSV y agrega los productos que necesitas.</p><button type="button" class="btn btn-primary" id="cartExplore">Explorar tiendas</button></div>');$("#cartExplore")?.addEventListener("click",()=>{const root=$("#modal");root?.remove();document.body.classList.remove("modal-open");showPage("home")});return}
 const groups=new Map();
 cart.forEach(item=>{
  const p=findCachedProduct(item.id),businessId=item.negocio_id||p?.negocio_id||p?.negocios?.id||"unknown:"+(item.business||"Tienda local");
  if(!groups.has(String(businessId)))groups.set(String(businessId),{name:p?.negocios?.nombre||item.business||"Tienda local",items:[]});
  const group=groups.get(String(businessId));
  if(p){item.negocio_id=businessId;item.business=group.name;item.stock=Number(p.stock);item.unit=p.unidad_medida||item.unit;item.image=p.imagen_url||item.image||null}
  group.items.push(item);
 });
 const groupedHtml=[...groups.values()].map(group=>'<section class="cart-store-group" data-cart-store="'+esc(group.items[0]?.negocio_id||"unknown:"+group.name)+'"><header><span>🏪</span><div><b>'+esc(group.name)+'</b><small>'+group.items.length+' producto'+(group.items.length===1?"":"s")+' · Pedido independiente</small></div></header>'+group.items.map(x=>{
  const available=Number(x.stock),limited=Number.isFinite(available)&&available>=0&&Number(x.qty)>available;
  const unavailable=Number.isFinite(available)&&available<=0;
  const image=x.image?'<img src="'+esc(x.image)+'" alt="" loading="lazy" decoding="async">':'<span aria-hidden="true">🛍️</span>';
  return '<div class="cart-row '+(unavailable?'is-unavailable':'')+'" data-cart-item="'+esc(x.id)+'"><div class="cart-product-info"><div class="cart-product-thumb">'+image+'</div><div class="cart-product-copy"><b>'+esc(x.name)+'</b><small>'+money(x.price)+' / '+unitLabel(x.unit)+'</small>'+(unavailable?'<small class="cart-stock-warning">Agotado</small>':limited?'<small class="cart-stock-warning">Disponibles: '+formatQuantity(available,x.unit)+'</small>':'')+'</div></div><div class="cart-row-controls"><button type="button" data-minus="'+esc(x.id)+'" aria-label="Quitar una cantidad">−</button><span data-cart-quantity>'+formatQuantity(x.qty,x.unit)+'</span><button type="button" data-plus="'+esc(x.id)+'" aria-label="Agregar una cantidad" '+(unavailable||limited?'disabled':'')+'>+</button><button type="button" data-remove="'+esc(x.id)+'" aria-label="Eliminar producto">×</button></div><strong class="cart-line-total" data-cart-line-total>'+money(Number(x.price)*Number(x.qty))+'</strong></div>';
 }).join("")+'<div class="cart-store-subtotal"><span>Subtotal de esta tienda</span><b data-cart-store-total>'+money(group.items.reduce((n,x)=>n+Number(x.price)*Number(x.qty),0))+'</b></div></section>').join("");
 const total=cart.reduce((n,x)=>n+Number(x.price)*Number(x.qty),0);
 modal("Tu carrito",'<div class="cart-cart-toolbar"><div class="cart-multi-store-note">Tu carrito reúne productos de '+groups.size+' tienda'+(groups.size===1?"":"s")+'. Cada tienda recibirá un pedido independiente.</div><button type="button" class="cart-clear-button" id="clearCart">Vaciar carrito</button></div><div id="cartRows">'+groupedHtml+'</div><div class="cart-grand-total"><span>Total de productos</span><b data-cart-grand-total>'+money(total)+'</b><small>Los costos de entrega se calculan por tienda al confirmar. El total final se mostrará antes de registrar el pedido.</small></div><button class="btn btn-primary cart-checkout-button" id="checkout">Continuar compra</button>');
 $("#cartRows").querySelectorAll("[data-minus]").forEach(b=>b.onclick=()=>qty(b.dataset.minus,-1));
 $("#cartRows").querySelectorAll("[data-plus]").forEach(b=>b.onclick=()=>qty(b.dataset.plus,1));
 $("#cartRows").querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{cart=cart.filter(x=>String(x.id)!==String(b.dataset.remove));saveCart();cartModal()});
 $("#clearCart")?.addEventListener("click",()=>{if(!confirm("¿Quieres eliminar todos los productos del carrito?"))return;cart=[];saveCart();cartModal()});
 if($("#checkout"))$("#checkout").onclick=()=>user?checkout():authModal();
}
function qty(id,d){
  const index=cart.findIndex(x=>String(x.id)===String(id));if(index<0)return;
  const item=cart[index],step=unitStep({unit:item.unit}),stock=Number(item.stock);
  if(!Number.isFinite(stock)||stock<=0){cart.splice(index,1);saveCart();notify("Este producto ya no está disponible y se retiró del carrito.");cartModal();return}
  const next=Number((Number(item.qty)+d*step).toFixed(3));
  if(next<=0){cart.splice(index,1);saveCart();cartModal();return}
  if(next>stock+1e-8){notify("Solo hay "+formatQuantity(stock,item.unit)+" disponibles.");return}
  item.qty=next;saveCart();
  const row=[...document.querySelectorAll("#cartRows [data-cart-item]")].find(el=>el.dataset.cartItem===String(id));
  if(!row){cartModal();return}
  const quantity=row.querySelector("[data-cart-quantity]"),lineTotal=row.querySelector("[data-cart-line-total]"),plus=row.querySelector("[data-plus]");
  if(quantity)quantity.textContent=formatQuantity(item.qty,item.unit);
  if(lineTotal)lineTotal.textContent=money(Number(item.price)*Number(item.qty));
  if(plus)plus.disabled=item.qty>=stock;
  const businessId=String(item.negocio_id||"unknown:"+(item.business||"Tienda local"));
  const store=[...document.querySelectorAll("#cartRows [data-cart-store]")].find(el=>el.dataset.cartStore===businessId);
  if(store){const subtotal=cart.filter(x=>String(x.negocio_id||"unknown:"+(x.business||"Tienda local"))===businessId).reduce((sum,x)=>sum+Number(x.price)*Number(x.qty),0);const target=store.querySelector("[data-cart-store-total]");if(target)target.textContent=money(subtotal)}
  const grand=document.querySelector("[data-cart-grand-total]");
  if(grand)grand.textContent=money(cart.reduce((sum,x)=>sum+Number(x.price)*Number(x.qty),0));
}
async function addressPanel(){
 if(!user){authModal();return}
 renderProfileSubpage("Mis direcciones",'<div class="profile-addresses"><p class="profile-subpage-lead">Administra los lugares donde recibes tus compras. Puedes guardar varias direcciones y elegir una como predeterminada.</p><div id="addresses" class="profile-address-list"><p class="admin-empty">Cargando direcciones…</p></div><button class="btn btn-primary" id="newAddress">＋ Agregar dirección</button></div>',screen=>{
  const host=screen.querySelector("#addresses");
  const draw=async()=>{
   host.innerHTML='<p class="admin-empty">Cargando direcciones…</p>';
   const {data,error}=await db.from("direcciones_entrega").select("*").eq("usuario_id",user.id).order("predeterminada",{ascending:false});
   if(error){host.innerHTML='<p class="admin-empty">No se pudieron cargar tus direcciones: '+esc(error.message)+'</p><button class="btn btn-outline" id="retryAddresses">Reintentar</button>';host.querySelector("#retryAddresses")?.addEventListener("click",draw);return}
   host.innerHTML=(data||[]).map(a=>'<article class="address-card"><div class="profile-address-card-head"><b>'+esc(a.etiqueta)+'</b>'+(a.predeterminada?'<span class="profile-default-tag">Predeterminada</span>':'')+'</div><p>'+esc(a.departamento)+', '+esc(a.municipio)+' · '+esc(a.colonia||"")+'</p><p>'+esc(a.direccion)+'</p>'+(a.referencias?'<small>'+esc(a.referencias)+'</small>':'')+'<div class="profile-address-actions"><button type="button" class="btn btn-outline" data-edit="'+esc(a.id)+'">Editar</button><button type="button" class="btn btn-outline" data-del="'+esc(a.id)+'">Eliminar</button></div></article>').join("")||'<div class="empty-products"><h3>Aún no tienes direcciones</h3><p>Agrega una dirección para facilitar tus próximas compras.</p></div>';
   host.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>addressForm((data||[]).find(a=>String(a.id)===b.dataset.edit))));
   host.querySelectorAll("[data-del]").forEach(b=>b.addEventListener("click",async()=>{const item=(data||[]).find(a=>String(a.id)===b.dataset.del);if(!item||!confirm("¿Eliminar la dirección «"+item.etiqueta+"»?"))return;b.disabled=true;const {error}=await db.from("direcciones_entrega").delete().eq("id",item.id).eq("usuario_id",user.id);if(error){notify("No se pudo eliminar: "+error.message);b.disabled=false;return}notify("Dirección eliminada");draw()}));
  };
  screen.querySelector("#newAddress")?.addEventListener("click",()=>addressForm());
  draw();
 });
}
function addressForm(a={}){
 const deps=["Ahuachapán","Santa Ana","Sonsonate","Chalatenango","La Libertad","San Salvador","Cuscatlán","La Paz","San Vicente","Usulután","San Miguel","Morazán","La Unión","Cabañas"];
 const depOptions=deps.map(d=>'<option value="'+esc(d)+'" '+(d==="Cabañas"?"":"disabled")+' '+((a.departamento||"Cabañas")===d?"selected":"")+'>'+esc(d)+(d==="Cabañas"?" · Zona activa":" · Próximamente")+'</option>').join("");
 renderProfileSubpage(a.id?"Editar dirección":"Nueva dirección",'<form id="addressForm" class="form-grid address-location-form profile-subpage-form"><label>Etiqueta<input name="etiqueta" value="'+esc(a.etiqueta||"Casa")+'" required maxlength="50"></label><label>Departamento<select name="departamento" required>'+depOptions+'</select></label><label>Municipio<input name="municipio" value="'+esc(a.municipio||"Ilobasco")+'" required maxlength="80" placeholder="Ej. Ilobasco"></label><label>Colonia o sector<input name="colonia" value="'+esc(a.colonia||"")+'" maxlength="120"></label><label>Dirección exacta<input name="direccion" value="'+esc(a.direccion||"")+'" required maxlength="250" placeholder="Calle, pasaje, número de casa o local"></label><label>Referencias<textarea name="referencias" maxlength="500" placeholder="Punto de referencia, color del portón…">'+esc(a.referencias||"")+'</textarea></label><div class="address-map-heading"><b>Ubicación en el mapa</b><small>Marca el punto exacto para calcular la ruta por carretera desde cada tienda.</small></div><div id="map" class="map-box"></div><div class="address-coordinate-status" id="addressCoordinateStatus">'+(a.latitud!=null&&a.longitud!=null?"Punto de entrega guardado. Puedes moverlo en el mapa.":"Aún no has marcado el punto de entrega.")+'</div><button type="button" id="locate" class="btn btn-outline">⌖ Usar mi ubicación actual</button><label class="address-default-choice"><input type="checkbox" name="predeterminada" '+(a.predeterminada?"checked":"")+'> Usar como dirección predeterminada</label><button class="btn btn-primary" id="saveAddressButton">Guardar dirección</button></form>',screen=>{
  let lat=a.latitud!=null?Number(a.latitud):null,lng=a.longitud!=null?Number(a.longitud):null,marker=null;
  const map=L.map(screen.querySelector("#map")).setView(lat!=null&&lng!=null?[lat,lng]:[13.8417,-89.36],lat!=null&&lng!=null?16:12);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(map);
  const status=screen.querySelector("#addressCoordinateStatus");
  function place(x,y){lat=x;lng=y;if(marker)marker.setLatLng([x,y]);else marker=L.marker([x,y],{draggable:true}).addTo(map);marker.off("dragend");marker.on("dragend",e=>{const p=e.target.getLatLng();lat=p.lat;lng=p.lng;if(status)status.textContent="Punto de entrega marcado en el mapa."});if(status)status.textContent="Punto de entrega marcado en el mapa."}
  if(lat!=null&&lng!=null)place(lat,lng);
  map.on("click",e=>place(e.latlng.lat,e.latlng.lng));
  screen.querySelector("#locate")?.addEventListener("click",()=>{
   const button=screen.querySelector("#locate");if(!navigator.geolocation){notify("Este navegador no permite compartir ubicación.");return}
   button.disabled=true;button.textContent="Obteniendo ubicación…";
   navigator.geolocation.getCurrentPosition(pos=>{map.setView([pos.coords.latitude,pos.coords.longitude],17);place(pos.coords.latitude,pos.coords.longitude);button.disabled=false;button.textContent="⌖ Actualizar mi ubicación"},()=>{notify("No se pudo obtener ubicación. Revisa el permiso del navegador.");button.disabled=false;button.textContent="⌖ Usar mi ubicación actual"},{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
  });
  setTimeout(()=>map.invalidateSize(),120);
  const form=screen.querySelector("#addressForm");
  form.onsubmit=async e=>{
   e.preventDefault();const f=new FormData(form),departamento=String(f.get("departamento")||"");
   if(departamento!=="Cabañas"){notify("Por ahora las direcciones disponibles están limitadas a Cabañas.");return}
   const payload={usuario_id:user.id,etiqueta:String(f.get("etiqueta")||"").trim(),departamento,municipio:String(f.get("municipio")||"").trim(),colonia:String(f.get("colonia")||"").trim(),direccion:String(f.get("direccion")||"").trim(),referencias:String(f.get("referencias")||"").trim(),predeterminada:f.has("predeterminada"),latitud:lat,longitud:lng};
   const button=screen.querySelector("#saveAddressButton");button.disabled=true;button.textContent="Guardando…";
   let previousDefaults=[],defaultsCleared=false,defaultsRestored=false;
   try{
    if(payload.predeterminada){
     const snapshot=await db.from("direcciones_entrega").select("id").eq("usuario_id",user.id).eq("predeterminada",true);
     if(snapshot.error)throw snapshot.error;
     previousDefaults=(snapshot.data||[]).filter(row=>!a.id||String(row.id)!==String(a.id)).map(row=>row.id);
     if(previousDefaults.length){
      const cleared=await db.from("direcciones_entrega").update({predeterminada:false}).eq("usuario_id",user.id).in("id",previousDefaults);
      if(cleared.error)throw cleared.error;
      defaultsCleared=true;
     }
    }
    const res=a.id?await db.from("direcciones_entrega").update(payload).eq("id",a.id).eq("usuario_id",user.id):await db.from("direcciones_entrega").insert(payload);
    if(res.error){
     if(previousDefaults.length){
      const restored=await db.from("direcciones_entrega").update({predeterminada:true}).eq("usuario_id",user.id).in("id",previousDefaults);
      if(restored.error)throw new Error(res.error.message+" Además, no se pudo restaurar la dirección anterior: "+restored.error.message);
      defaultsRestored=true;
     }
     throw res.error;
    }
    notify("Dirección guardada");addressPanel();
   }catch(error){
    if(defaultsCleared&&!defaultsRestored&&previousDefaults.length){const restored=await db.from("direcciones_entrega").update({predeterminada:true}).eq("usuario_id",user.id).in("id",previousDefaults);if(!restored.error)defaultsRestored=true;else error=new Error((error?.message||"Error inesperado")+" Además, no se pudo restaurar la dirección anterior: "+restored.error.message)}
    notify("No se pudo guardar la dirección: "+(error?.message||"Error inesperado"));
    button.disabled=false;button.textContent="Guardar dirección";
   }
  };
 });
}
async function checkout(){
 if(!user){authModal();return}
 if(!cart.length){notify("Tu carrito está vacío.");cartModal();return}
 const {data:loadedAddresses,error:addressError}=await db.from("direcciones_entrega").select("*").eq("usuario_id",user.id).order("predeterminada",{ascending:false});
 const addresses=addressError?[]:(loadedAddresses||[]);
 const ids=cart.map(x=>x.id);
 const {data:liveProducts,error:productError}=await db.from("productos").select("id,negocio_id,nombre,precio,stock,activo,unidad_medida").in("id",ids);
 if(productError){notify("No se pudo validar el catálogo. Intenta nuevamente.");return}
 const live=new Map((liveProducts||[]).map(p=>[String(p.id),p]));
 let changed=false;
 const nextCart=[];
 for(const item of cart){
  const p=live.get(String(item.id));
  if(!p||!p.activo||Number(p.stock)<=0){changed=true;continue}
  const qty=Math.min(Number(item.qty)||1,Number(p.stock));
  if(qty!==item.qty||Number(item.price)!==Number(p.precio)||item.name!==p.nombre||Number(item.stock)!==Number(p.stock)||item.unit!==(p.unidad_medida||"unidad"))changed=true;
  nextCart.push({...item,qty,name:p.nombre,price:Number(p.precio),stock:Number(p.stock),unit:p.unidad_medida||"unidad",negocio_id:p.negocio_id});
 }
 if(changed){
  cart=nextCart;saveCart();
  notify("El catálogo cambió. Revisa las cantidades y precios actualizados antes de continuar.");
  cartModal();return
 }
 const valid=cart.map(x=>({producto_id:x.id,cantidad:x.qty,negocio_id:live.get(String(x.id))?.negocio_id})).filter(x=>x.negocio_id);
 if(!valid.length){notify("No hay productos disponibles en el carrito.");cartModal();return}
 const businessIds=[...new Set(valid.map(x=>x.negocio_id))];
 const {data:shops,error:shopsError}=await db.from("negocios").select("id,nombre,metodos_entrega").in("id",businessIds).eq("estado","aprobado");
 if(shopsError||!shops||shops.length!==businessIds.length){notify("No se pudieron validar las opciones de entrega.");return}
 const labels={recogida:"Recogida en local",delivery:"Delivery",encomienda:"Envío por encomienda"};
 const shopOptions=shops.map(shop=>({id:shop.id,nombre:shop.nombre,methods:shop.metodos_entrega||["delivery","recogida"]}));
 const subtotal=cart.reduce((sum,item)=>sum+Number(item.price)*Number(item.qty),0);
 const addressOptions=addresses.map(a=>'<option value="'+esc(a.id)+'" '+(a.predeterminada?'selected':'')+'>'+esc(a.etiqueta+' · '+a.municipio+' · '+a.direccion)+'</option>').join("");
 const checkoutStoreSummaries=shopOptions.map(shop=>{const items=cart.filter(item=>String(item.negocio_id)===String(shop.id));const storeTotal=items.reduce((sum,item)=>sum+Number(item.price)*Number(item.qty),0);return '<section class="checkout-store-summary"><header><span>🏪</span><b>'+esc(shop.nombre)+'</b><strong>'+money(storeTotal)+'</strong></header>'+items.map(item=>'<div><span>'+esc(item.name)+' <small>× '+formatQuantity(item.qty,item.unit)+'</small></span><b>'+money(Number(item.price)*Number(item.qty))+'</b></div>').join("")+'</section>'}).join("");
 const cards=shopOptions.map(shop=>{const first=shop.methods.includes("delivery")?"delivery":shop.methods[0];return '<article class="checkout-shop-method"><b>'+esc(shop.nombre)+'</b><label>Método<select data-shop-method="'+esc(shop.id)+'">'+shop.methods.map(m=>'<option value="'+esc(m)+'" '+(m===first?'selected':'')+'>'+esc(labels[m]||m)+'</option>').join("")+'</select></label><small data-method-note="'+esc(shop.id)+'">'+(first==="recogida"?"Sin costo; recoge directamente en la tienda.":first==="encomienda"?"El vendedor indicará empresa y costo después.":"Tarifa por carretera: $1.00 + $0.50 por kilómetro.")+'</small></article>'}).join("");
 modal("Confirmar compra",'<div class="checkout-summary"><div class="checkout-hero"><span class="checkout-hero-icon">⌂</span><div><strong>Tu compra, a tu manera</strong><p>Elige cómo recibir cada pedido. Cada tienda prepara su propio envío.</p></div></div><div class="checkout-items">'+checkoutStoreSummaries+'</div><div class="checkout-subtotal"><span>Subtotal de productos</span><b>'+money(subtotal)+'</b></div><div class="checkout-section-heading"><span>01</span><div><b>Cómo recibirás tu compra</b><small>Selecciona una opción para cada tienda</small></div></div><div class="checkout-shop-methods">'+cards+'</div><div class="checkout-section-heading"><span>02</span><div><b>Dirección de referencia</b><small>Necesaria para delivery y encomienda</small></div></div><label class="checkout-address-label">Dirección<select id="checkoutAddress">'+addressOptions+'</select></label><div id="checkoutAddressInfo" class="checkout-address-info"></div><label>Indicaciones (opcional)<textarea id="checkoutNotes" maxlength="500" placeholder="Ej. llamar al llegar…"></textarea></label><div class="checkout-payment"><span class="checkout-payment-icon">$</span><div><b>Pago contraentrega</b><span>Pagarás directamente al recibir tu compra.</span></div></div><p class="checkout-shipping-note">El costo de delivery se calcula por carretera. La encomienda se cotiza después y necesitará tu confirmación.</p><div class="checkout-processing" id="checkoutProgress" hidden><span class="checkout-spinner"></span><div><b id="checkoutProgressTitle">Preparando tu compra</b><small id="checkoutProgressText">Estamos validando los datos de tus pedidos.</small></div></div><button class="btn btn-primary checkout-confirm-button" id="placeOrder"><span>Confirmar compra</span><span aria-hidden="true">→</span></button></div>');
 const addressSelect=$("#checkoutAddress"),addressInfo=$("#checkoutAddressInfo"),place=$("#placeOrder");
 const selectedAddress=()=>addresses.find(a=>String(a.id)===String(addressSelect?.value));
 const selectedMethods=()=>shopOptions.map(shop=>({negocio_id:shop.id,metodo:$("#modal [data-shop-method='"+shop.id+"']")?.value}));
 const updateAddress=()=>{const a=selectedAddress(),needs=selectedMethods().some(x=>x.metodo!=="recogida"),point=!!(a?.latitud!=null&&a?.longitud!=null);if(addressInfo)addressInfo.innerHTML=a?'<span>'+esc([a.departamento,a.municipio,a.colonia].filter(Boolean).join(" · "))+'</span><small>'+(needs?(point?"Punto de entrega guardado. La distancia y el costo por carretera se calcularán al confirmar.":"Marca el punto de entrega en el mapa para calcular la ruta."):"La recogida no necesita dirección ni ubicación.")+'</small>':(!needs?'<small>Recogida en local: no necesitas guardar una dirección.</small>':addressError?'<small>No se pudieron cargar tus direcciones. Intenta nuevamente.</small>':'<small>Selecciona una dirección para delivery o encomienda.</small>');if(place){place.disabled=needs&&(!a||!point||a.departamento!=="Cabañas");place.textContent=place.disabled?"Dirección o ubicación pendiente":"Confirmar compra"}};
 $("#modal").querySelectorAll("[data-shop-method]").forEach(sel=>sel.onchange=()=>{const note=$("#modal [data-method-note='"+sel.dataset.shopMethod+"']");if(note)note.textContent=sel.value==="recogida"?"Sin costo; recoge directamente en la tienda.":sel.value==="encomienda"?"El vendedor indicará empresa y costo después.":"Tarifa por carretera: $1.00 + $0.50 por kilómetro.";updateAddress()});
 addressSelect?.addEventListener("change",updateAddress);updateAddress();
 place.onclick=async()=>{const addr=selectedAddress(),methods=selectedMethods(),needsAddress=methods.some(x=>x.metodo!=="recogida");if(needsAddress&&addressError){notify("No se pudieron cargar tus direcciones: "+addressError.message);return}if(needsAddress&&!addr){notify("Selecciona una dirección para delivery o encomienda.");return}if(needsAddress&&addr.departamento!=="Cabañas"){notify("Por ahora solo hay cobertura piloto en Cabañas.");return}if(needsAddress&&(addr.latitud==null||addr.longitud==null)){notify("Marca la ubicación de tu dirección.");return}place.disabled=true;const progress=$("#checkoutProgress"),progressTitle=$("#checkoutProgressTitle"),progressText=$("#checkoutProgressText");if(progress){progress.hidden=false;progress.classList.remove("checkout-processing-error")}const hasDelivery=methods.some(x=>x.metodo==="delivery");if(progressTitle)progressTitle.textContent=hasDelivery?"Calculando rutas y preparando pedidos":"Registrando tus pedidos";if(progressText)progressText.textContent="No cierres esta ventana. Estamos validando la compra.";place.innerHTML="<span class=\"checkout-spinner\"></span><span>Procesando compra…</span>";const {data,error}=await db.functions.invoke("crear-compra-cercasv",{body:{addressId:addr?.id||null,items:valid,methods,notes:$("#checkoutNotes").value.trim()||null}}).catch(error=>({data:null,error}));if(error||data?.error){const message=data?.error||error?.message||"No se pudo registrar la compra.";if(progress){progress.classList.add("checkout-processing-error");progressTitle.textContent="No se pudo completar";progressText.textContent=message}notify(message);place.disabled=false;place.innerHTML="<span>Intentar nuevamente</span><span aria-hidden=\"true\">↻</span>";return}const created=data?.orders||[];if(!created.length){const message="No recibimos confirmación del servidor. Revisa Mis pedidos antes de volver a intentarlo.";if(progress){progress.classList.add("checkout-processing-error");progressTitle.textContent="No recibimos confirmación";progressText.textContent=message}notify(message);place.disabled=false;place.innerHTML="<span>Revisar compra</span><span aria-hidden=\"true\">↻</span>";return}cart=[];saveCart();modal("Compra confirmada",'<div class="checkout-success"><div class="checkout-success-icon">✓</div><h3>¡Tu compra fue registrada!</h3><p>Se generó un pedido por tienda. El pago es contraentrega.</p><div class="checkout-created-orders">'+created.map((o,i)=>'<article><b>Pedido '+(i+1)+' · '+esc(String(o.pedido_id).slice(0,8))+'</b><div><span>Entrega</span><span>'+esc(labels[o.metodo_entrega])+'</span></div><div><span>Envío</span><span>'+(o.metodo_entrega==="encomienda"?"Pendiente de cotización":money(o.costo_envio))+'</span></div><div class="checkout-order-total"><b>Total inicial</b><b>'+money(o.total)+(o.metodo_entrega==="encomienda"?" + encomienda pendiente":"")+'</b></div></article>').join("")+'</div><button class="btn btn-primary" id="viewCreatedOrders">Ver mis pedidos</button></div>');$("#viewCreatedOrders")?.addEventListener("click",ordersModal)};
}
async function buyerOrdersPage(options={}){
 if(!user)return authModal();
 ensureBuyerOrdersRealtime();
 const requestVersion=++buyerOrdersLoadVersion;
 const previousSearch=options.preserveView?String($("#buyerOrdersSearch")?.value||""):"";
 const previousFilter=options.preserveView?($(".buyer-order-filter.active")?.dataset.orderFilter||"activos"):"activos";
 const {data,error}=await db.from("pedidos").select("*,negocios(nombre),detalle_pedido(*)").eq("comprador_id",user.id).order("creado_en",{ascending:false});
 if(requestVersion!==buyerOrdersLoadVersion)return;
 if(error){notify("No se pudieron cargar tus pedidos: "+error.message);return}
 const orders=data||[];
 const trackableOrders=orders.filter(o=>(o.metodo_entrega==="delivery"&&o.estado==="en_camino")||(o.metodo_entrega==="recogida"&&o.estado==="listo_recoger"));
 const trackingByOrder=new Map();
 if(trackableOrders.length){const {data:trackingRows,error:trackingError}=await db.from("order_tracking").select("order_id,tracking_type,latitude,longitude,status,updated_at,expires_at").in("order_id",trackableOrders.map(o=>o.id));if(requestVersion!==buyerOrdersLoadVersion)return;if(trackingError)console.warn("Buyer order tracking:",trackingError.message);(trackingRows||[]).forEach(row=>trackingByOrder.set(String(row.order_id),row))}
 const methods={
  delivery:{title:"Delivery",steps:["recibido","aceptado","preparando","en_camino","entregado"],labels:{recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado"}},
  recogida:{title:"Recogida en local",steps:["recibido","aceptado","preparando","listo_recoger","recogido"],labels:{recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",listo_recoger:"Listo para recoger",recogido:"Recogido"}},
  encomienda:{title:"Encomienda",steps:["recibido","aceptado","costo_acordado","despachado","recibido_comprador"],labels:{recibido:"Recibido",aceptado:"Aceptado",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por ti"}}
 };
 const commonLabels={cancelado:"Cancelado"};
 const categoryFor=status=>status==="cancelado"?"cancelados":["entregado","recogido","recibido_comprador"].includes(status)?"completados":["en_camino","listo_recoger","despachado"].includes(status)?"en-ruta":["preparando","costo_acordado"].includes(status)?"preparacion":"pendientes";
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
   trackingPanel=trackingFresh?'<section class="order-live-tracking" data-route-estimate="'+esc(o.id)+'" data-tracking-type="delivery"><div><b>Repartidor en camino</b><small>Ubicación compartida temporalmente</small></div><strong class="tracking-eta">Calculando ruta…</strong><a class="tracking-map-link" href="https://www.openstreetmap.org/?mlat='+esc(tracking.latitude)+'&mlon='+esc(tracking.longitude)+'#map=17/'+esc(tracking.latitude)+'/'+esc(tracking.longitude)+'" target="_blank" rel="noopener noreferrer">Ver ubicación del repartidor ↗</a><small class="tracking-attribution">© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors</small></section>':'<section class="order-live-tracking is-waiting"><b>Tu pedido va en camino</b><small>El repartidor aún no ha activado la ubicación compartida. El tiempo estimado aparecerá cuando esté disponible.</small></section>';
  }else if(method.title==="Recogida en local"&&status==="listo_recoger"){
   trackingPanel=tracking?.status==="arrived"?'<section class="order-live-tracking is-arrived"><b>Ya llegaste a la tienda</b><small>La tienda ya puede ver que estás en el establecimiento.</small></section>':trackingFresh?'<section class="order-live-tracking" data-route-estimate="'+esc(o.id)+'" data-tracking-type="pickup"><div><b>Vas en camino a la tienda</b><small>Tu ubicación se comparte temporalmente con el negocio.</small></div><strong class="tracking-eta">Calculando ruta…</strong><small class="tracking-attribution">© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors</small>'+(orderTrackingWatches.has(String(o.id))?'<button type="button" class="btn btn-outline" data-stop-pickup-tracking="'+esc(o.id)+'">Dejar de compartir ubicación</button>':'<button type="button" class="btn btn-outline" data-start-pickup-tracking="'+esc(o.id)+'">Reanudar ubicación</button>')+'<button type="button" class="btn btn-outline" data-pickup-arrived="'+esc(o.id)+'">Ya llegué a la tienda</button></section>':'<section class="order-live-tracking is-waiting"><b>Tu pedido está listo para recoger</b><small>Indica cuándo salgas para que la tienda pueda estimar tu llegada.</small><button type="button" class="btn btn-primary" data-start-pickup-tracking="'+esc(o.id)+'">Voy en camino</button></section>';
  }
  const progress=status==="cancelado"?'<div class="order-progress cancelled"><span>Pedido cancelado</span></div>':'<div class="order-progress"><ol>'+method.steps.map((step,i)=>'<li class="'+(i<idx?"done":i===idx?"current":"")+'"><span>'+(i<idx?"✓":i+1)+'</span><small>'+method.labels[step]+'</small></li>').join("")+'</ol></div>';
  const parcelInfo=o.metodo_entrega==="encomienda"?'<div class="buyer-parcel-meta">'+(o.empresa_encomienda?'<span>Empresa: '+esc(o.empresa_encomienda)+'</span>':"")+'<span>Envío: '+money(o.costo_envio)+'</span></div>':"";
  const confirmReceipt=(o.metodo_entrega==="recogida"&&status==="listo_recoger")||(o.metodo_entrega==="encomienda"&&status==="despachado");
  const receiptLabel=o.metodo_entrega==="recogida"?"Confirmar que recogí mi pedido":"Confirmar que recibí mi encomienda";
  const details=(o.detalle_pedido||[]).map(d=>'<span>'+esc(d.nombre_producto)+' × '+formatQuantity(d.cantidad,d.unidad_medida)+'</span>').join("");
  const storeName=o.negocios?.nombre||"Tienda local";
  const created=o.creado_en?new Date(o.creado_en).toLocaleString("es-SV",{dateStyle:"medium",timeStyle:"short"}):"Fecha no disponible";
  const searchText=[o.id,storeName,...(o.detalle_pedido||[]).map(d=>d.nombre_producto)].join(" ").toLocaleLowerCase("es");
  return '<article class="order-card buyer-order buyer-order-enhanced" data-order-category="'+category+'" data-order-search="'+esc(searchText)+'"><header class="buyer-order-head"><div><small>COMPRA · '+esc(created)+'</small><b>Pedido #'+esc(String(o.id).slice(0,8).toUpperCase())+'</b></div><span class="status status-'+category+'">'+esc(statusLabel)+'</span></header><div class="buyer-order-summary"><div><b>'+esc(storeName)+'</b><small>'+method.title+'</small></div><strong>'+money(o.total)+'</strong></div><p class="buyer-order-explanation">'+esc(explanationFor(o,status))+'</p>'+trackingPanel+parcelInfo+progress+'<details class="buyer-order-details"><summary>Ver productos y detalles <span>'+((o.detalle_pedido||[]).length)+' artículo(s)</span></summary><div class="buyer-order-products">'+(details||'<span>Sin detalle de productos disponible.</span>')+'</div><div class="buyer-order-costs"><span>Productos <b>'+money(o.subtotal)+'</b></span><span>Envío <b>'+money(o.costo_envio)+'</b></span><span>Total <b>'+money(o.total)+'</b></span></div></details><div class="buyer-order-actions">'+(o.estado_envio==="pendiente_confirmacion"&&o.metodo_entrega==="encomienda"?'<button class="btn btn-primary" data-confirm-parcel="'+esc(o.id)+'">Aceptar costo de encomienda</button>':"")+(confirmReceipt?'<button class="btn btn-primary" data-confirm-receipt="'+esc(o.id)+'">'+receiptLabel+'</button>':"")+(status==="recibido"?'<button class="btn btn-outline" data-cancel="'+esc(o.id)+'">Cancelar pedido</button>':"")+'</div></article>';
 };
 const filters=[["activos","Activos"],["todos","Todos"],["completados","Completados"],["cancelados","Cancelados"]];
 const counts={todos:orders.length,pendientes:0,preparacion:0,"en-ruta":0,completados:0,cancelados:0};
 orders.forEach(o=>counts[categoryFor(String(o.estado||"recibido"))]++);
 const activeCount=counts.pendientes+counts.preparacion+counts["en-ruta"];
  counts.activos=activeCount;
 const sortedOrders=[...orders].sort((a,b)=>{const active=status=>!["completados","cancelados"].includes(categoryFor(String(status||"recibido")));return Number(active(b.estado))-Number(active(a.estado))||new Date(b.creado_en||0)-new Date(a.creado_en||0)});
  const screen=$("#pageScreen");if(!screen)return;screen.innerHTML='<div class="profile-page-toolbar buyer-orders-toolbar"><button type="button" class="btn btn-outline" id="ordersBackHome">← Volver al inicio</button><span>Pedidos</span></div><section class="profile-hero buyer-orders-hero"><div class="profile-hero-title"><span>Mis pedidos</span></div><div class="buyer-orders-overview"><span>HISTORIAL DE COMPRAS</span><h2>Tus pedidos, siempre a la vista.</h2><p>Consulta el avance de cada compra, revisa sus detalles y confirma cuando recibas tus productos.</p></div></section><div class="buyer-order-stats"><button type="button" data-order-filter="activos" aria-label="Ver pedidos activos"><strong>'+activeCount+'</strong><span>Activos</span></button><button type="button" data-order-filter="completados" aria-label="Ver pedidos completados"><strong>'+counts.completados+'</strong><span>Completados</span></button><button type="button" data-order-filter="cancelados" aria-label="Ver pedidos cancelados"><strong>'+counts.cancelados+'</strong><span>Cancelados</span></button></div><div class="orders-toolbar orders-toolbar-enhanced"><label class="buyer-order-search"><span aria-hidden="true">⌕</span><input id="buyerOrdersSearch" type="search" placeholder="Buscar por tienda, producto o pedido" autocomplete="off"></label><button class="btn btn-outline" id="refreshBuyerOrders" type="button" aria-label="Actualizar pedidos">↻</button></div>'+(orders.length?'<nav class="buyer-order-filters" aria-label="Filtrar pedidos">'+filters.map(([key,label],i)=>'<button type="button" class="buyer-order-filter '+(i===0?"active":"")+'" data-order-filter="'+key+'" aria-pressed="'+(i===0?"true":"false")+'">'+label+' <span>'+counts[key]+'</span></button>').join("")+'</nav><div id="buyerOrdersList" aria-live="polite">'+sortedOrders.map(renderOrder).join("")+'</div><p id="buyerOrdersEmpty" class="buyer-orders-empty" hidden>No encontramos pedidos con esos criterios.</p>':'<div class="buyer-orders-empty buyer-orders-first"><span>🛍️</span><h3>Todavía no tienes pedidos</h3><p>Cuando completes una compra, podrás seguirla desde aquí.</p><button type="button" class="btn btn-primary" id="exploreFromOrders">Explorar tiendas</button></div>');
 const root=$("#pageScreen");if(!root)return;
 root.querySelector("#ordersBackHome")?.addEventListener("click",()=>showPage("home"));
 const orderCount=document.createElement("p");orderCount.id="buyerOrdersCount";orderCount.className="buyer-orders-count";orderCount.setAttribute("aria-live","polite");const listForCount=$("#buyerOrdersList");if(listForCount)listForCount.before(orderCount);
 $("#refreshBuyerOrders")?.addEventListener("click",()=>buyerOrdersPage({preserveView:true}));
 $("#exploreFromOrders")?.addEventListener("click",()=>showPage("home"));
 let selectedFilter=previousFilter;
  root.querySelectorAll("[data-order-filter]").forEach(button=>{const active=button.dataset.orderFilter===selectedFilter;button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active))});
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
 root.querySelectorAll("[data-order-filter]").forEach(button=>button.addEventListener("click",()=>{
  selectedFilter=button.dataset.orderFilter;
  root.querySelectorAll("[data-order-filter]").forEach(item=>{const active=item===button;item.classList.toggle("active",active);item.setAttribute("aria-pressed",String(active))});
  applyOrderFilters();
 }));
 const searchBox=$("#buyerOrdersSearch");if(searchBox){searchBox.value=previousSearch;searchBox.addEventListener("input",applyOrderFilters)}
 root.querySelectorAll("[data-start-pickup-tracking]").forEach(button=>button.addEventListener("click",()=>beginOrderLocationTracking(button.dataset.startPickupTracking,"pickup",button,()=>buyerOrdersPage())));
 root.querySelectorAll("[data-pickup-arrived]").forEach(button=>button.addEventListener("click",()=>confirmPickupArrival(button.dataset.pickupArrived,button)));
  root.querySelectorAll("[data-stop-pickup-tracking]").forEach(button=>button.addEventListener("click",()=>endOrderLocationTracking(button.dataset.stopPickupTracking,"pickup",button,()=>buyerOrdersPage())));
 root.querySelectorAll("[data-route-estimate]").forEach(element=>renderOrderRouteEstimate(element));
 if(buyerOrderTrackingChannel)db.removeChannel(buyerOrderTrackingChannel);
 buyerOrderTrackingChannel=bindOrderTrackingRealtime(()=>{if($("#buyerOrdersList")&&activeWorkspace==="comprador"&&activeWorkspaceTab==="pedidos")buyerOrdersPage({preserveView:true})});
 applyOrderFilters();
 root.querySelectorAll("[data-cancel]").forEach(b=>b.onclick=async()=>{
  if(!confirm("¿Cancelar este pedido y devolver el stock?"))return;
  b.disabled=true;const {error}=await db.rpc("cancelar_pedido_comprador",{p_pedido_id:b.dataset.cancel});
  if(error){notify(error.message);b.disabled=false}else{notify("Pedido cancelado");buyerOrdersPage()}
 });
 root.querySelectorAll("[data-confirm-parcel]").forEach(b=>b.onclick=async()=>{
  b.disabled=true;b.textContent="Confirmando costo…";
  const {error}=await db.rpc("confirmar_costo_encomienda",{p_pedido_id:b.dataset.confirmParcel});
  if(error){notify(error.message||"No se pudo confirmar el costo.");b.disabled=false;b.textContent="Aceptar costo de encomienda"}else{notify("Costo de encomienda acordado.");buyerOrdersPage()}
 });
 root.querySelectorAll("[data-confirm-receipt]").forEach(b=>b.onclick=async()=>{
  if(!confirm("¿Confirmas que recibiste tu pedido?"))return;
  b.disabled=true;b.textContent="Registrando recepción…";
  const {error}=await db.rpc("confirmar_recepcion_pedido",{p_pedido_id:b.dataset.confirmReceipt});
  if(error){notify(error.message||"No se pudo registrar la recepción.");b.disabled=false;b.textContent="Confirmar recepción"}else{notify("Recepción registrada correctamente.");buyerOrdersPage()}
 });
}
async function getAccessibleBusinesses(){
 if(!user)return [];
 const expectedUserId=user.id;
 const [membershipResult,ownedResult]=await Promise.all([
  db.from("business_memberships").select("business_id,role,active").eq("user_id",expectedUserId).eq("active",true),
  db.from("negocios").select("id").eq("propietario_id",expectedUserId)
 ]);
 if(membershipResult.error)throw membershipResult.error;
 if(ownedResult.error)throw ownedResult.error;
 if(user?.id!==expectedUserId)return [];
 const memberships=membershipResult.data||[],owned=ownedResult.data||[];
 const ids=[...new Set(memberships.map(x=>x.business_id).filter(Boolean))];
 const allIds=[...new Set([...ids,...owned.map(x=>x.id)])];
 if(!allIds.length)return [];
 const {data:shops,error}=await db.from("negocios").select("*").in("id",allIds).order("creado_en",{ascending:false});
 if(error)throw error;
 if(user?.id!==expectedUserId)return [];
 const roleByBusiness=new Map(memberships.map(x=>[String(x.business_id),x.role]));
 return (shops||[]).map(shop=>({...shop,_membershipRole:roleByBusiness.get(String(shop.id))||(String(shop.propietario_id)===String(expectedUserId)?"owner":"unknown")}));
}
function selectedBusinessId(shops){
 const saved=localStorage.getItem("cercasv_active_business");
 return shops.some(x=>String(x.id)===String(saved))?String(saved):String(shops[0]?.id||"");
}
async function sellerPanel(){
 if(!user){authModal();return}
 renderStandaloneSubpage("Negocio",'<div class="empty-products"><h3>Comprobando tu acceso</h3><p>Estamos verificando tus negocios y permisos. Esto no debería tardar mucho.</p></div>');
 let shops;
 try{shops=await getAccessibleBusinesses()}
 catch(error){
  console.error("Business workspace loading:",error);
  renderStandaloneSubpage("Negocio",'<div class="empty-products"><h3>No pudimos cargar tu negocio</h3><p>'+esc(error?.message||"Error de conexión")+'</p><button type="button" class="btn btn-primary" id="retryBusinessAccess">Reintentar</button></div>',screen=>screen.querySelector("#retryBusinessAccess")?.addEventListener("click",()=>sellerPanel()));
  return;
 }
 const activeId=selectedBusinessId(shops);const shop=shops.find(x=>String(x.id)===activeId);if(!shop){
const deps=["Ahuachapán","Santa Ana","Sonsonate","Chalatenango","La Libertad","San Salvador","Cuscatlán","La Paz","Cabañas","San Vicente","Usulután","San Miguel","Morazán","La Unión"];
const towns=["Ilobasco","Sensuntepeque","Tejutepeque","Dolores","Guacotecti","Cinquera","Jutiapa","San Isidro","Victoria"];
renderStandaloneSubpage("Solicitar tienda",'<form id="shopForm" class="form-grid"><label>Nombre del negocio<input name="nombre" required maxlength="100"></label><label>Descripción<textarea name="descripcion" maxlength="600"></textarea></label><label>Categoría<select name="categoria" required><option value="">Selecciona categoría</option>'+["Tecnología","Ropa y calzado","Hogar","Comida","Belleza","Artesanías","Hobbies y más","Otros"].map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>Departamento<select name="departamento" required>'+deps.map(x=>'<option '+(x==="Cabañas"?"selected":"disabled")+'>'+x+'</option>').join("")+'</select><small>Prueba piloto: Cabañas está habilitado por ahora.</small></label><label>Municipio<select name="municipio" required>'+towns.map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>Teléfono de contacto<input name="telefono" type="tel" required></label><label>Dirección escrita del local<input name="direccion_texto" maxlength="300" placeholder="Calle, avenida, local o punto de referencia" required></label><label>Horario de atención<textarea name="horario_atencion" maxlength="500" required placeholder="Ej. Lunes a sábado, 7:00 a. m. a 5:00 p. m."></textarea></label><fieldset class="delivery-method-choices"><legend>Métodos de entrega disponibles</legend><label><input type="checkbox" name="metodos" value="recogida" checked> Recogida en local</label><label><input type="checkbox" name="metodos" value="delivery" checked> Delivery</label><label><input type="checkbox" name="metodos" value="encomienda"> Envío por encomienda</label><small>El costo de encomienda lo indicarás al preparar cada pedido.</small></fieldset><label>Ubicación del negocio</label><div id="shopMap" style="height:240px;border-radius:12px;overflow:hidden"></div><small>Arrastra el marcador hasta el local. La ubicación se guarda automáticamente.</small><button class="btn btn-primary">Enviar solicitud</button></form>');
let map=null,marker=null,lat=13.8417,lng=-88.936;
if(window.L){map=L.map("shopMap").setView([lat,lng],13);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(map);marker=L.marker([lat,lng],{draggable:true}).addTo(map);setTimeout(()=>map.invalidateSize(),200)}
$("#shopForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);if(!f.getAll("metodos").length){notify("Selecciona al menos un método de entrega.");return}const point=marker?marker.getLatLng():{lat:lat,lng:lng};const payload={propietario_id:user.id,nombre:f.get("nombre"),descripcion:f.get("descripcion"),categoria:f.get("categoria"),departamento:f.get("departamento"),municipio:f.get("municipio"),latitud:point.lat,longitud:point.lng,telefono:f.get("telefono"),direccion_texto:f.get("direccion_texto").trim(),horario_atencion:f.get("horario_atencion").trim(),modalidad_atencion:(f.getAll("metodos").includes("delivery")&&f.getAll("metodos").includes("recogida")?"ambas":f.getAll("metodos").includes("delivery")?"delivery":"recogida"),metodos_entrega:f.getAll("metodos"),estado:"pendiente"};const {error}=await db.from("negocios").insert(payload);if(error){notify("No se pudo enviar: "+error.message);return}notify("Solicitud enviada para revisión");renderStandaloneSubpage("Solicitud enviada",'<div class="account-info-panel"><b>Tu solicitud fue recibida.</b><p>Está pendiente de revisión. Podrás consultar el estado desde Mi perfil.</p><button type="button" class="btn btn-primary" id="shopRequestBack">Volver a Mi perfil</button></div>',screen=>screen.querySelector("#shopRequestBack")?.addEventListener("click",()=>showPage("account")))};
return}if(shop.estado!=="aprobado"){const statusLabels={pendiente:"Pendiente de revisión",en_revision:"En revisión",rechazado:"Necesita correcciones",suspendido:"Suspendida"};const statusText=statusLabels[String(shop.estado||"").toLowerCase()]||String(shop.estado||"En revisión");renderStandaloneSubpage("Solicitud de tienda",'<div class="rider-status-card shop-request-status"><div class="rider-status-icon">🏪</div><h3>'+esc(statusText)+'</h3><p>Tu solicitud para presentar este negocio en CercaSV está registrada. Cuando cambie su estado podrás consultarlo aquí.</p><div class="account-info-panel"><b>'+esc(shop.nombre||"Tu negocio")+'</b><p>'+esc([shop.municipio,shop.departamento].filter(Boolean).join(", "))+'</p></div><button type="button" class="btn btn-outline" id="refreshShopRequest">Actualizar estado</button></div>',screen=>screen.querySelector("#refreshShopRequest")?.addEventListener("click",()=>sellerPanel()));return}showPage("business");return}

async function compressProductImage(file){
 if(!file||!file.type.startsWith("image/")||!["image/jpeg","image/png","image/webp"].includes(file.type))return file;
 if(typeof createImageBitmap!=="function")return file;
 let bitmap;
 try{
  bitmap=await createImageBitmap(file);
  const maxDimension=1600,scale=Math.min(1,maxDimension/Math.max(bitmap.width,bitmap.height));
  const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
  const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  const context=canvas.getContext("2d",{alpha:true});if(!context)return file;
  context.drawImage(bitmap,0,0,width,height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.82));
  if(!blob||blob.size>=file.size)return file;
  const baseName=(file.name||"producto").replace(/\.[^.]+$/,"");
  return new File([blob],baseName+".webp",{type:"image/webp",lastModified:Date.now()});
 }catch(error){console.warn("CercaSV: no se pudo optimizar esta imagen; se usará el original.",error);return file}
 finally{if(bitmap)bitmap.close()}
}
function productStoragePath(url){try{const parsed=new URL(url),marker="/storage/v1/object/public/productos/",index=parsed.pathname.indexOf(marker);if(index<0)return null;return decodeURIComponent(parsed.pathname.slice(index+marker.length)).replace(/^\/+|\/+$/g,"")}catch{return null}}
async function cleanupUnreferencedProductImages(urls,excludeProductId=null,businessId=null){const candidates=[...new Set((urls||[]).filter(Boolean))].map(url=>({url,path:productStoragePath(url)})).filter(x=>x.path&&businessId&&x.path.startsWith(String(businessId)+"/"));if(!candidates.length)return {removed:0,skipped:0};const {data:rows,error}=await db.from("productos").select("id,imagen_url,imagenes");if(error||!Array.isArray(rows))return {removed:0,skipped:candidates.length};const referenced=new Set();rows.filter(row=>String(row.id)!==String(excludeProductId||"")).forEach(row=>[row.imagen_url,...(Array.isArray(row.imagenes)?row.imagenes:[])].filter(Boolean).forEach(url=>referenced.add(url)));const safe=candidates.filter(x=>!referenced.has(x.url)).map(x=>x.path);if(!safe.length)return {removed:0,skipped:candidates.length};const {error:removeError}=await db.storage.from("productos").remove(safe);return removeError?{removed:0,skipped:candidates.length}:{removed:safe.length,skipped:candidates.length-safe.length}}
async function productForm(shop,p={}){
 const inventoryOnly=shop._membershipRole==="inventory";
 const {data:cats}=await db.from("categorias").select("id,nombre").eq("activa",true);
 const existing=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];
 modal(p.id?"Editar producto":"Agregar producto",'<form id="productForm" class="form-grid product-editor"><label>Nombre<input name="nombre" value="'+esc(p.nombre||"")+'" required maxlength="120"></label><label>Descripción<textarea name="descripcion" maxlength="2000">'+esc(p.descripcion||"")+'</textarea></label><label>Unidad de venta<select name="unidad_medida" '+(inventoryOnly?'disabled':'')+'><option value="unidad" '+((p.unidad_medida||"unidad")==="unidad"?"selected":"")+'>Por unidad</option><option value="libra" '+(p.unidad_medida==="libra"?"selected":"")+'>Por libra (permite medias libras)</option></select></label><div class="product-editor-grid"><label>Precio USD<input name="precio" type="number" min="0.01" step="0.01" value="'+(p.precio||"")+'" required></label><label>Existencias<input name="stock" type="number" min="0" step="'+(p.unidad_medida==="libra"?"0.5":"1")+'" value="'+(p.stock??0)+'" required></label></div><label>Categoría<select name="categoria_id"><option value="">Sin categoría</option>'+(cats||[]).map(c=>'<option value="'+c.id+'" '+(p.categoria_id===c.id?"selected":"")+'>'+esc(c.nombre)+'</option>').join("")+'</select></label><div class="product-image-field"><label for="productImageFiles">Fotografías del producto</label><input id="productImageFiles" type="file" accept="image/jpeg,image/png,image/webp" multiple><small>Agrega hasta 5 imágenes JPG, PNG o WebP. Máximo 5 MB cada una. La primera será la principal.</small><div id="productGalleryPreview" class="product-gallery-preview">'+(existing.length?existing.map((url,i)=>'<div class="product-gallery-thumb"><img src="'+esc(url)+'" alt="Foto '+(i+1)+'" loading="lazy" decoding="async" width="160" height="160"><button type="button" data-remove-gallery="'+i+'">×</button>'+(i===0?'<small>Principal</small>':'')+'</div>').join(""):'<span>Las fotos aparecerán aquí</span>')+'</div></div><label class="product-publish"><input name="activo" type="checkbox" '+(p.activo?"checked":"")+'> Publicar producto</label><button class="btn btn-primary product-save" id="saveProductBtn">Guardar producto</button></form>');
 const form=$("#productForm"),input=$("#productImageFiles"),preview=$("#productGalleryPreview");let keep=[...existing],files=[],previewUrls=[];const unitSelect=form.elements.namedItem("unidad_medida"),stockField=form.elements.namedItem("stock");if(unitSelect&&!inventoryOnly){unitSelect.innerHTML=saleUnitOptions(p.unidad_medida||"unidad");unitSelect.value=p.unidad_medida||"unidad"}if(stockField){const step=unitStep({unidad_medida:unitSelect?.value||p.unidad_medida||"unidad"});stockField.step=String(step);stockField.min="0"}unitSelect?.addEventListener("change",()=>{if(stockField){const step=unitStep({unidad_medida:unitSelect.value});stockField.step=String(step);stockField.min=String(step)}});
 if(inventoryOnly){
  ["nombre","descripcion","precio","categoria_id","activo"].forEach(name=>{const field=form.elements.namedItem(name);if(field)field.disabled=true});
  if(input)input.disabled=true;
  form.querySelector(".product-image-field")?.setAttribute("hidden","");
  form.querySelector(".product-publish")?.setAttribute("hidden","");
  const save=form.querySelector("#saveProductBtn");if(save)save.textContent="Guardar existencias";
 }
 const draw=()=>{preview.innerHTML=keep.map((url,i)=>'<div class="product-gallery-thumb"><img src="'+esc(url)+'" alt="Foto existente"><div class="product-gallery-actions"><button type="button" data-move-url="'+i+'" data-dir="-1" '+(i===0?'disabled':'')+' aria-label="Mover fotografía anterior">←</button><button type="button" data-move-url="'+i+'" data-dir="1" '+(i===keep.length-1?'disabled':'')+' aria-label="Mover fotografía siguiente">→</button><button type="button" data-remove-url="'+i+'" aria-label="Quitar fotografía">×</button></div>'+(i===0?'<small>Principal</small>':'')+'</div>').join("")+files.map((file,i)=>'<div class="product-gallery-thumb"><img src="'+previewUrls[i]+'" alt="Nueva foto"><div class="product-gallery-actions"><button type="button" data-move-file="'+i+'" data-dir="-1" '+(i===0?'disabled':'')+' aria-label="Mover fotografía anterior">←</button><button type="button" data-move-file="'+i+'" data-dir="1" '+(i===files.length-1?'disabled':'')+' aria-label="Mover fotografía siguiente">→</button><button type="button" data-remove-file="'+i+'" aria-label="Quitar fotografía">×</button></div>'+(keep.length+i===0?'<small>Principal</small>':'')+'</div>').join("")+(keep.length+files.length?"":"<span>Las fotos aparecerán aquí</span>");preview.querySelectorAll("[data-move-url]").forEach(b=>b.onclick=()=>{const i=Number(b.dataset.moveUrl),j=i+Number(b.dataset.dir);if(j<0||j>=keep.length)return;[keep[i],keep[j]]=[keep[j],keep[i]];draw()});preview.querySelectorAll("[data-move-file]").forEach(b=>b.onclick=()=>{const i=Number(b.dataset.moveFile),j=i+Number(b.dataset.dir);if(j<0||j>=files.length)return;[files[i],files[j]]=[files[j],files[i]];[previewUrls[i],previewUrls[j]]=[previewUrls[j],previewUrls[i]];draw()});preview.querySelectorAll("[data-remove-url]").forEach(b=>b.onclick=()=>{keep.splice(Number(b.dataset.removeUrl),1);draw()});preview.querySelectorAll("[data-remove-file]").forEach(b=>b.onclick=()=>{const i=Number(b.dataset.removeFile);files.splice(i,1);URL.revokeObjectURL(previewUrls[i]);previewUrls.splice(i,1);draw()})};
 input.onchange=async()=>{const selected=[...(input.files||[])];input.disabled=true;try{for(const file of selected){if(!["image/jpeg","image/png","image/webp"].includes(file.type)){notify("Usa imágenes JPG, PNG o WebP.");continue}if(file.size>5*1024*1024){notify("Cada imagen original debe pesar máximo 5 MB.");continue}if(keep.length+files.length>=5){notify("Puedes publicar hasta 5 fotografías por producto.");break}const optimized=await compressProductImage(file);files.push(optimized);previewUrls.push(URL.createObjectURL(optimized));if(optimized.size<file.size){const saved=Math.round((1-optimized.size/file.size)*100);console.info("CercaSV: imagen optimizada, "+saved+"% menos peso.")}}}finally{input.disabled=inventoryOnly;input.value="";draw()}};
 draw();
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveProductBtn");btn.disabled=true;btn.textContent="Guardando…";const fd=new FormData(form),unit=inventoryOnly?(p.unidad_medida||"unidad"):String(fd.get("unidad_medida")||"unidad"),stock=Number(fd.get("stock"));const step=unitStep({unidad_medida:unit});if(!Number.isFinite(stock)||stock<0||Math.abs(stock/step-Math.round(stock/step))>1e-8){notify(step===0.5?"Las existencias deben avanzar en medias unidades.":"Las existencias deben ser un número entero.");btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}const payload={negocio_id:shop.id,nombre:inventoryOnly?p.nombre:String(fd.get("nombre")).trim(),descripcion:inventoryOnly?(p.descripcion||""):(fd.get("descripcion")||""),precio:inventoryOnly?Number(p.precio):Number(fd.get("precio")),stock,unidad_medida:unit,categoria_id:inventoryOnly?(p.categoria_id||null):(fd.get("categoria_id")||null),activo:inventoryOnly?Boolean(p.activo):fd.has("activo")};
 const productId=p.id||crypto.randomUUID(),oldImages=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];let urls=[...keep],uploadedPaths=[];
 for(let i=0;i<files.length;i++){const file=files[i],ext=file.type.split("/")[1].replace("jpeg","jpg"),path=shop.id+"/"+productId+"/"+Date.now()+"-"+i+"."+ext;const {data:uploaded,error}=await db.storage.from("productos").upload(path,file,{contentType:file.type,cacheControl:"31536000",upsert:false});if(error){if(uploadedPaths.length)await db.storage.from("productos").remove(uploadedPaths);notify("No se pudo subir una fotografía: "+error.message);btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}uploadedPaths.push(uploaded.path);urls.push(db.storage.from("productos").getPublicUrl(uploaded.path).data.publicUrl)}
 payload.imagenes=urls.slice(0,5);payload.imagen_url=payload.imagenes[0]||null;
 const res=p.id?await db.from("productos").update(payload).eq("id",p.id).eq("negocio_id",shop.id):await db.from("productos").insert({...payload,id:productId});
 if(res.error){if(uploadedPaths.length)await db.storage.from("productos").remove(uploadedPaths);notify("No se pudo guardar el producto: "+res.error.message);btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}
 const removedImages=oldImages.filter(url=>!payload.imagenes.includes(url));if(removedImages.length){const cleanup=await cleanupUnreferencedProductImages(removedImages,p.id||null,shop.id);if(cleanup.skipped)console.info("CercaSV: algunas imágenes antiguas se conservaron porque no fue posible verificar que estuvieran libres.");}
 previewUrls.forEach(URL.revokeObjectURL);storeCache.clear();$("#modal")?.remove();document.body.classList.remove("modal-open");notify("Producto guardado con "+urls.length+" fotografía(s)");await load();if(activeWorkspace==="vendedor")await renderBusinessPage($("#pageScreen"))
 };
}
async function sellerAnalytics(shop,days=30,target=null){
 const loading='<div class="seller-analytics-loading">Calculando el rendimiento de tu tienda…</div>';
 if(target)target.innerHTML=loading;else modal("Estadísticas de tu tienda",loading,{fullScreen:true});
 const since=new Date();since.setDate(since.getDate()-days);since.setHours(0,0,0,0);
 const {data,error}=await db.from("pedidos").select("id,estado,subtotal,total,creado_en,detalle_pedido(nombre_producto,cantidad,total_linea)").eq("negocio_id",shop.id).gte("creado_en",since.toISOString()).order("creado_en",{ascending:false}).limit(1000);
 if(error){const message="No se pudieron cargar las estadísticas: "+(error.message||"Error de conexión");notify(message);if(target){target.innerHTML='<p class="business-section-empty">'+esc(message)+'</p><button type="button" class="btn btn-outline" id="retrySellerAnalytics">Reintentar</button>';target.querySelector("#retrySellerAnalytics")?.addEventListener("click",()=>sellerAnalytics(shop,days,target))}else modal("Estadísticas no disponibles",'<p>'+esc(message)+'</p>');return}
 const orders=data||[],valid=orders.filter(o=>o.estado!=="cancelado"),delivered=orders.filter(o=>o.estado==="entregado"),pending=orders.filter(o=>["recibido","aceptado","preparando","en_camino"].includes(o.estado)),revenue=delivered.reduce((n,o)=>n+Number(o.subtotal||0),0),average=delivered.length?revenue/delivered.length:0;
 const products={};orders.forEach(o=>{if(o.estado!=="entregado")return;(o.detalle_pedido||[]).forEach(d=>{const key=d.nombre_producto||"Producto";if(!products[key])products[key]={qty:0,total:0};products[key].qty+=Number(d.cantidad||0);products[key].total+=Number(d.total_linea||0)})});
 const top=Object.entries(products).sort((a,b)=>b[1].qty-a[1].qty).slice(0,5),daysMap={};
 for(let i=days-1;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const key=d.toLocaleDateString("en-CA");daysMap[key]=0}
 delivered.forEach(o=>{const key=new Date(o.creado_en).toLocaleDateString("en-CA");if(key in daysMap)daysMap[key]+=Number(o.subtotal||0)});
 const peak=Math.max(1,...Object.values(daysMap));
 const chart=Object.entries(daysMap).map(([key,value],i)=>'<div class="seller-chart-col" title="'+esc(new Date(key+"T12:00:00").toLocaleDateString("es-SV"))+' · '+money(value)+'"><div class="seller-chart-bar" style="height:'+Math.max(value?4:0,Math.round(value/peak*100))+'%"></div><small>'+((days<=7||i%Math.ceil(days/7)===0)?esc(new Date(key+"T12:00:00").toLocaleDateString("es-SV",{day:"2-digit",month:"short"})):"")+'</small></div>').join("");
 const label=days+" días";
 const body='<div class="seller-analytics"><div class="seller-analytics-head"><div><b>'+esc(shop.nombre)+'</b><p>Resumen de los últimos '+label+'</p></div><select id="sellerStatsRange" aria-label="Periodo de estadísticas"><option value="7" '+(days===7?"selected":"")+'>7 días</option><option value="30" '+(days===30?"selected":"")+'>30 días</option><option value="90" '+(days===90?"selected":"")+'>90 días</option></select></div><div class="seller-stats-grid"><article><small>Ventas entregadas</small><strong>'+money(revenue)+'</strong><span>Solo pedidos completados</span></article><article><small>Pedidos recibidos</small><strong>'+orders.length+'</strong><span>'+valid.length+' no cancelados</span></article><article><small>Por atender</small><strong>'+pending.length+'</strong><span>En proceso o nuevos</span></article><article><small>Ticket promedio</small><strong>'+money(average)+'</strong><span>Por pedido entregado</span></article></div><section class="seller-stats-section"><h3>Ventas por día</h3><p>Pedidos entregados agrupados por su fecha de creación. No incluye el envío.</p><div class="seller-chart">'+chart+'</div></section><section class="seller-stats-section"><h3>Productos más vendidos</h3>'+(top.length?'<div class="seller-top-products">'+top.map(([name,v],i)=>'<div><span class="seller-rank">'+(i+1)+'</span><b>'+esc(name)+'</b><strong>'+v.qty+' uds.</strong><small>'+money(v.total)+'</small></div>').join("")+'</div>':'<div class="empty-products"><p>Aún no hay ventas registradas en este periodo.</p></div>')+'</section><p class="seller-stats-foot">Las cifras se calculan con los pedidos de tu tienda. Los pedidos cancelados no cuentan como ventas.</p><button class="btn btn-outline" id="backSellerPanel">Volver al panel de tienda</button></div>';
 if(target){target.innerHTML=body;target.querySelector("#backSellerPanel")?.remove()}
 else modal("Estadísticas de tu tienda",body,{fullScreen:true});
 const scope=target||document;
 scope.querySelector("#sellerStatsRange")?.addEventListener("change",e=>sellerAnalytics(shop,Number(e.target.value),target));
 scope.querySelector("#backSellerPanel")?.addEventListener("click",()=>sellerPanel());
}
async function sellerOrders(shop,options={}){
 const readOnly=options.readOnly===true;
 modal("Pedidos recibidos",'<div class="seller-analytics-loading">Cargando pedidos de tu tienda…</div>',{fullScreen:true});
 const {data,error}=await db.from("pedidos").select("*,detalle_pedido(*)").eq("negocio_id",shop.id).order("creado_en",{ascending:false});
 if(error){notify("No se pudieron cargar los pedidos: "+error.message);const host=$("#modal .modal-content");if(host){host.innerHTML='<div class="empty-products"><h3>No pudimos cargar los pedidos</h3><p>'+esc(error.message)+'</p><button type="button" class="btn btn-outline" id="retrySellerOrders">Reintentar</button></div>';host.querySelector("#retrySellerOrders")?.addEventListener("click",()=>sellerOrders(shop,options))}return}
 const labels={recibido:"Nuevo pedido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",listo_recoger:"Listo para recoger",recogido:"Recogido",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por comprador",cancelado:"Cancelado"};
 const orders=data||[];
 const pickupOrders=orders.filter(o=>o.metodo_entrega==="recogida"&&o.estado==="listo_recoger");
 const trackingByOrder=new Map();
 if(pickupOrders.length){const {data:trackingRows,error:trackingError}=await db.from("order_tracking").select("order_id,status,latitude,longitude,updated_at,expires_at").in("order_id",pickupOrders.map(o=>o.id));if(trackingError)console.warn("Seller pickup tracking:",trackingError.message);(trackingRows||[]).forEach(row=>trackingByOrder.set(String(row.order_id),row))}
 const {data:assignmentRows}=!readOnly&&orders.length?await db.from("delivery_assignments").select("order_id,status").in("order_id",orders.map(o=>o.id)):({data:[]});
 const assignmentByOrder=new Map((assignmentRows||[]).filter(x=>["assigned","accepted","picked_up"].includes(x.status)).map(x=>[String(x.order_id),x]));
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
  const assignmentBlock=!readOnly&&method==="delivery"&&["preparando","en_camino"].includes(o.estado)?(activeAssignment?'<div class="seller-order-section"><b>Reparto</b><span>'+esc(assignmentLabels[activeAssignment.status]||activeAssignment.status)+'</span></div>':'<form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'"><label>Correo de la cuenta del repartidor<input name="courier_email" type="email" required maxlength="254" placeholder="repartidor@correo.com"></label><button type="submit" class="btn btn-outline">Asignar repartidor</button></form>'):"";
  return '<article class="order-card seller-order-card"><div class="seller-order-top"><b>Pedido '+esc(o.id.slice(0,8))+'</b><span class="status">'+esc(labels[o.estado]||o.estado)+'</span></div><p class="seller-order-total">'+money(o.total)+' <small>· Productos '+money(o.subtotal)+' + envío '+money(o.costo_envio)+'</small></p><div class="seller-order-section"><b>Entrega · '+methodName+'</b><span>'+esc(o.nombre_receptor||"Cliente")+' · '+esc(o.municipio||"")+', '+esc(o.departamento||"")+'</span><span>'+esc(o.direccion_texto||"")+'</span>'+(o.colonia?'<span>Colonia: '+esc(o.colonia)+'</span>':"")+(o.referencias?'<span>Referencia: '+esc(o.referencias)+'</span>':"")+'</div><div class="seller-order-section"><b>Productos</b>'+o.detalle_pedido.map(d=>'<span>'+esc(d.nombre_producto)+' × '+esc(d.cantidad)+' · '+money(d.total_linea)+'</span>').join("")+'</div>'+quoteBlock+(o.notas_comprador?'<div class="seller-order-note"><b>Indicaciones del comprador</b><p>'+esc(o.notas_comprador)+'</p></div>':"")+assignmentBlock+pickupTrackingBlock+'<small class="seller-order-date">'+esc(new Date(o.creado_en).toLocaleString("es-SV"))+'</small>'+(choices.length>1?'<label class="seller-order-status-label">Actualizar estado<select data-status="'+esc(o.id)+'">'+choices.map(st=>'<option value="'+esc(st)+'" '+(st===o.estado?"selected":"")+'>'+esc(labels[st]||st)+'</option>').join("")+'</select></label>':method==="encomienda"&&o.estado==="aceptado"?'<small>Envía la propuesta de encomienda para que el comprador confirme el costo.</small>':"")+'</article>';
 }).join(""):'<div class="empty-products"><h3>Aún no tienes pedidos</h3><p>Cuando un cliente compre en tu tienda, aparecerá aquí.</p></div>'));
 $("#refreshSellerOrders")?.addEventListener("click",()=>sellerOrders(shop));
 $("#modal").querySelectorAll("[data-route-estimate]").forEach(element=>renderOrderRouteEstimate(element));
 if(sellerOrderTrackingChannel)db.removeChannel(sellerOrderTrackingChannel);
 sellerOrderTrackingChannel=db.channel("seller-order-tracking-"+String(shop.id)).on("postgres_changes",{event:"*",schema:"public",table:"order_tracking"},payload=>{const orderId=String(payload.new?.order_id||payload.old?.order_id||"");if($("#modal #refreshSellerOrders")&&orders.some(o=>String(o.id)===orderId))sellerOrders(shop,options)}).subscribe();
 $("#modal").querySelectorAll("[data-parcel-quote]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector("button"),fd=new FormData(form);btn.disabled=true;btn.textContent="Enviando…";const {error}=await db.rpc("cotizar_encomienda",{p_pedido_id:form.dataset.parcelQuote,p_empresa:String(fd.get("empresa")).trim(),p_costo:Number(fd.get("costo"))});if(error){notify(error.message||"No se pudo guardar la cotización.");btn.disabled=false;btn.textContent="Enviar propuesta de costo"}else{notify("Propuesta enviada al comprador.");sellerOrders(shop)}});
 $("#modal").querySelectorAll("[data-assign-courier]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button"),email=String(new FormData(form).get("courier_email")||"").trim();button.disabled=true;button.textContent="Asignando…";const {error}=await db.rpc("cercasv_assign_delivery",{p_order_id:form.dataset.assignCourier,p_courier_email:email});if(error){notify(error.message||"No se pudo asignar el repartidor.");button.disabled=false;button.textContent="Asignar repartidor";return}notify("Repartidor asignado correctamente.");sellerOrders(shop,options)});
 $("#modal").querySelectorAll("[data-status]").forEach(select=>select.onchange=async()=>{const currentOrder=orders.find(o=>o.id===select.dataset.status),oldStatus=currentOrder?.estado;select.disabled=true;const {error}=await db.rpc("actualizar_estado_pedido",{p_pedido_id:select.dataset.status,p_nuevo_estado:select.value});if(error){notify(error.message||"No se pudo actualizar el pedido.");select.disabled=false;select.value=oldStatus||select.value}else{notify("Estado del pedido actualizado.");sellerOrders(shop)}});
}
const searchInput=$("#searchInput"),clearSearchButton=$("#clearSearch");function syncSearchClear(){if(clearSearchButton)clearSearchButton.hidden=!String(searchInput?.value||"").length}if(searchInput){searchInput.addEventListener("input",()=>{syncSearchClear();scheduleCatalogFilter()});syncSearchClear()}if(clearSearchButton)clearSearchButton.addEventListener("click",()=>{if(!searchInput)return;searchInput.value="";syncSearchClear();searchInput.focus();filter();loadFeaturedStores()});
$("#cartBtn")?.addEventListener("click",cartModal);$("#loginBtn")?.addEventListener("click",()=>user?accountMenu():authModal());$("#sellerHeroBtn")?.addEventListener("click",()=>user?sellerPanel():authModal());$("#sellerInfoBtn")?.addEventListener("click",()=>user?sellerPanel():authModal());$("#quickSell")?.addEventListener("click",()=>user?sellerPanel():authModal("registro"));$("#bottomHome")?.addEventListener("click",()=>showPage("home"));$("#bottomAccount")?.addEventListener("click",()=>user?showPage("account"):authModal());$("#bottomFavorites")?.addEventListener("click",()=>showPage("favorites"));$("#bottomBusiness")?.addEventListener("click",()=>user&&hasRole("vendedor")?showPage("business"):notify("El apartado Negocio requiere el rol vendedor."));$("#bottomAdmin")?.addEventListener("click",()=>user&&hasRole("admin")?adminPanel():notify("Acceso exclusivo de administrador."));$("#locationBtn")?.addEventListener("click",locationModal);$("#notificationBtn")?.addEventListener("click",notificationModal);saveCart();handlePasswordRecovery().catch(error=>{console.error("Password recovery initialization:",error);notify("No se pudo verificar el enlace de recuperación.")});db.auth.onAuthStateChange((_event,session)=>{const nextUser=session?.user||null;if(buyerOrdersRealtimeUserId&&buyerOrdersRealtimeUserId!==nextUser?.id)stopBuyerOrdersRealtime();user=nextUser;profile=null;profileLoaded=!nextUser;authRefreshVersion++;updateNav();const expectedUserId=nextUser?.id||null;setTimeout(()=>{if((user?.id||null)!==expectedUserId)return;if(expectedUserId)refreshAuth().catch(error=>console.error('Deferred auth refresh:',error));else watchNotifications()},0)});Promise.all([refreshAuth(),load()]).catch(error=>{console.error("App initialization:",error);notify("No se pudo iniciar CercaSV. Recarga e intenta nuevamente.")});

function favoritesModal(){showPage("favorites")}
function ordersModal(){showPage("orders")}
function locationModal(){
 const deps=["Ahuachapán","Santa Ana","Sonsonate","Chalatenango","La Libertad","San Salvador","Cuscatlán","La Paz","San Vicente","Usulután","San Miguel","Morazán","La Unión","Cabañas"];
 const saved=readStoredJSON("cercasv_location",{departamento:"Cabañas",municipio:"Ilobasco"});
 const gpsSaved=saved.mode==="gps"&&saved.latitud!=null&&saved.longitud!=null;
 const options=deps.map(d=>'<option value="'+esc(d)+'" '+(d==="Cabañas"?"":"disabled")+' '+(d==="Cabañas"?"selected":"")+'>'+esc(d)+(d==="Cabañas"?" · Zona activa":" · Próximamente")+'</option>').join("");
 modal("Ubicación de compra",'<form id="locationForm" class="form-grid location-picker-form"><div class="location-current-card"><span class="location-current-icon"><svg class="cs-icon"><use href="#cs-pin"/></svg></span><div><small>Tu zona de compra</small><strong id="locationCurrentSummary">'+esc(saved.municipio||"Ilobasco")+', Cabañas</strong><span>Actualmente disponible en el piloto</span></div></div><label>Departamento<select name="departamento" required>'+options+'</select></label><label>Municipio<input name="municipio" maxlength="80" value="'+esc(saved.municipio||"Ilobasco")+'" placeholder="Ej. Ilobasco" autocomplete="address-level2"></label><div class="location-future-note"><b>Expansión nacional</b><p>Los 14 departamentos estarán disponibles progresivamente. Por ahora solo puedes comprar en Cabañas.</p></div><div class="location-gps-panel"><button type="button" class="btn btn-outline" id="useCurrentLocation"><svg class="cs-icon"><use href="#cs-pin"/></svg> Usar mi ubicación actual</button><label class="location-gps-confirm"><input type="checkbox" id="confirmCabanasGps" '+(gpsSaved?"checked":"")+'> Confirmo que estoy dentro de Cabañas.</label><small id="locationGpsStatus">El GPS se usa para ordenar los negocios de Cabañas por cercanía. No activa cobertura fuera del departamento ni guarda tu ubicación en el perfil.</small></div><button class="btn btn-primary" type="submit">Guardar ubicación</button></form>');
 const form=$("#locationForm");
 $("#useCurrentLocation")?.addEventListener("click",()=>{
  const status=$("#locationGpsStatus"),button=$("#useCurrentLocation"),confirmGps=$("#confirmCabanasGps");
  if(!confirmGps?.checked){if(status)status.textContent="Confirma primero que estás dentro de Cabañas para usar el GPS en esta zona piloto.";return}
  if(!navigator.geolocation){if(status)status.textContent="Este navegador no permite compartir ubicación.";return}
  if(button){button.disabled=true;button.textContent="Obteniendo ubicación…"}
  if(status)status.textContent="Esperando permiso de ubicación…";
  navigator.geolocation.getCurrentPosition(position=>{
   const next={departamento:"Cabañas",municipio:String(form?.elements.municipio?.value||"").trim(),latitud:position.coords.latitude,longitud:position.coords.longitude,mode:"gps"};
   saveStoredJSON("cercasv_location",next);catalogLocation={departamento:"Cabañas",municipio:next.municipio};
   $("#modal")?.remove();document.body.classList.remove("modal-open");loadFeaturedStores({force:true});loadMoreCatalogReset();notify("Ubicación activada. Mostrando negocios de Cabañas por cercanía.");
  },error=>{
   if(button){button.disabled=false;button.innerHTML='<svg class="cs-icon"><use href="#cs-pin"/></svg> Usar mi ubicación actual'}
   if(status)status.textContent=error.code===1?"No diste permiso. Puedes guardar el municipio manualmente.":"No pudimos obtener tu ubicación. Comprueba el GPS e inténtalo de nuevo.";
  },{enableHighAccuracy:false,timeout:12000,maximumAge:300000});
 });
 if(form)form.onsubmit=e=>{
  e.preventDefault();const f=new FormData(form),municipio=String(f.get("municipio")||"").trim();
  const next={departamento:"Cabañas",municipio,mode:"manual"};
  saveStoredJSON("cercasv_location",next);catalogLocation={departamento:"Cabañas",municipio};
  $("#modal")?.remove();document.body.classList.remove("modal-open");loadFeaturedStores({force:true});loadMoreCatalogReset();notify("Ubicación actualizada");
 };
}
function loadMoreCatalogReset(){
 catalogOffset=0;catalogHasMore=true;catalogLoading=false;catalogRequestId++;products=[];loadMoreCatalog();
}
const DEFAULT_NOTIFICATION_PREFERENCES={pedidos:true,promociones:false,novedades:true};
function getNotificationPreferences(){const saved=user?.user_metadata?.preferencias_notificaciones||{};return{pedidos:typeof saved.pedidos==="boolean"?saved.pedidos:DEFAULT_NOTIFICATION_PREFERENCES.pedidos,promociones:typeof saved.promociones==="boolean"?saved.promociones:DEFAULT_NOTIFICATION_PREFERENCES.promociones,novedades:typeof saved.novedades==="boolean"?saved.novedades:DEFAULT_NOTIFICATION_PREFERENCES.novedades}}
function notificationCategory(type){const value=String(type||"").toLowerCase();if(["nuevo_pedido","aceptado","preparando","en_camino","entregado","cancelado","listo_recoger","recogido","costo_acordado","despachado","recibido_comprador","pedido_actualizado"].includes(value)||value.includes("pedido")||value.includes("envio")||value.includes("envío"))return"pedidos";if(value.includes("promo")||value.includes("oferta")||value.includes("descuento")||value.includes("cupon"))return"promociones";return"novedades"}
function notificationPreferencesModal(){
 if(!user){authModal();return}
 const prefs=getNotificationPreferences();
 renderProfileSubpage("Preferencias de notificaciones",'<form id="notificationPreferencesForm" class="notification-preferences-form profile-subpage-form"><p>Elige qué avisos quieres recibir en CercaSV. Tus notificaciones anteriores seguirán guardadas en el historial.</p><label class="notification-preference-option"><span><b>Actualizaciones de pedidos</b><small>Avisos cuando una tienda acepta, prepara, envía o completa tu pedido.</small></span><input type="checkbox" name="pedidos" '+(prefs.pedidos?"checked":"")+'></label><label class="notification-preference-option"><span><b>Promociones y descuentos</b><small>Ofertas, promociones y cupones disponibles.</small></span><input type="checkbox" name="promociones" '+(prefs.promociones?"checked":"")+'></label><label class="notification-preference-option"><span><b>Novedades de CercaSV</b><small>Información general y nuevas funciones de la plataforma.</small></span><input type="checkbox" name="novedades" '+(prefs.novedades?"checked":"")+'></label><small class="notification-preferences-note">Estas opciones controlan los avisos emergentes dentro de CercaSV. No eliminan el historial ni cambian el estado de tus pedidos.</small><button class="btn btn-primary" id="saveNotificationPreferences" type="submit">Guardar preferencias</button></form>',screen=>{
  const form=screen.querySelector("#notificationPreferencesForm");
  form.onsubmit=async e=>{e.preventDefault();const button=screen.querySelector("#saveNotificationPreferences"),next={pedidos:form.elements.pedidos.checked,promociones:form.elements.promociones.checked,novedades:form.elements.novedades.checked};button.disabled=true;button.textContent="Guardando…";try{const {data,error}=await db.auth.updateUser({data:{preferencias_notificaciones:next}});if(error)throw error;user=data.user||user;notify("Preferencias de notificaciones guardadas.");showPage("account")}catch(error){notify("No se pudieron guardar las preferencias: "+(error?.message||"Error de conexión"));button.disabled=false;button.textContent="Guardar preferencias"}};
 });
}
async function notificationModal(){
 if(!user){authModal();return}
 modal("Notificaciones",'<div class="profile-notifications"><div id="notificationList"><p class="admin-empty">Cargando notificaciones…</p></div></div>',{fullScreen:false});
 const screen=$("#modal .modal-content");
 if(!screen)return;
 const host=screen.querySelector("#notificationList");
  const draw=async()=>{
   host.innerHTML='<p class="admin-empty">Cargando notificaciones…</p>';
   const {data,error}=await db.from("notificaciones").select("id,pedido_id,tipo,titulo,mensaje,leida,creado_en").eq("usuario_id",user.id).order("creado_en",{ascending:false}).limit(100);
   if(error){host.innerHTML='<p class="admin-empty">No se pudieron cargar las notificaciones: '+esc(error.message)+'</p><button class="btn btn-outline" id="retryNotifications">Reintentar</button>';host.querySelector("#retryNotifications")?.addEventListener("click",draw);return}
   const items=data||[],unread=items.filter(n=>!n.leida).length;notificationUnread=unread;updateNotificationBadge();
   const rows=items.map(n=>'<article class="notification-item '+(n.leida?"read":"unread")+'"><span class="notification-dot"></span><div><b>'+esc(n.titulo)+'</b><p>'+esc(n.mensaje)+'</p><small>'+esc(new Date(n.creado_en).toLocaleString("es-SV"))+'</small></div><button class="notification-read" data-read="'+esc(n.id)+'" aria-label="'+(n.leida?"Notificación leída":"Marcar como leída")+'" '+(n.leida?"disabled":"")+'>'+(n.leida?"✓":"○")+'</button></article>').join("");
   host.innerHTML='<div class="notification-head"><p>'+items.length+' avisos · '+unread+' sin leer</p>'+(unread?'<button class="btn btn-outline" id="readAllNotifications">Marcar todo leído</button>':"")+'</div>'+(rows||'<div class="empty-products"><h3>Aún no tienes notificaciones</h3><p>Recibirás avisos cuando una tienda actualice tus pedidos.</p></div>');
   host.querySelector("#readAllNotifications")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;const {error}=await db.from("notificaciones").update({leida:true}).eq("usuario_id",user.id).eq("leida",false);if(error){notify("No se pudieron marcar: "+error.message);button.disabled=false;return}refreshNotificationCount();draw()});
   host.querySelectorAll("[data-read]").forEach(b=>b.addEventListener("click",async()=>{b.disabled=true;const {error}=await db.from("notificaciones").update({leida:true}).eq("id",b.dataset.read).eq("usuario_id",user.id);if(error){notify("No se pudo marcar: "+error.message);b.disabled=false;return}refreshNotificationCount();draw()}));
  };
 draw();
}

async function refreshAccountFavoriteCache(){
 const expectedId=user?.id||null;
 if(!expectedId){accountFavoriteIds=new Set();return}
 const {data,error}=await db.from("favoritos").select("producto_id").eq("usuario_id",expectedId);
 if(error){console.warn("Refresh account favorites:",error);return}
 if(user?.id!==expectedId)return;
 accountFavoriteIds=new Set((data||[]).map(x=>String(x.producto_id)));
 if($("#emptyState"))render(products);
}
async function toggleFavorite(productId){
 const id=String(productId||"");if(!id)return null;
 if(!user){let ids=readStoredArray("cercasv_favorites").map(String);const saved=!ids.includes(id);ids=saved?[...ids,id]:ids.filter(x=>x!==id);if(!saveStoredJSON("cercasv_favorites",ids)){notify("No se pudo guardar el favorito en este dispositivo.");return null}notify(saved?"Añadido a favoritos":"Quitado de favoritos");return saved}
 const {data:existing,error:readError}=await db.from("favoritos").select("id").eq("usuario_id",user.id).eq("producto_id",id).maybeSingle();
 if(readError){console.error("Read favorite:",readError);notify("No se pudo actualizar el favorito.");return null}
 if(existing){const {error}=await db.from("favoritos").delete().eq("id",existing.id).eq("usuario_id",user.id);if(error){console.error("Delete favorite:",error);notify("No se pudo quitar el favorito.");return null}accountFavoriteIds.delete(id);notify("Quitado de favoritos");return false}
 const {error}=await db.from("favoritos").insert({usuario_id:user.id,producto_id:id});
 if(error){console.error("Insert favorite:",error);notify("No se pudo guardar el favorito.");return null}
 accountFavoriteIds.add(id);notify("Añadido a favoritos");return true;
}
async function loadFavoritesPage(screen){
 const localIds=readStoredArray("cercasv_favorites").map(String);
 screen.innerHTML='<button type="button" class="storefront-back favorites-back" id="favoritesBack">← Volver a Mi perfil</button><div class="page-heading"><div class="page-icon">♡</div><div><h1>Mis favoritos</h1><p>Tu colección de productos guardados</p></div></div><div class="favorites-loading" role="status">Cargando tus favoritos…</div>';
 screen.querySelector("#favoritesBack")?.addEventListener("click",()=>showPage("account"));
 let ids=[];
 if(user){
  if(localIds.length){
   const {error}=await db.from("favoritos").upsert(localIds.map(producto_id=>({usuario_id:user.id,producto_id})),{onConflict:"usuario_id,producto_id",ignoreDuplicates:true});
   if(error)console.warn("Migrate local favorites:",error);else saveStoredJSON("cercasv_favorites",[]);
  }
  const {data,error}=await db.from("favoritos").select("producto_id,creado_en").eq("usuario_id",user.id).order("creado_en",{ascending:false});
  if(error){console.error("Load favorites:",error);screen.querySelector(".favorites-loading").innerHTML='No se pudieron cargar tus favoritos.<br><button type="button" class="btn btn-outline" id="favRetry">Reintentar</button>';screen.querySelector("#favRetry")?.addEventListener("click",()=>loadFavoritesPage(screen));return}
  ids=(data||[]).map(x=>String(x.producto_id));accountFavoriteIds=new Set(ids);
 }else ids=localIds;
 if(!ids.length){screen.innerHTML='<button type="button" class="storefront-back favorites-back" id="favoritesBack">← Volver a Mi perfil</button><div class="page-heading"><div class="page-icon">♡</div><div><h1>Mis favoritos</h1><p>Tu colección de productos guardados</p></div></div><div class="empty-products favorite-empty"><div class="big">♡</div><h3>Aún no tienes favoritos</h3><p>Guarda productos desde el catálogo y aparecerán aquí.</p><button class="btn btn-primary" id="favGoHome">Explorar productos</button></div>';screen.querySelector("#favoritesBack")?.addEventListener("click",()=>showPage("account"));$("#favGoHome")?.addEventListener("click",()=>showPage("home"));return}
 const {data,error}=await db.from("productos").select("id,negocio_id,nombre,descripcion,precio,stock,activo,unidad_medida,imagen_url,imagenes,negocios(id,nombre)").in("id",ids);
 if(error){console.error("Load favorite products:",error);screen.innerHTML='<button type="button" class="storefront-back favorites-back" id="favoritesBack">← Volver a Mi perfil</button><div class="empty-products"><h3>No se pudieron cargar los favoritos</h3><p>Comprueba tu conexión e inténtalo nuevamente.</p><button class="btn btn-outline" id="favRetry">Reintentar</button></div>';screen.querySelector("#favoritesBack")?.addEventListener("click",()=>showPage("account"));$("#favRetry")?.addEventListener("click",()=>loadFavoritesPage(screen));return}
 const byId=new Map((data||[]).map(p=>[String(p.id),p]));
 const cards=ids.map(id=>byId.get(id)||null);
 screen.innerHTML='<button type="button" class="storefront-back favorites-back" id="favoritesBack">← Volver a Mi perfil</button><div class="page-heading"><div class="page-icon">♡</div><div><h1>Mis favoritos</h1><p>'+ids.length+' producto'+(ids.length===1?"":"s")+' guardado'+(ids.length===1?"":"s")+'</p></div></div><div class="favorites-grid">'+cards.map((p,i)=>p?'<article class="favorite-card"><button type="button" class="favorite-image favorite-open" data-fav-detail="'+esc(p.id)+'" aria-label="Ver '+esc(p.nombre)+'">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async">':'<span>🛍️</span>')+'</button><div class="favorite-content"><small>'+esc(p.negocios?.nombre||"Tienda local")+'</small><h3>'+esc(p.nombre)+'</h3><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida)+'</strong><p class="favorite-stock">'+(Number(p.stock)>0?"Disponible · "+formatQuantity(p.stock,p.unidad_medida):"Agotado temporalmente")+'</p><div class="favorite-actions"><button type="button" class="btn btn-primary favorite-add" data-fav-add="'+esc(p.id)+'" '+(Number(p.stock)<=0?"disabled":"")+'>Agregar</button><button type="button" class="btn btn-outline favorite-remove" data-removefav="'+esc(p.id)+'">Quitar</button></div></div></article>':'<article class="favorite-card favorite-unavailable"><div class="favorite-image"><span>🛍️</span></div><div class="favorite-content"><small>Producto no disponible</small><h3>Este producto ya no aparece en el catálogo</h3><p>El favorito se conserva en tu lista. Puedes quitarlo cuando quieras.</p><button type="button" class="btn btn-outline favorite-remove" data-removefav="'+esc(ids[i])+'">Quitar</button></div></article>').join("")+'</div>';
 screen.querySelector("#favoritesBack")?.addEventListener("click",()=>showPage("account"));
 screen.querySelectorAll("[data-removefav]").forEach(b=>b.onclick=async()=>{b.disabled=true;const id=String(b.dataset.removefav);if(user){const {error}=await db.from("favoritos").delete().eq("usuario_id",user.id).eq("producto_id",id);if(error){console.error("Remove favorite:",error);notify("No se pudo quitar el favorito.");b.disabled=false;return}}else{saveStoredJSON("cercasv_favorites",readStoredArray("cercasv_favorites").filter(x=>String(x)!==id))}notify("Favorito eliminado");loadFavoritesPage(screen)});
 screen.querySelectorAll("[data-fav-add]").forEach(b=>b.onclick=()=>{const p=byId.get(String(b.dataset.favAdd));if(p)addCart(p)});
 screen.querySelectorAll("[data-fav-detail]").forEach(b=>b.onclick=()=>{const p=byId.get(String(b.dataset.favDetail));if(p)productDetail(p)});
}

function renderStandaloneSubpage(title,html,onReady){
 const main=$("main.wrap");
 if(!main){notify("No se pudo abrir este apartado.");return}
 let screen=$("#pageScreen");
 if(!screen){screen=document.createElement("section");screen.id="pageScreen";screen.className="page-screen";main.appendChild(screen)}
 document.body.classList.remove("profile-mode","account-page-mode","orders-page-mode");
 main.querySelectorAll(":scope > :not(#pageScreen)").forEach(node=>node.hidden=true);
 screen.hidden=false;
 screen.innerHTML='<section class="profile-subpage"><div class="profile-page-toolbar"><button type="button" class="btn btn-outline" id="standaloneSubpageBack">← Volver al inicio</button><span>'+esc(title)+'</span></div><div class="profile-subpage-content">'+html+'</div></section>';
 screen.querySelector("#standaloneSubpageBack")?.addEventListener("click",()=>showPage("home"));
 if(typeof onReady==="function")onReady(screen);
}
function renderProfileSubpage(title,html,onReady){
 const main=$("main.wrap");
 if(!main){notify("No se pudo abrir este apartado.");return}
 let screen=$("#pageScreen");
 if(!screen){screen=document.createElement("section");screen.id="pageScreen";screen.className="page-screen";main.appendChild(screen)}
 document.body.classList.add("profile-mode","account-page-mode");
 main.querySelectorAll(":scope > :not(#pageScreen)").forEach(node=>node.hidden=true);
 screen.hidden=false;
 screen.innerHTML='<section class="profile-subpage"><div class="profile-page-toolbar"><button type="button" class="btn btn-outline" id="profileSubpageBack">← Mi perfil</button><span>'+esc(title)+'</span></div><div class="profile-subpage-content">'+html+'</div></section>';
 screen.querySelector("#profileSubpageBack")?.addEventListener("click",()=>showPage("account"));
 if(typeof onReady==="function")onReady(screen);
}
function showPage(page){const main=$("main.wrap");if(!main)return;let screen=$("#pageScreen");if(!screen){screen=document.createElement("section");screen.id="pageScreen";screen.className="page-screen";main.appendChild(screen)}const home=[...main.children].filter(x=>x!==screen);home.forEach(x=>x.hidden=page!=="home");screen.hidden=page==="home";if(page==="account"&&!user){document.body.classList.add("profile-mode","account-page-mode");document.querySelectorAll(".search,.quick-links").forEach(x=>x.hidden=true);document.querySelectorAll(".bottom-tab").forEach(x=>x.classList.remove("active"));activeWorkspaceTab="cuenta";screen.innerHTML='<div class="profile-page-toolbar"><button type="button" class="btn btn-outline" id="profileBackHome">← Volver al inicio</button><span>Mi cuenta</span></div><section class="guest-account-hero"><div class="page-icon">♙</div><span class="eyebrow">TU PERFIL EN CERCASV</span><h1>Compra y sigue tus pedidos desde una sola cuenta.</h1><p>Inicia sesión para consultar tus compras, guardar favoritos y administrar tus direcciones. Si aún no tienes cuenta, puedes crearla gratis.</p><div class="guest-account-actions"><button type="button" class="btn btn-primary" id="guestLogin">Iniciar sesión</button><button type="button" class="btn btn-outline" id="guestRegister">Crear cuenta</button></div></section>';document.querySelector('[data-workspace-tab="cuenta"]')?.classList.add("active");$("#guestLogin")?.addEventListener("click",()=>authModal("login"));$("#guestRegister")?.addEventListener("click",()=>authModal("registro"));$("#profileBackHome")?.addEventListener("click",()=>showPage("home"));return}const profileMode=["account","business","orders","favorites"].includes(page);document.body.classList.toggle("profile-mode",profileMode);document.body.classList.toggle("account-page-mode",["account","orders"].includes(page));document.body.classList.toggle("orders-page-mode",page==="orders");[".search",".quick-links"].forEach(sel=>document.querySelector(sel)?.toggleAttribute("hidden",profileMode));document.querySelectorAll(".bottom-tab").forEach(x=>x.classList.remove("active"));const tabKey=({home:"inicio",orders:"pedidos",favorites:"cuenta",account:"cuenta",business:"resumen"}[page]);if(tabKey&&activeWorkspace==="comprador"&&["inicio","pedidos","cuenta"].includes(tabKey))activeWorkspaceTab=tabKey;const active=tabKey?document.querySelector('[data-workspace-tab="'+tabKey+'"]'):$("#bottom"+({home:"Home",favorites:"Favorites",account:"Account",business:"Business"}[page]));active?.classList.add("active");if(page==="home")return;if(page==="orders"){buyerOrdersPage();return}if(page==="account"){const name=profile?.nombre_completo||user?.user_metadata?.nombre_completo||"Cliente CercaSV",verified=user?.email_confirmed_at||user?.confirmed_at;screen.innerHTML='<div class="profile-page-toolbar"><button type="button" class="btn btn-outline" id="profileBackHome">← Volver al inicio</button><span>Mi cuenta</span></div><section class="profile-hero"><div class="profile-hero-title"><span>Mi perfil</span><small>Administra tu cuenta y tus preferencias</small></div><div class="profile-card"><div class="profile-avatar" id="profileAvatar">'+(user?.user_metadata?.avatar_url?'<img src="'+esc(user.user_metadata.avatar_url)+'" alt="Foto de perfil">':esc((name.trim()[0]||"C").toUpperCase()))+'<button id="profileCamera" aria-label="Cambiar foto"><svg class="cs-icon"><use href="#cs-user"/></svg></button></div><div class="profile-main"><strong>'+esc(name)+'</strong><span>'+esc(user?.email||"")+'</span><small class="profile-verification">'+(verified?'✓ Cuenta verificada':'● Cuenta activa')+'</small><small class="profile-phone">'+(user?.user_metadata?.telefono?'Tel. '+esc(user.user_metadata.telefono):"Agrega tu teléfono de contacto")+'</small></div><button class="btn btn-outline profile-edit" id="pageEditProfile">✎ Editar perfil</button></div></section><section class="profile-section profile-access-section"><h2><span>⌂</span> Tus accesos</h2><div class="profile-access-grid"><button id="pageWorkspaces" class="profile-access-card"><span class="profile-access-icon">▦</span><b>Mi espacio</b><small>Cambiar entre tus espacios autorizados</small><i>›</i></button><button id="pageFavs" class="profile-access-card"><span class="profile-access-icon">♡</span><b>Mis favoritos</b><small>Productos que guardaste</small><i>›</i></button></div></section><section class="profile-section"><h2><span>⌖</span> Entrega y compras</h2><div class="profile-settings"><button id="pageAddresses"><span>⌖</span><div><b>Mis direcciones</b><small>Gestiona tus direcciones de entrega</small></div><i>›</i></button><button id="pagePayments"><span>＄</span><div><b>Pago en tus compras</b><small>Consulta cómo pagar tus pedidos</small></div><i>›</i></button></div></section><section class="profile-section"><h2><span>⚙</span> Avisos y seguridad</h2><div class="profile-settings"><button id="pageNotifs"><span>♧</span><div><b>Notificaciones</b><small>Consulta avisos y cambios de tus pedidos</small></div><i>›</i></button><button id="pageNotificationPrefs"><span>⚙</span><div><b>Preferencias de notificaciones</b><small>Elige qué avisos deseas recibir</small></div><i>›</i></button><button id="pageSecurity"><span>✓</span><div><b>Seguridad</b><small>Contraseña y verificación de cuenta</small></div><i>›</i></button></div></section><section class="profile-section"><h2><span>?</span> Ayuda</h2><div class="profile-settings"><button id="pageSupport"><span>?</span><div><b>Centro de ayuda</b><small>Preguntas frecuentes y contacto</small></div><i>›</i></button></div></section><section class="profile-seller-banner"><div class="seller-store-icon">▤</div><div><b>¿Quieres vender<br>en CercaSV?</b><small>Crea tu tienda y publica tus productos para llegar a más clientes en El Salvador.</small></div><button id="profileSell">Comenzar a vender →</button></section><button class="btn btn-outline profile-logout" id="pageSignOut">⇥ Cerrar sesión</button>';if(hasRole("vendedor"))screen.querySelector(".profile-seller-banner")?.remove();const riderSection=document.createElement("section");riderSection.className="profile-section rider-profile-section";riderSection.innerHTML='<h2><span>🚲</span> Repartos en CercaSV</h2><div class="profile-seller-banner rider-profile-banner"><div class="seller-store-icon">🚲</div><div><b>¿Quieres ser repartidor?</b><small>Registra tus datos y documentos para solicitar acceso al equipo de entregas.</small></div><button id="profileRider">Solicitar acceso →</button></div>';screen.querySelector(".profile-hero")?.after(riderSection);if(hasRole("repartidor"))riderSection.querySelector("small").textContent="Tu acceso de repartidor está habilitado. Consulta tus entregas desde Mi espacio.";const bind=(id,fn)=>{const el=$("#"+id);if(el)el.onclick=fn};bind("profileBackHome",()=>showPage("home"));bind("profileRider",riderApplicationPanel);bind("pageEditProfile",profilePanel);bind("pageWorkspaces",workspaceSelector);bind("pageOrders",()=>showPage("orders"));bind("pageFavs",()=>showPage("favorites"));bind("pageNotifs",notificationModal);bind("pageNotificationPrefs",notificationPreferencesModal);bind("pageAddresses",addressPanel);bind("pageSecurity",()=>renderProfileSubpage("Seguridad",'<div class="account-info-panel"><b>Protege el acceso a tu cuenta</b><p>Solicita un enlace seguro para restablecer la contraseña asociada a tu correo.</p><button class="btn btn-primary" id="securityRecover">Enviar enlace de recuperación</button></div>',screen=>{screen.querySelector("#securityRecover")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;button.textContent="Enviando…";try{const {error}=await db.auth.resetPasswordForEmail(user.email,{redirectTo:window.location.origin});if(error)throw error;button.textContent="Solicitud enviada";notify("Si tu correo está registrado, recibirás el enlace de recuperación.")}catch(error){notify("No se pudo enviar el enlace: "+(error?.message||"Error de conexión"));button.disabled=false;button.textContent="Enviar enlace de recuperación"}})}));bind("pagePayments",()=>renderProfileSubpage("Pago en tus compras",'<div class="account-info-panel"><b>Pago en efectivo</b><p>Por ahora, CercaSV trabaja con pago en efectivo. No se aceptan tarjetas ni pagos integrados dentro de la aplicación.</p><div class="account-info-row"><strong>Delivery</strong><span>Prepara el efectivo para pagar al recibir tu pedido, según la confirmación del negocio.</span></div><div class="account-info-row"><strong>Recogida</strong><span>Paga en efectivo al retirar tu pedido en el negocio.</span></div><small>Confirma siempre el total y el costo de envío antes de finalizar la compra.</small></div>'));bind("pageSupport",()=>renderProfileSubpage("Centro de ayuda",'<div class="support-center"><p>Resuelve dudas frecuentes sobre tus compras y tu cuenta.</p><details><summary>¿Cómo puedo seguir mi pedido?</summary><p>Entra en Mis pedidos para consultar el estado, el método de entrega y las actualizaciones de cada tienda.</p></details><details><summary>¿Cómo cambio mi dirección?</summary><p>Abre Mis direcciones, selecciona la dirección que deseas editar o agrega una nueva. Puedes establecer una como predeterminada.</p></details><details><summary>¿Cómo se realiza el pago?</summary><p>Por ahora, el pago es en efectivo. En delivery pagas al recibir el pedido y en recogida al retirar, según las condiciones confirmadas por el negocio.</p></details><details><summary>¿Cómo cambio mi contraseña?</summary><p>Entra en Seguridad y solicita un enlace de recuperación al correo asociado a tu cuenta.</p></details><div class="support-options"><button class="btn btn-primary" id="supportOrders">Consultar mis pedidos</button><button class="btn btn-outline" id="supportAccount">Actualizar mis datos</button></div></div>',screen=>{screen.querySelector("#supportOrders")?.addEventListener("click",()=>showPage("orders"));screen.querySelector("#supportAccount")?.addEventListener("click",profilePanel)}));bind("supportOrders",()=>showPage("orders"));bind("supportAccount",profilePanel);bind("profileCamera",()=>renderProfileSubpage("Foto de perfil",'<div class="account-info-panel profile-photo-editor"><div class="profile-photo-current">'+(user?.user_metadata?.avatar_url?'<img src="'+esc(user.user_metadata.avatar_url)+'" alt="Foto actual">':'<span>Sin foto</span>')+'</div><p>Selecciona JPG, PNG o WebP de hasta 10 MB. La imagen se optimizará automáticamente a un máximo de 1200 × 1200 px.</p><label for="profilePhotoInput">Seleccionar fotografía</label><input id="profilePhotoInput" type="file" accept="image/jpeg,image/png,image/webp"><button type="button" class="btn btn-primary" id="saveProfilePhoto" disabled>Guardar fotografía</button></div>',screen=>{const photoInput=screen.querySelector("#profilePhotoInput"),saveButton=screen.querySelector("#saveProfilePhoto");let selectedFile=null;photoInput?.addEventListener("change",()=>{selectedFile=photoInput.files?.[0]||null;if(!selectedFile){saveButton.disabled=true;return}if(!["image/jpeg","image/png","image/webp"].includes(selectedFile.type)||selectedFile.size>10*1024*1024){notify("Usa JPG, PNG o WebP de máximo 10 MB.");photoInput.value="";selectedFile=null;saveButton.disabled=true;return}saveButton.disabled=false});saveButton?.addEventListener("click",async()=>{if(!selectedFile||!user||saveButton.disabled)return;saveButton.disabled=true;saveButton.textContent="Optimizando…";let file=selectedFile,bitmap=null,uploadedPath=null;try{if(typeof createImageBitmap==="function"){try{bitmap=await createImageBitmap(file);const maxDimension=1200,scale=Math.min(1,maxDimension/Math.max(bitmap.width,bitmap.height)),width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale)),canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;const context=canvas.getContext("2d");if(context){context.drawImage(bitmap,0,0,width,height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.86));if(blob&&blob.size>0)file=new File([blob],"avatar.webp",{type:"image/webp",lastModified:Date.now()})}}catch(error){console.warn("No se pudo optimizar la foto; se subirá el archivo original.",error)}finally{if(bitmap)bitmap.close()}}saveButton.textContent="Subiendo…";const ext=file.type==="image/webp"?"webp":file.type==="image/png"?"png":"jpg",path=user.id+"/"+Date.now()+"-"+(typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():"avatar")+"."+ext;const {error:uploadError}=await db.storage.from("avatars").upload(path,file,{cacheControl:"3600",upsert:false,contentType:file.type});if(uploadError)throw uploadError;uploadedPath=path;saveButton.textContent="Guardando…";const {data}=db.storage.from("avatars").getPublicUrl(path);const oldPath=user.user_metadata?.avatar_path;const update=await db.auth.updateUser({data:{avatar_url:data.publicUrl,avatar_path:path}});if(update.error)throw update.error;user=update.data.user||user;uploadedPath=null;let cleanupWarning=false;if(oldPath&&oldPath!==path){const {error:removeError}=await db.storage.from("avatars").remove([oldPath]);if(removeError){cleanupWarning=true;console.warn("La foto anterior no pudo eliminarse del almacenamiento:",removeError)}}selectedFile=null;photoInput.value="";notify(cleanupWarning?"Foto actualizada. No se pudo eliminar la fotografía anterior.":"Foto de perfil actualizada.");showPage("account")}catch(error){if(uploadedPath){const {error:cleanupError}=await db.storage.from("avatars").remove([uploadedPath]);if(cleanupError)console.warn("No se pudo limpiar el archivo de foto incompleto:",cleanupError)}notify("No se pudo actualizar la foto: "+(error?.message||"Error de conexión"));saveButton.disabled=false;saveButton.textContent="Guardar fotografía"}})}));bind("profileSell",()=>user?sellerPanel():authModal("registro"));bind("pageSignOut",()=>renderProfileSubpage("Cerrar sesión",'<div class="account-info-panel"><b>¿Quieres cerrar tu sesión?</b><p>Se cerrará el acceso de esta cuenta en este dispositivo.</p><div class="profile-signout-actions"><button type="button" class="btn btn-outline" id="cancelSignOut">Cancelar</button><button type="button" class="btn btn-primary" id="confirmSignOut">Cerrar sesión</button></div></div>',screen=>{screen.querySelector("#cancelSignOut")?.addEventListener("click",()=>showPage("account"));screen.querySelector("#confirmSignOut")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;button.textContent="Cerrando…";const {error}=await db.auth.signOut();if(error){notify(error.message);button.disabled=false;button.textContent="Cerrar sesión";return}user=null;profile=null;updateNav();showPage("home");notify("Sesión cerrada")})}));return}if(page==="favorites"){loadFavoritesPage(screen);return}if(page==="business"){screen.innerHTML='<div class="page-heading"><div class="page-icon">▣</div><div><h1>Mi negocio</h1><p>Panel de vendedor</p></div></div><div id="businessContent" class="business-dashboard"><p>Consultando tu negocio…</p></div>';renderBusinessPage(screen);return}}

function editBusinessStore(shop,screen){
 const logo=shop.logo_url||"",cover=shop.portada_url||"";
 modal("Personalizar mi tienda",'<form id="businessBrandForm" class="form-grid business-brand-form"><p>Esta información aparecerá en la tienda pública que ven tus clientes.</p><label>Nombre del negocio<input name="nombre" required maxlength="100" value="'+esc(shop.nombre||"")+'"></label><label>Descripción<textarea name="descripcion" maxlength="600" placeholder="Cuéntales a tus clientes qué ofrece tu negocio">'+esc(shop.descripcion||"")+'</textarea></label><label>Categoría<select name="categoria">'+["Tecnología","Ropa y calzado","Hogar","Comida","Belleza","Artesanías","Hobbies y más","Otros"].map(x=>'<option '+(shop.categoria===x?"selected":"")+'>'+x+'</option>').join("")+'</select></label><div class="business-brand-upload"><label for="businessLogoFile">Logotipo de la tienda</label><div class="business-logo-preview" id="businessLogoPreview">'+(logo?'<img src="'+esc(logo)+'" alt="Logotipo actual">':'<span>Logo</span>')+'</div><input id="businessLogoFile" type="file" accept="image/png,image/jpeg,image/webp"><small>PNG, JPG o WebP · máximo 5 MB</small></div><div class="business-brand-upload"><label for="businessCoverFile">Portada de la tienda</label><div class="business-cover-preview" id="businessCoverPreview" '+(cover?'style="background-image:url(&quot;'+esc(cover)+'&quot;)"':'')+'></div><input id="businessCoverFile" type="file" accept="image/png,image/jpeg,image/webp"><small>Imagen horizontal recomendada · máximo 5 MB</small></div><label>Teléfono de contacto<input name="telefono" type="tel" maxlength="30" value="'+esc(shop.telefono||"")+'"></label><label>Dirección del establecimiento<input name="direccion_texto" maxlength="300" required placeholder="Calle, avenida, local o punto de referencia" value="'+esc(shop.direccion_texto||"")+'"></label><label>Horario de atención<textarea name="horario_atencion" maxlength="500" required placeholder="Ej. Lunes a sábado, 7:00 a. m. a 5:00 p. m.">'+esc(shop.horario_atencion||"")+'</textarea></label><fieldset class="delivery-method-choices"><legend>Métodos de entrega</legend><label><input type="checkbox" name="metodos_entrega" value="recogida" '+((shop.metodos_entrega||(shop.modalidad_atencion==="delivery"?["delivery"]:shop.modalidad_atencion==="recogida"?["recogida"]:["delivery","recogida"])).includes("recogida")?"checked":"")+' > Recogida en local</label><label><input type="checkbox" name="metodos_entrega" value="delivery" '+((shop.metodos_entrega||(shop.modalidad_atencion==="delivery"?["delivery"]:shop.modalidad_atencion==="recogida"?["recogida"]:["delivery","recogida"])).includes("delivery")?"checked":"")+' > Delivery</label><label><input type="checkbox" name="metodos_entrega" value="encomienda" '+((shop.metodos_entrega||[]).includes("encomienda")?"checked":"")+' > Envío por encomienda</label></fieldset><button class="btn btn-primary" id="saveBusinessBrand">Guardar cambios</button></form>',{fullScreen:true});
 const form=$("#businessBrandForm"),logoInput=$("#businessLogoFile"),coverInput=$("#businessCoverFile");
 let logoFile=null,coverFile=null;
 const previewFile=(input,target,kind)=>{const file=input.files?.[0];if(!file)return;if(!["image/jpeg","image/png","image/webp"].includes(file.type)){notify("Usa una imagen PNG, JPG o WebP.");input.value="";return}if(file.size>5*1024*1024){notify("Cada imagen debe pesar máximo 5 MB.");input.value="";return}const url=URL.createObjectURL(file);if(kind==="logo"){logoFile=file;target.innerHTML='<img src="'+url+'" alt="Vista previa del logotipo">'}else{coverFile=file;target.style.backgroundImage='url("'+url+'")'}};
 logoInput.onchange=()=>previewFile(logoInput,$("#businessLogoPreview"),"logo");
 coverInput.onchange=()=>previewFile(coverInput,$("#businessCoverPreview"),"cover");
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveBusinessBrand");btn.disabled=true;btn.textContent="Guardando…";const fd=new FormData(form);if(!fd.getAll("metodos_entrega").length){notify("Selecciona al menos un método de entrega.");btn.disabled=false;btn.textContent="Guardar cambios";return}const payload={nombre:String(fd.get("nombre")).trim(),descripcion:String(fd.get("descripcion")||"").trim(),categoria:fd.get("categoria"),telefono:String(fd.get("telefono")||"").trim(),direccion_texto:String(fd.get("direccion_texto")||"").trim(),horario_atencion:String(fd.get("horario_atencion")||"").trim(),metodos_entrega:fd.getAll("metodos_entrega"),modalidad_atencion:(fd.getAll("metodos_entrega").includes("delivery")&&fd.getAll("metodos_entrega").includes("recogida")?"ambas":fd.getAll("metodos_entrega").includes("delivery")?"delivery":"recogida")};for(const [kind,file] of [["logo",logoFile],["portada",coverFile]]){if(!file)continue;const path=shop.id+"/"+kind+"/"+Date.now()+"-"+crypto.randomUUID()+"."+file.type.split("/")[1].replace("jpeg","jpg");const {data:uploaded,error:uploadError}=await db.storage.from("tiendas").upload(path,file,{contentType:file.type,cacheControl:"31536000",upsert:false});if(uploadError){notify("No se pudo subir "+(kind==="logo"?"el logotipo":"la portada")+": "+uploadError.message);btn.disabled=false;btn.textContent="Guardar cambios";return}const {data:publicData}=db.storage.from("tiendas").getPublicUrl(uploaded.path);payload[kind==="logo"?"logo_url":"portada_url"]=publicData.publicUrl}
 const {error}=await db.from("negocios").update(payload).eq("id",shop.id);if(error){notify("No se pudieron guardar los cambios: "+error.message);btn.disabled=false;btn.textContent="Guardar cambios";return}$("#modal")?.remove();document.body.classList.remove("modal-open");storeCache.delete(String(shop.id));notify("Los datos, horario, dirección y apariencia de tu tienda se actualizaron");await renderBusinessPage(screen)
 };
}

async function manageBusinessMembers(shop,screen){
 const role=shop?._membershipRole;
 if(!["owner","admin"].includes(role)){notify("Solo el propietario o administrador puede gestionar colaboradores.");return}
 const loadMembers=async()=>{
  const {data:members,error}=await db.from("business_memberships").select("id,user_id,role,active,created_at").eq("business_id",shop.id).order("created_at",{ascending:true});
  if(error)throw error;
  const ids=[...new Set((members||[]).map(x=>x.user_id))];
  let profiles=[];
  if(ids.length){const result=await db.from("perfiles").select("id,nombre_completo,correo").in("id",ids);if(result.error)throw result.error;profiles=result.data||[]}
  const byId=new Map(profiles.map(p=>[String(p.id),p]));
  return (members||[]).map(m=>({...m,profile:byId.get(String(m.user_id))||null}));
 };
 const render=async()=>{
  const host=$("#businessMembersList");if(!host)return;
  host.innerHTML='<p class="admin-empty">Cargando colaboradores…</p>';
  let members;
  try{members=await loadMembers()}catch(error){host.innerHTML='<p class="admin-empty">No se pudieron cargar los colaboradores: '+esc(error.message)+'</p>';return}
  const roles={owner:"Propietario",admin:"Administrador",operator:"Operaciones",inventory:"Inventario",orders:"Pedidos",finance:"Finanzas"};
  host.innerHTML=members.map(m=>{
   const owner=m.role==="owner";
   const name=m.profile?.nombre_completo||"Usuario";
   const email=m.profile?.correo||("Cuenta "+String(m.user_id).slice(0,8));
   return '<article class="business-member-row" data-member="'+esc(m.id)+'"><div class="business-member-identity"><b>'+esc(name)+'</b><small>'+esc(email)+'</small></div><div class="business-member-controls">'+(owner?'<span class="business-member-owner">Propietario</span>':'<label class="business-member-role"><span>Permiso</span><select data-member-role="'+esc(m.id)+'">'+["admin","operator","inventory","orders","finance"].map(r=>'<option value="'+r+'" '+(m.role===r?"selected":"")+'>'+roles[r]+'</option>').join("")+'</select></label>')+'<label class="business-member-active"><input type="checkbox" data-member-active="'+esc(m.id)+'" '+(m.active?"checked":"")+(owner?" disabled":"")+'> Activo</label>'+(!owner?'<button type="button" class="btn btn-outline" data-member-remove="'+esc(m.id)+'">Quitar</button>':'')+'</div></article>';
  }).join("")||'<p class="admin-empty">Todavía no hay colaboradores en este negocio.</p>';
  host.querySelectorAll("[data-member-role]").forEach(el=>el.addEventListener("change",async()=>{
   const {error}=await db.from("business_memberships").update({role:el.value}).eq("id",el.dataset.memberRole).eq("business_id",shop.id);
   if(error){notify("No se pudo cambiar el permiso: "+error.message);await render();return}
   notify("Permiso actualizado");
  }));
  host.querySelectorAll("[data-member-active]").forEach(el=>el.addEventListener("change",async()=>{
   const {error}=await db.from("business_memberships").update({active:el.checked}).eq("id",el.dataset.memberActive).eq("business_id",shop.id);
   if(error){notify("No se pudo actualizar el acceso: "+error.message);await render();return}
   notify(el.checked?"Acceso activado":"Acceso suspendido");
  }));
  host.querySelectorAll("[data-member-remove]").forEach(el=>el.addEventListener("click",async()=>{
   if(!confirm("¿Quitar a este colaborador del negocio?"))return;
   const {error}=await db.from("business_memberships").delete().eq("id",el.dataset.memberRemove).eq("business_id",shop.id);
   if(error){notify("No se pudo quitar: "+error.message);return}
   notify("Colaborador eliminado");await render();
  }));
 };
 modal("Colaboradores · "+shop.nombre,'<div class="business-members-manager"><p>Invita cuentas registradas y asigna solo los permisos que necesitan.</p><form id="businessMemberInvite" class="form-grid"><label>Correo de la cuenta<input name="email" type="email" required placeholder="persona@correo.com"></label><label>Permiso inicial<select name="role" required><option value="operator">Operaciones</option><option value="inventory">Inventario</option><option value="orders">Pedidos</option><option value="finance">Finanzas</option><option value="admin">Administrador</option></select></label><button class="btn btn-primary" type="submit">＋ Agregar colaborador</button></form><div class="business-section-heading"><div><h3>Equipo del negocio</h3><p>Los cambios se aplican inmediatamente.</p></div></div><div id="businessMembersList"></div><p class="business-member-note">El propietario no puede ser eliminado ni reemplazado desde este panel. Los permisos se validan también en la base de datos.</p></div>');
 await render();
 $("#businessMemberInvite")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector("button[type=submit]");const fd=new FormData(form);button.disabled=true;button.textContent="Agregando…";
  const {error}=await db.rpc("cercasv_add_business_member",{p_business_id:shop.id,p_email:String(fd.get("email")||"").trim(),p_role:String(fd.get("role")||"")});
  if(error){notify("No se pudo agregar: "+error.message);button.disabled=false;button.textContent="＋ Agregar colaborador";return}
  notify("Colaborador agregado o reactivado");form.reset();button.disabled=false;button.textContent="＋ Agregar colaborador";await render();
 });
}


async function supplierPurchaseModal(shop,screen,products){
 if(!products?.length){notify("Primero agrega al menos un producto al inventario.");return}
 const options=products.map(p=>'<option value="'+esc(p.id)+'" data-unit="'+esc(p.unidad_medida||"unidad")+'">'+esc(p.nombre)+' · '+esc(unitLabel(p.unidad_medida))+'</option>').join("");
 const line=()=>'<div class="purchase-line"><label>Producto<select data-purchase-product required>'+options+'</select></label><div class="purchase-line-grid"><label>Cantidad comprada<input data-purchase-qty type="number" min="0.001" step="0.001" value="1" required></label><label>Unidad de compra<input data-purchase-unit maxlength="40" placeholder="Saco, java, caja..." required></label></div><div class="purchase-line-grid"><label>Conversión a unidades de venta<input data-purchase-factor type="number" min="0.001" step="0.001" value="1" required><small>Cuántas unidades o libras contiene cada empaque.</small></label><label>Costo total ($)<input data-purchase-cost type="number" min="0" step="0.01" value="0.00" required></label></div><small class="purchase-line-preview">Equivalencia: 1 unidad de compra</small><button type="button" class="btn btn-outline purchase-line-remove" data-remove-purchase-line>Quitar producto</button></div>';
 modal("Registrar compra a proveedor",'<form id="supplierPurchaseForm" class="form-grid supplier-purchase-form"><p class="purchase-intro">Registra lo que compraste y cuánto inventario real representa. Ejemplo: 1 saco × 50 lb = 50 lb para un producto vendido por libra.</p><label>Proveedor<input name="supplier_name" maxlength="120" required placeholder="Nombre del proveedor"></label><label>Teléfono del proveedor<input name="supplier_phone" maxlength="40" placeholder="Opcional"></label><label>Factura o referencia<input name="reference" maxlength="100" placeholder="Número de factura, recibo o nota"></label><div class="purchase-lines-heading"><b>Productos comprados</b><button type="button" class="btn btn-outline" id="purchaseAddLine">＋ Agregar producto</button></div><div id="purchaseLines">'+line()+'</div><label>Notas<textarea name="notes" maxlength="500" placeholder="Calidad, precio negociado, condiciones..."></textarea></label><div class="purchase-total">Total de la compra: <b id="purchaseGrandTotal">$0.00</b></div><button class="btn btn-primary" id="saveSupplierPurchase">Guardar compra y actualizar existencias</button></form>');
 const form=$("#supplierPurchaseForm"),lines=$("#purchaseLines");
 const refresh=()=>{let total=0;lines.querySelectorAll(".purchase-line").forEach(row=>{const q=Number(row.querySelector("[data-purchase-qty]").value)||0,f=Number(row.querySelector("[data-purchase-factor]").value)||0,c=Number(row.querySelector("[data-purchase-cost]").value)||0,unit=row.querySelector("[data-purchase-product]").selectedOptions[0]?.dataset.unit||"unidad",added=q*f;total+=c;row.querySelector(".purchase-line-preview").textContent="Entrada calculada: "+formatQuantity(added,unit)+" · Costo por "+(unit==="libra"?"libra":"unidad")+": "+money(added>0?c/added:0)});$("#purchaseGrandTotal").textContent=money(total)};
 lines.addEventListener("input",refresh);lines.addEventListener("change",refresh);
 $("#purchaseAddLine").onclick=()=>{lines.insertAdjacentHTML("beforeend",line());refresh()};
 lines.addEventListener("click",e=>{const b=e.target.closest("[data-remove-purchase-line]");if(!b)return;if(lines.querySelectorAll(".purchase-line").length===1){notify("La compra debe incluir al menos un producto.");return}b.closest(".purchase-line").remove();refresh()});
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveSupplierPurchase"),fd=new FormData(form),items=[];let invalid=false;
  lines.querySelectorAll(".purchase-line").forEach(row=>{const productId=row.querySelector("[data-purchase-product]").value,qty=Number(row.querySelector("[data-purchase-qty]").value),unit=row.querySelector("[data-purchase-unit]").value.trim(),factor=Number(row.querySelector("[data-purchase-factor]").value),cost=Number(row.querySelector("[data-purchase-cost]").value),product=products.find(p=>String(p.id)===String(productId)),added=qty*factor,salesUnit=product?.unidad_medida||"unidad";
   if(!product||!Number.isFinite(qty)||qty<=0||!unit||!Number.isFinite(factor)||factor<=0||!Number.isFinite(cost)||cost<0||Math.abs(added/unitStep({unidad_medida:salesUnit})-Math.round(added/unitStep({unidad_medida:salesUnit})))>1e-7){invalid=true;return}
   items.push({product_id:productId,purchase_quantity:qty,purchase_unit:unit,conversion_factor:factor,total_cost:cost});
  });
  if(invalid||!items.length){notify("Revisa cantidades y conversiones. Las cantidades deben respetar la unidad de venta de cada producto.");return}
  btn.disabled=true;btn.textContent="Guardando compra…";
  const {data,error}=await db.rpc("cercasv_create_supplier_purchase",{p_business_id:shop.id,p_supplier_name:String(fd.get("supplier_name")).trim(),p_supplier_phone:String(fd.get("supplier_phone")||""),p_reference:String(fd.get("reference")||""),p_notes:String(fd.get("notes")||""),p_items:items});
  if(error){notify("No se pudo registrar la compra: "+error.message);btn.disabled=false;btn.textContent="Guardar compra y actualizar existencias";return}
  notify("Compra registrada. Existencias actualizadas.");$("#modal")?.remove();await load();await renderBusinessPage(screen);
 };
 refresh();
}
async function manualInventoryMovementModal(shop,products,screen){
 if(!products?.length){notify("Primero agrega productos al inventario.");return}
 const options=products.map(p=>'<option value="'+esc(p.id)+'" data-unit="'+esc(p.unidad_medida||"unidad")+'">'+esc(p.nombre)+' · '+formatQuantity(p.stock,p.unidad_medida||"unidad")+' disponibles</option>').join("");
 modal("Registrar movimiento de inventario",'<form id="manualInventoryForm" class="form-grid supplier-purchase-form"><p class="purchase-intro">Registra pérdidas, devoluciones o correcciones. Cada movimiento queda guardado en el historial.</p><label>Producto<select name="product_id" id="manualInventoryProduct" required>'+options+'</select></label><label>Tipo de movimiento<select name="movement_type" id="manualInventoryType" required><option value="waste">Merma o desperdicio (resta existencias)</option><option value="return">Devolución recuperable (suma existencias)</option><option value="adjustment">Ajuste de inventario</option></select></label><label id="manualInventoryDirectionWrap" hidden>Dirección del ajuste<select id="manualInventoryDirection"><option value="add">Aumentar existencias</option><option value="subtract">Disminuir existencias</option></select></label><label>Cantidad<input name="quantity" id="manualInventoryQuantity" type="number" min="0.001" step="0.5" required></label><small id="manualInventoryUnitHint">La cantidad debe respetar la unidad del producto.</small><label>Motivo / detalle<textarea name="notes" maxlength="500" minlength="3" required placeholder="Ej. Tomates dañados durante el almacenamiento"></textarea></label><button class="btn btn-primary" id="saveManualInventory">Guardar movimiento</button></form>');
 const form=$("#manualInventoryForm"),type=$("#manualInventoryType"),product=$("#manualInventoryProduct"),qty=$("#manualInventoryQuantity"),direction=$("#manualInventoryDirection");
 const sync=()=>{const unit=product.selectedOptions[0]?.dataset.unit||"unidad",step=unitStep({unidad_medida:unit});qty.step=String(step);qty.min=String(step);$("#manualInventoryUnitHint").textContent=step===0.5?"Usa incrementos de media unidad para este producto.":"Usa cantidades enteras de "+unitLabel(unit)+".";$("#manualInventoryDirectionWrap").hidden=type.value!=="adjustment"};
 type.addEventListener("change",sync);product.addEventListener("change",sync);sync();
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveManualInventory"),fd=new FormData(form),quantity=Number(fd.get("quantity")),movement=String(fd.get("movement_type")),unit=product.selectedOptions[0]?.dataset.unit||"unidad";if(!Number.isFinite(quantity)||quantity<=0||Math.abs(quantity/unitStep({unidad_medida:unit})-Math.round(quantity/unitStep({unidad_medida:unit})))>1e-8){notify(unit==="libra"?"Usa incrementos de media libra.":"La cantidad debe ser un número entero.");return}
 const signed=movement==="adjustment"&&direction.value==="subtract"?-quantity:quantity;btn.disabled=true;btn.textContent="Guardando…";
 const {error}=await db.rpc("cercasv_record_inventory_movement",{p_business_id:shop.id,p_product_id:String(fd.get("product_id")),p_movement_type:movement,p_quantity:signed,p_notes:String(fd.get("notes")||"").trim()});
 if(error){notify("No se pudo registrar el movimiento: "+error.message);btn.disabled=false;btn.textContent="Guardar movimiento";return}
 notify("Movimiento registrado y existencias actualizadas.");$("#modal")?.remove();await load();await renderBusinessPage(screen);
 };
}
async function inventoryHistoryModal(shop){
 modal("Historial de inventario",'<div class="seller-analytics-loading">Cargando compras y movimientos…</div>',{fullScreen:true});
 const [movesResult,purchasesResult]=await Promise.all([
  db.from("inventory_movements").select("id,product_name,sales_unit,movement_type,quantity_change,stock_before,stock_after,reference_type,notes,created_at").eq("business_id",shop.id).order("created_at",{ascending:false}).limit(100),
  db.from("supplier_purchases").select("id,supplier_name,reference,total_cost,created_at").eq("business_id",shop.id).order("created_at",{ascending:false}).limit(30)
 ]);
 if(movesResult.error||purchasesResult.error){const failure=movesResult.error||purchasesResult.error;notify("No se pudo cargar el historial: "+failure.message);const host=$("#modal .modal-content");if(host){host.innerHTML='<div class="empty-products"><h3>No pudimos cargar el historial</h3><p>'+esc(failure.message)+'</p><button type="button" class="btn btn-outline" id="retryInventoryHistory">Reintentar</button></div>';host.querySelector("#retryInventoryHistory")?.addEventListener("click",()=>inventoryHistoryModal(shop))}return}
 const labels={initial:"Existencia inicial",purchase:"Compra",sale:"Venta",cancellation:"Cancelación",adjustment:"Ajuste manual",waste:"Merma",return:"Devolución"};
 const rows=(movesResult.data||[]).map(m=>'<article class="inventory-movement-row"><div><b>'+esc(m.product_name)+'</b><small>'+esc(labels[m.movement_type]||m.movement_type)+' · '+new Date(m.created_at).toLocaleString("es-SV")+'</small>'+(m.notes?'<small>'+esc(m.notes)+'</small>':'')+'</div><div class="inventory-movement-values"><strong class="'+(Number(m.quantity_change)>0?"is-in":"is-out")+'">'+(Number(m.quantity_change)>0?"+":"")+formatQuantity(m.quantity_change,m.sales_unit)+'</strong><small>'+formatQuantity(m.stock_before,m.sales_unit)+' → '+formatQuantity(m.stock_after,m.sales_unit)+'</small></div></article>').join("");
 const purchases=(purchasesResult.data||[]).map(p=>'<article class="inventory-purchase-row"><div><b>'+esc(p.supplier_name)+'</b><small>'+esc(p.reference||"Sin referencia")+' · '+new Date(p.created_at).toLocaleDateString("es-SV")+'</small></div><strong>'+money(p.total_cost)+'</strong></article>').join("");
 modal("Historial de inventario",'<div class="inventory-history"><section><h3>Compras a proveedores</h3>'+(purchases||'<p class="inventory-empty">Todavía no hay compras registradas.</p>')+'</section><section><h3>Movimientos recientes</h3>'+(rows||'<p class="inventory-empty">Todavía no hay movimientos.</p>')+'</section><p class="inventory-history-note">Se muestran hasta 30 compras y 100 movimientos recientes. Los movimientos de venta, cancelación, compra y ajuste se generan desde las operaciones del sistema.</p></div>');
}

async function renderBusinessPage(screen){
 const root=$("#businessContent");if(!root)return;
 activeBusinessSection=allowedBusinessSection(activeBusinessSection);
 if(!user){root.innerHTML='<div class="business-welcome"><h2>Tu negocio en CercaSV</h2><p>Inicia sesión para administrar tu tienda y tus ventas.</p><button class="btn btn-primary" id="businessLogin">Ingresar</button></div>';$("#businessLogin").onclick=()=>authModal();return}
 let shops;let error=null;try{shops=await getAccessibleBusinesses()}catch(e){error=e}
 if(error){root.innerHTML='<p>No pudimos cargar tu negocio.</p><button class="btn btn-outline" id="businessRetry">Reintentar</button>';$("#businessRetry").onclick=()=>renderBusinessPage(screen);notify(error.message);return}
 const activeBusiness=selectedBusinessId(shops||[]);const shop=(shops||[]).find(x=>String(x.id)===activeBusiness);
 const businessSelector=(shops||[]).length>1?'<label class="business-switcher-label">Negocio activo<select id="activeBusinessSelect">'+(shops||[]).map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(shop.id)?"selected":"")+'>'+esc(x.nombre)+' · '+esc(x._membershipRole||"miembro")+'</option>').join("")+'</select></label>':"";
 if(!shop){root.innerHTML='<div class="business-welcome"><h2>Registra tu negocio</h2><p>Completa la solicitud para comenzar a vender en CercaSV.</p><button class="btn btn-primary" id="businessCreate">Registrar negocio</button></div>';$("#businessCreate").onclick=()=>sellerPanel();return}
 if(shop.estado!=="aprobado"){root.innerHTML=businessSelector+'<div class="business-welcome"><h2>'+esc(shop.nombre)+'</h2><p>Tu solicitud está <b>'+esc(shop.estado)+'</b>. Cuando sea aprobada podrás personalizar tu tienda y administrar productos y pedidos.</p><button class="btn btn-outline" id="businessRefresh">Actualizar estado</button></div><div class="business-shortcuts"><div class="business-shortcut"><span>◷</span><b>Solicitud enviada</b><small>En revisión por CercaSV</small></div><div class="business-shortcut"><span>▦</span><b>Tu tienda</b><small>Se habilitará al aprobarse</small></div></div>';$("#businessRefresh").onclick=()=>renderBusinessPage(screen);$("#activeBusinessSelect")?.addEventListener("change",e=>{localStorage.setItem("cercasv_active_business",e.target.value);renderBusinessPage(screen)});return}
 const memberRole=shop._membershipRole||"";
 const canManageProducts=["owner","admin","operator","inventory"].includes(memberRole);
 const canCreateProducts=["owner","admin","operator"].includes(memberRole);
 const canManageStore=["owner","admin"].includes(memberRole);
 const canViewOrders=["owner","admin","operator","orders","finance"].includes(memberRole);
 const canUpdateOrders=["owner","admin","operator","orders"].includes(memberRole);
 const canViewStats=["owner","admin","operator","orders","finance"].includes(memberRole);
 const canViewInventory=["owner","admin","operator","inventory","finance"].includes(memberRole);
 const canManageInventory=["owner","admin","operator","inventory"].includes(memberRole);
 const [{data:items,error:itemsError},{data:orders,error:ordersError}] = await Promise.all([
  (canManageProducts||canViewInventory)?db.from("productos").select("*").eq("negocio_id",shop.id).order("creado_en",{ascending:false}):Promise.resolve({data:[],error:null}),
  canViewOrders?db.from("pedidos").select("id,estado,total,creado_en").eq("negocio_id",shop.id).order("creado_en",{ascending:false}):Promise.resolve({data:[],error:null})
 ]);
 if(itemsError||ordersError){const failure=itemsError||ordersError;console.error("Business workspace query:",failure);root.innerHTML='<div class="business-welcome"><h2>'+esc(shop.nombre)+'</h2><p>No pudimos cargar '+(itemsError?"el catálogo":"los pedidos")+'.</p><small>'+esc(failure.message||"Error de conexión")+'</small><button class="btn btn-outline" id="businessProductsRetry">Reintentar</button></div>';$("#businessProductsRetry").onclick=()=>renderBusinessPage(screen);notify("Error al cargar datos del negocio: "+(failure.message||"Error de conexión"));return}
 const list=items||[],sales=orders||[],pending=sales.filter(o=>["recibido","aceptado","preparando"].includes(o.estado)).length;
 const logo=shop.logo_url||"",cover=shop.portada_url||"",loc=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
 root.innerHTML=businessSelector+'<section class="business-store-hero"><div class="business-store-cover" '+(cover?'style="background-image:linear-gradient(90deg,rgba(8,43,101,.68),rgba(8,43,101,.12)),url(&quot;'+esc(cover)+'&quot;)"':'')+'><span>MI TIENDA · CERCASV</span><button type="button" id="businessEditBrand" class="business-cover-edit">✎ Personalizar</button></div><div class="business-store-identity"><div class="business-store-avatar">'+(logo?'<img src="'+esc(logo)+'" alt="Logotipo de '+esc(shop.nombre)+'">':'<span>'+esc((shop.nombre||"T").charAt(0).toUpperCase())+'</span>')+'</div><div class="business-store-name"><h2>'+esc(shop.nombre)+'</h2><p>'+esc(shop.categoria||"Negocio local")+' · '+esc(loc)+'</p><span class="business-approved">● Tienda aprobada</span></div></div><p class="business-store-description">'+esc(shop.descripcion||"Agrega una descripción para presentar tu negocio a los compradores.")+'</p><div class="business-store-actions"><button class="btn btn-primary" id="businessEditBrandMain">✎ Editar apariencia y datos</button><button class="btn btn-outline" id="businessPreview">Ver tienda pública ↗</button></div></section><div class="business-section-heading"><div><h2>Resumen</h2><p>Así marcha tu negocio en CercaSV</p></div></div><div class="business-metrics business-metrics-enhanced"><div><strong>'+list.length+'</strong><small>Productos</small></div><div><strong>'+list.filter(p=>p.activo).length+'</strong><small>Publicados</small></div><div><strong>'+pending+'</strong><small>Pedidos por atender</small></div><div><strong>'+list.filter(p=>Number(p.stock)<=0).length+'</strong><small>Sin existencias</small></div></div><div class="business-section-heading"><div><h2>Administrar</h2><p>Herramientas para manejar tu tienda</p></div></div><div class="business-shortcuts business-shortcuts-enhanced"><button class="business-shortcut" id="businessOrders"><span>▣</span><b>Pedidos recibidos</b><small>'+sales.length+' pedido(s) · '+pending+' por atender</small></button><button class="business-shortcut" id="businessAddProduct"><span>＋</span><b>Agregar producto</b><small>Publica algo nuevo en tu tienda</small></button><button class="business-shortcut" id="businessEditBrandCard"><span>✎</span><b>Personalizar tienda</b><small>Logotipo, portada e información</small></button><button class="business-shortcut" id="businessPreviewCard"><span>◉</span><b>Ver como comprador</b><small>Revisa tu tienda pública</small></button>'+ (canManageInventory?'<button class="business-shortcut" id="businessInventoryManual"><span>↕</span><b>Registrar merma o ajuste</b><small>Desperdicios, devoluciones y correcciones</small></button><button class="business-shortcut" id="businessInventoryPurchase"><span>＋</span><b>Registrar compra</b><small>Compra a proveedor y suma existencias</small></button>':"")+(canViewInventory?'<button class="business-shortcut" id="businessInventoryHistory"><span>▤</span><b>Movimientos de inventario</b><small>Entradas, ventas, cancelaciones y ajustes</small></button>':"")+(["owner","admin"].includes(shop._membershipRole)?'<button class="business-shortcut" id="businessMembers"><span>♙</span><b>Colaboradores</b><small>Invita personas y administra permisos</small></button>':"")+'</div><div class="business-section-heading business-products-heading"><div><h2>Mis productos</h2><p>Controla tu catálogo y existencias</p></div><button class="btn btn-primary" id="businessAddProductTop">＋ Agregar</button></div><div class="business-product-list">'+(list.length?list.map(p=>'<article class="business-product-row"><div class="business-product-main">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="" loading="lazy" decoding="async" width="160" height="160">':'<span class="business-product-placeholder">▧</span>')+'<div><b>'+esc(p.nombre)+'</b><small>'+money(p.precio)+' / '+unitLabel(p.unidad_medida)+' · Stock '+formatQuantity(p.stock,p.unidad_medida||"unidad")+' · '+(p.activo?"Publicado":"Borrador")+'</small></div></div><div class="business-product-quick-edit"><label>Precio ($)<input type="number" min="0.01" step="0.01" inputmode="decimal" data-quick-price="'+esc(p.id)+'" value="'+Number(p.precio).toFixed(2)+'" '+(!canCreateProducts?'disabled':'')+'></label><label>Existencias<input type="number" min="0" step="'+(p.unidad_medida==="libra"?"0.5":"1")+'" inputmode="decimal" data-quick-stock="'+esc(p.id)+'" value="'+Number(p.stock||0)+'" readonly aria-label="Usa Registrar merma o ajuste para cambiar existencias"></label><button type="button" class="btn btn-primary" data-quick-save="'+esc(p.id)+'">Guardar</button></div><div class="business-product-actions"><button class="btn btn-outline" data-edit-business="'+esc(p.id)+'">Editar ficha</button><button class="btn btn-outline" data-toggle-business="'+esc(p.id)+'" data-active="'+(p.activo?"true":"false")+'">'+(p.activo?"Pausar":"Publicar")+'</button><button class="btn btn-outline" data-delete-business="'+esc(p.id)+'">Eliminar</button></div></article>').join(""):'<div class="empty-products"><h3>Aún no tienes productos</h3><p>Agrega tu primer producto para comenzar.</p></div>')+'</div>';
 
 if(!canManageProducts){root.querySelectorAll("#businessAddProduct,#businessAddProductTop,.business-products-heading,.business-product-list").forEach(el=>el.remove())}
 else if(!canCreateProducts){root.querySelectorAll("#businessAddProduct,#businessAddProductTop,[data-toggle-business],[data-delete-business]").forEach(el=>el.remove())}
 if(!canManageStore){root.querySelectorAll("#businessEditBrand,#businessEditBrandMain,#businessEditBrandCard").forEach(el=>el.remove())}
 if(!canViewOrders){root.querySelector("#businessOrders")?.remove()}
 if(!canViewStats){root.querySelector("#businessStats")?.remove()}
 organizeBusinessWorkspace(root,shop,list,sales,pending,{canViewStats,canViewOrders,canManageInventory});
 $("#activeBusinessSelect")?.addEventListener("change",e=>{localStorage.setItem("cercasv_active_business",e.target.value);renderBusinessPage(screen)});
 const openBrand=()=>editBusinessStore(shop,screen),openPreview=()=>openStore(shop.id);
 ["#businessEditBrand","#businessEditBrandMain","#businessEditBrandCard"].forEach(sel=>$(sel)?.addEventListener("click",openBrand));
 ["#businessPreview","#businessPreviewCard"].forEach(sel=>$(sel)?.addEventListener("click",openPreview));
 ["#businessAddProduct","#businessAddProductTop"].forEach(sel=>$(sel)?.addEventListener("click",()=>productForm(shop)));
 root.querySelector("#businessOrders")?.addEventListener("click",()=>sellerOrders(shop,{readOnly:!canUpdateOrders}));
 $("#businessMembers")?.addEventListener("click",()=>manageBusinessMembers(shop,screen));
 $("#businessInventoryPurchase")?.addEventListener("click",()=>supplierPurchaseModal(shop,screen,list));
 $("#businessInventoryManual")?.addEventListener("click",()=>manualInventoryMovementModal(shop,list,screen));
 $("#businessInventoryHistory")?.addEventListener("click",()=>inventoryHistoryModal(shop));
 root.querySelectorAll("[data-edit-business]").forEach(b=>b.onclick=()=>productForm(shop,list.find(p=>String(p.id)===b.dataset.editBusiness)));
 root.querySelectorAll("[data-quick-save]").forEach(b=>b.onclick=async()=>{const id=b.dataset.quickSave,product=list.find(p=>String(p.id)===String(id)),priceInput=root.querySelector('[data-quick-price="'+id+'"]'),stockInput=root.querySelector('[data-quick-stock="'+id+'"]');if(!product||!priceInput||!stockInput)return;const stock=Number(stockInput.value),price=Number(priceInput.value);const unit=product.unidad_medida||"unidad";if(stock!==Number(product.stock||0)){notify("Para cambiar existencias usa Registrar merma o ajuste. Así queda guardado el motivo.");return}if(canCreateProducts&&(!Number.isFinite(price)||price<=0)){notify("El precio debe ser mayor que cero.");return}if(!canCreateProducts){notify("Tu rol no puede cambiar precios desde esta pantalla.");return}const payload={precio:price};b.disabled=true;b.textContent="Guardando…";const {error}=await db.from("productos").update(payload).eq("id",id).eq("negocio_id",shop.id);if(error){notify("No se pudieron guardar los cambios: "+error.message);b.disabled=false;b.textContent="Guardar";return}notify("Precio actualizado. Los cambios de stock se registran desde el control de inventario.");await load();await renderBusinessPage(screen)});
 root.querySelectorAll("[data-toggle-business]").forEach(b=>b.onclick=async()=>{const next=b.dataset.active!=="true";const {error}=await db.from("productos").update({activo:next}).eq("id",b.dataset.toggleBusiness).eq("negocio_id",shop.id);if(error){notify("No se pudo "+(next?"publicar":"pausar")+": "+error.message);return}notify(next?"Producto publicado":"Producto pausado");await load();renderBusinessPage(screen)});
 root.querySelectorAll("[data-delete-business]").forEach(b=>b.onclick=async()=>{if(!confirm("¿Eliminar este producto?"))return;const product=list.find(p=>String(p.id)===String(b.dataset.deleteBusiness));const oldImages=[...new Set([...(product?.imagenes||[]),...(product?.imagen_url?[product.imagen_url]:[])])];const {error}=await db.from("productos").delete().eq("id",b.dataset.deleteBusiness).eq("negocio_id",shop.id);if(error){notify("No se pudo eliminar: "+error.message);return}if(oldImages.length){const cleanup=await cleanupUnreferencedProductImages(oldImages,b.dataset.deleteBusiness,shop.id);if(cleanup.skipped)console.info("CercaSV: se conservaron imágenes sin verificación completa de referencias.");}notify("Producto eliminado");await load();renderBusinessPage(screen)});
}