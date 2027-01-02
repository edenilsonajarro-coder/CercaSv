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
const workspaceState=window.CercaSvWorkspaceState;
const WORKSPACE_STATE_KEY=workspaceState.key;
let savedWorkspaceState=workspaceState.read();
const WORKSPACE_TABS=workspaceState.tabs;
let activeWorkspace=workspaceState.normalizeWorkspace(savedWorkspaceState.workspace);
let activeWorkspaceTab=workspaceState.normalizeTab(activeWorkspace,savedWorkspaceState.tab);
let activeBusinessSection=workspaceState.normalizeBusinessSection(savedWorkspaceState.businessSection);
let workspaceRestorePending=true;
const $=s=>document.querySelector(s); const toast=$("#toast"); let timer,products=[],storeCache=new Map(),cart=readStoredArray("cercasv_cart"),user=null,profile=null,profileLoaded=false,authRefreshVersion=0,activeCategory="Todo";
let catalogOffset=0,catalogPageSize=24,catalogHasMore=false,catalogLoading=false,catalogRequestId=0,catalogSearchTimer=null;
function notify(m){toast.textContent=m;toast.style.display="block";clearTimeout(timer);timer=setTimeout(()=>toast.style.display="none",3500)}

let sellerOrderTrackingChannel=null;

const orderTracking=window.CercaSvOrderTracking.create({db,notify,buyerOrdersPage:()=>buyerOrdersPage()});
function stopOrderLocationWatch(orderId){return orderTracking.stopOrderLocationWatch(orderId)}
function stopAllOrderLocationWatches(){return orderTracking.stopAllOrderLocationWatches()}
function startOrderLocationWatch(orderId,trackingType,initialPosition){return orderTracking.startOrderLocationWatch(orderId,trackingType,initialPosition)}
function beginOrderLocationTracking(orderId,trackingType,button,onStarted){return orderTracking.beginOrderLocationTracking(orderId,trackingType,button,onStarted)}
function endOrderLocationTracking(orderId,trackingType,button,onEnded){return orderTracking.endOrderLocationTracking(orderId,trackingType,button,onEnded)}
function confirmPickupArrival(orderId,button){return orderTracking.confirmPickupArrival(orderId,button)}
function renderOrderRouteEstimate(element){return orderTracking.renderOrderRouteEstimate(element)}
function bindOrderTrackingRealtime(onChange){return orderTracking.bindOrderTrackingRealtime(onChange)}

function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function money(v){return new Intl.NumberFormat("es-SV",{style:"currency",currency:"USD"}).format(Number(v)||0)}
function modal(title,html,options={}){const previous=$("#modal");if(previous)previous.remove();document.body.classList.add("modal-open");const fullScreen=options.fullScreen??(document.body.classList.contains("profile-mode")||/solicitar tienda|agregar producto|editar producto|confirmar compra|nueva dirección|editar dirección|mis pedidos|panel vendedor|administración/i.test(String(title)));document.body.insertAdjacentHTML("beforeend",'<div class="modal-backdrop '+(fullScreen?'modal-backdrop-full':'')+'" id="modal"><section class="modal '+(fullScreen?'modal-fullscreen':'')+'" role="dialog" aria-modal="true" aria-labelledby="modalTitle" tabindex="-1"><div class="modal-header"><h2 id="modalTitle">'+esc(title)+'</h2><button class="modal-close" aria-label="Cerrar" id="closeModal" type="button">×</button></div><div class="modal-content">'+html+'</div></section></div>');const root=$("#modal"),close=()=>{root?.remove();document.body.classList.remove("modal-open");document.removeEventListener("keydown",onKey)};const onKey=e=>{if(e.key==="Escape")close()};const closeButton=$("#closeModal");if(closeButton)closeButton.onclick=close;if(root)root.addEventListener("click",e=>{if(e.target===root)close()});document.addEventListener("keydown",onKey);requestAnimationFrame(()=>closeButton?.focus({preventScroll:true}))}
function hasRole(role){const target=String(role||'').trim().toLowerCase();return String(profile?.rol||'').trim().toLowerCase()===target||(Array.isArray(profile?.roles)&&profile.roles.some(value=>String(value||'').trim().toLowerCase()===target))}
function updateCartBadge(){return cartModule.updateCartBadge()}
function saveCart(){return cartModule.saveCart()}
function render(items){const host=$("#emptyState");if(!host)return;host.onclick=async e=>{const store=e.target.closest(".store-link");if(store){openStore(store.dataset.store);return}const add=e.target.closest(".add-cart"),fav=e.target.closest(".favorite-toggle"),detail=e.target.closest(".product-detail");if(add){addCart(add.dataset.id);return}if(fav){const id=String(fav.dataset.favorite);fav.disabled=true;const saved=await toggleFavorite(id);fav.disabled=false;if(saved===null)return;fav.textContent=saved?"♥":"♡";fav.classList.toggle("is-saved",saved);fav.setAttribute("aria-pressed",saved?"true":"false");fav.setAttribute("aria-label",saved?"Quitar de favoritos":"Guardar en favoritos");return}if(detail){const p=findCachedProduct(detail.dataset.id);if(p)productDetail(p)}};const count=$("#catalogCount");if(count)count.textContent=items.length+(catalogHasMore?"+":"")+" productos"+(catalogLoading?" cargados":"");const favorites=new Set([...readStoredArray("cercasv_favorites").map(String),...accountFavoriteIds]);if(!items.length){host.className="empty-products catalog-empty";host.innerHTML='<div class="big">🛍️</div><h3>No encontramos productos</h3><p>Prueba cambiar la búsqueda, quitar algún filtro o explorar otras categorías.</p><button class="btn btn-outline" id="clearCatalogFilters">Limpiar filtros</button>';$("#clearCatalogFilters")?.addEventListener("click",clearCatalogFilters);renderCatalogPagination(host);return}host.className="product-grid";host.innerHTML=items.map(p=>'<article class="product-card catalog-card"><button class="favorite-toggle '+(favorites.has(String(p.id))?"is-saved":"")+'" data-favorite="'+esc(p.id)+'" aria-label="Guardar en favoritos" aria-pressed="'+(favorites.has(String(p.id))?"true":"false")+'">'+(favorites.has(String(p.id))?"♥":"♡")+'</button><button class="product-detail" type="button" data-id="'+esc(p.id)+'" aria-label="Ver detalles de '+esc(p.nombre)+'"><div class="product-symbol">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async" fetchpriority="low" width="640" height="640" referrerpolicy="no-referrer">':'<span class="product-placeholder">🛍️</span>')+'</div><div class="catalog-card-info"><h3>'+esc(p.nombre)+'</h3><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong><span class="stock '+(Number(p.stock)>0?"is-available":"is-unavailable")+'">'+(Number(p.stock)>0?"Disponible":"Agotado")+'</span></div></button><button type="button" class="product-store store-link" data-store="'+esc(p.negocio_id||p.negocios?.id||"")+'">'+esc(p.negocios?.nombre||"Negocio local")+'</button><button type="button" class="btn btn-primary add-cart" data-id="'+esc(p.id)+'" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>'+(Number(p.stock)>0?"Agregar al carrito":"Agotado")+'</button></article>').join("");renderCatalogPagination(host)}
function renderCatalogPagination(host){const old=$("#catalogPagination");old?.remove();if(!catalogHasMore&&!catalogLoading)return;const note=document.createElement("div");note.id="catalogPagination";note.className="catalog-pagination";note.innerHTML='<p>Has cargado '+products.length+' productos que coinciden con tus filtros. Hay más resultados disponibles.</p><button type="button" class="btn btn-outline" id="loadMoreCatalog" '+(catalogLoading?"disabled":"")+'>'+(catalogLoading?"Cargando…":"Cargar más productos")+'</button>';host.insertAdjacentElement("afterend",note);note.querySelector("button")?.addEventListener("click",()=>loadMoreCatalog())}
function findCachedProduct(id){const key=String(id),found=products.find(x=>String(x.id)===key);if(found)return found;for(const cached of storeCache.values()){const item=(cached.items||[]).find(x=>String(x.id)===key);if(item)return item}return null}
async function openStore(storeId){
 stopBuyerLocationTracking();
 const returnWorkspace=activeWorkspace;
 const returnBusinessSection=activeBusinessSection;
 const returnFromStorefront=()=>{
  if(returnWorkspace==="vendedor"){openBusinessSection(returnBusinessSection);return}
  if(returnWorkspace==="repartidor"){activeWorkspace="repartidor";renderWorkspaceNav();showPage("business");return}
  showPage("home");
 };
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
 $("#storefrontBack")?.addEventListener("click",returnFromStorefront);
 let cached=storeCache.get(String(storeId));
 let shop,items,error,itemsError;
 if(cached&&Date.now()-cached.time<60000){shop=cached.shop;items=cached.items;error=null;itemsError=null}
 else{
  const [shopResult,itemsResult]=await Promise.all([
   db.from("negocios").select("id,nombre,descripcion,municipio,departamento,telefono,direccion_texto,horario_atencion,categoria,modalidad_atencion,metodos_entrega,logo_url,portada_url,latitud,longitud,estado").eq("id",storeId).maybeSingle(),
   db.from("productos").select("id,negocio_id,nombre,descripcion,precio,stock,unidad_medida,imagen_url,imagenes,categoria_id,creado_en,negocios(id,nombre,municipio,departamento),categorias(nombre)").eq("negocio_id",storeId).eq("activo",true).gt("stock",0).order("creado_en",{ascending:false})
  ]);
  shop=shopResult.data;items=itemsResult.data;error=shopResult.error;itemsError=itemsResult.error;
  if(!error&&shop)storeCache.set(String(storeId),{shop,items:items||[],time:Date.now()});
 }
 if(error||!shop){
  notify(error?.message||"No encontramos esta tienda.");
  screen.innerHTML='<button type="button" class="storefront-back" id="storefrontBack">← Volver a tiendas</button><div class="empty-products"><h3>No encontramos esta tienda</h3><p>Puede que ya no esté disponible.</p></div>';
  $("#storefrontBack")?.addEventListener("click",returnFromStorefront);return;
 }
 if(itemsError){console.error("Store products:",itemsError);notify("No se pudieron cargar los productos de esta tienda.");}
 const list=Array.from(new Map((items||[]).filter(x=>x?.id).map(x=>[String(x.id),x])).values()),cats=["Todos",...new Set(list.map(x=>x.categorias?.nombre).filter(Boolean))];
 const location=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
 const delivery=(shop.metodos_entrega||(shop.modalidad_atencion==="recogida"?["recogida"]:shop.modalidad_atencion==="delivery"?["delivery"]:["delivery","recogida"])).map(m=>({delivery:"Delivery",recogida:"Recogida en local",encomienda:"Envío por encomienda"}[m]||m)).join(" · ");
 const logo=shop.logo_url||shop.imagen_url||"",cover=shop.portada_url||shop.banner_url||"";
 const hasCoordinates=shop.latitud!=null&&shop.longitud!=null&&Number.isFinite(Number(shop.latitud))&&Number.isFinite(Number(shop.longitud));
 const mapBlock=hasCoordinates?'<section class="store-location-panel"><h4>Ubicación del negocio</h4><p>'+esc(shop.direccion_texto||location||"Ubicación compartida por el negocio")+'</p><div id="storeLocationMap" class="store-location-map" role="img" aria-label="Mapa con la ubicación de '+esc(shop.nombre)+'"></div><div class="store-location-actions"><a class="btn btn-primary" href="https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(Number(shop.latitud)+","+Number(shop.longitud))+'" target="_blank" rel="noopener noreferrer">Cómo llegar con Google Maps</a><a class="btn btn-outline" href="https://waze.com/ul?ll='+encodeURIComponent(Number(shop.latitud)+","+Number(shop.longitud))+'&navigate=yes" target="_blank" rel="noopener noreferrer">Abrir en Waze</a></div></section>':'<section class="store-location-panel store-location-missing"><h4>Ubicación del negocio</h4><p>Este negocio todavía no ha compartido coordenadas para mostrar su ubicación en el mapa.</p></section>';
 screen.innerHTML='<button type="button" class="storefront-back" id="storefrontBack">← Volver a tiendas</button><div class="storefront"><div class="store-cover" '+(cover?'style="background-image:linear-gradient(90deg,rgba(8,43,101,.72),rgba(8,43,101,.12)),url(&quot;'+esc(cover)+'&quot;)"':'')+'><span>TIENDA LOCAL · CERCASV</span></div><div class="store-profile"><div class="store-avatar">'+(logo?'<img src="'+esc(logo)+'" alt="Logo de '+esc(shop.nombre)+'">':'<span>'+esc((shop.nombre||"T").trim().charAt(0).toUpperCase())+'</span>')+'</div><div class="store-identity"><h3>'+esc(shop.nombre)+'</h3><p>'+esc(shop.categoria||"Negocio local")+(location?" · "+esc(location):"")+'</p></div></div><div class="store-description">'+esc(shop.descripcion||"Descubre los productos de este negocio local.")+'</div><div class="store-facts">'+(delivery?'<span>↗ '+esc(delivery)+'</span>':"")+(shop.telefono?'<span>☎ '+esc(shop.telefono)+'</span>':"")+(shop.direccion_texto?'<span>⌖ '+esc(shop.direccion_texto)+'</span>':"")+(shop.horario_atencion?'<span>◷ '+esc(shop.horario_atencion)+'</span>':"")+(location?'<span>⌖ '+esc(location)+'</span>':"")+'</div>'+mapBlock+'<div class="store-catalog-head"><div><h4>Catálogo de esta tienda</h4><small>'+list.length+' producto'+(list.length===1?"":"s")+' disponible'+(list.length===1?"":"s")+'</small></div><label>Ordenar <select id="storeSort"><option value="newest">Recientes</option><option value="price-asc">Menor precio</option><option value="price-desc">Mayor precio</option><option value="name">Nombre A–Z</option></select></label></div><div class="store-category-tabs" id="storeCategories">'+cats.map((cat,i)=>'<button type="button" class="'+(i===0?"active":"")+'" data-store-category="'+esc(cat)+'">'+esc(cat)+'</button>').join("")+'</div><div class="store-product-grid" id="storeProducts">'+(list.length?list.map(storeProductCard).join(""):'<div class="empty-products"><h3>Esta tienda aún no tiene productos</h3><p>Vuelve pronto para descubrir sus novedades.</p></div>')+'</div></div>';
 $("#storefrontBack")?.addEventListener("click",returnFromStorefront);
 if(hasCoordinates&&window.L){
  const mapHost=screen.querySelector("#storeLocationMap");
  if(mapHost){
   const storeMap=L.map(mapHost,{scrollWheelZoom:false}).setView([Number(shop.latitud),Number(shop.longitud)],16);
   L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(storeMap);
   L.marker([Number(shop.latitud),Number(shop.longitud)]).addTo(storeMap).bindPopup(esc(shop.nombre)).openPopup();
   setTimeout(()=>storeMap.invalidateSize(),180);
  }
 }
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
 const [reviewsResult,eligibleResult,relatedResult]=p.demo?[
  {data:[],error:null},{data:null,error:null},{data:[],error:null}
 ]:await Promise.all([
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
 const storeInfo=p.negocios?.nombre?p.negocios:cachedStore?.shop||null;
 const resolvedStore=storeInfo|| (storeId?(await db.from("negocios").select("id,nombre,municipio,departamento").eq("id",storeId).maybeSingle()).data:null);
 const storeName=resolvedStore?.nombre||"Negocio local";
 const storeLocation=[resolvedStore?.municipio,resolvedStore?.departamento].filter(Boolean).join(", ");
 const crossSellHtml=!p.demo&&storeId?'<section class="product-store-cross-sell"><div class="cross-sell-heading"><div><span>COMPRA EN UN SOLO LUGAR</span><h4>También puedes llevar de '+esc(storeName)+'</h4><p>Agrega otros productos de esta tienda a tu carrito.</p></div><button type="button" class="cross-sell-store-link" id="detailViewStore">Ver tienda</button></div>'+(relatedProducts.length?'<div class="store-product-grid product-cross-sell-grid" id="detailStoreProducts">'+relatedProducts.slice(0,4).map(storeProductCard).join("")+'</div>':'<p class="cross-sell-empty">Esta tienda no tiene otros productos disponibles por ahora.</p>')+'</section>':"";
 modal("Detalle del producto",'<div class="product-detail-view"><div class="product-detail-image '+(p.demo?'featured-demo-image '+esc(p.demo_category):'')+'" id="detailMainImage">'+(p.demo?'<span aria-hidden="true">'+esc(p.demo_symbol)+'</span>':photos[0]?'<img src="'+esc(photos[0])+'" alt="'+esc(p.nombre)+'" decoding="async" fetchpriority="high" width="800" height="600">':'<span>🛍️</span>')+'</div><div class="product-detail-gallery">'+photos.map((url,i)=>'<button type="button" data-detail-photo="'+i+'" class="'+(i===0?"active":"")+'"><img src="'+esc(url)+'" alt="Foto '+(i+1)+'" loading="lazy" decoding="async" width="160" height="160"></button>').join("")+'</div><div class="product-store-summary"><div><span>VENDIDO POR</span><strong>'+esc(storeName)+'</strong><small>'+esc(storeLocation||"Negocio local")+'</small></div><button type="button" class="product-store store-link" id="detailStore" data-store="'+esc(storeId)+'">Conocer tienda ↗</button></div><h3>'+esc(p.nombre)+'</h3><strong class="product-detail-price">'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong><p>'+esc(p.descripcion||"Consulta directamente con el negocio para conocer más detalles de este producto.")+'</p><p class="product-detail-stock">'+(Number(p.stock)>0?"Disponibles: "+formatQuantity(p.stock,p.unidad_medida):"Producto agotado")+'</p><div class="product-detail-purchase"><div class="product-quantity-control"><span>Cantidad <small>('+esc(unitLabel(p.unidad_medida))+')</small></span><div class="product-quantity-stepper"><button type="button" id="detailQtyMinus" aria-label="Reducir cantidad" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>−</button><output id="detailQty" aria-live="polite">'+(Number(p.stock)>=unitStep(p)?formatQuantity(unitStep(p),p.unidad_medida):"0")+'</output><button type="button" id="detailQtyPlus" aria-label="Aumentar cantidad" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>＋</button></div></div><div class="product-detail-subtotal"><small>Subtotal</small><strong id="detailSubtotal">'+money(Number(p.precio)*(Number(p.stock)>0?Math.min(unitStep(p),Number(p.stock)):0))+'</strong></div></div><div class="product-detail-actions">'+(p.demo?'<p class="product-detail-stock">Muestra visual · No disponible para compra</p>':'<button class="btn btn-outline" id="detailFavorite">'+(saved?"♥ Guardado":"♡ Guardar favorito")+'</button><button class="btn btn-primary" id="detailAdd" '+(Number(p.stock)<unitStep(p)?"disabled":"")+'>'+(Number(p.stock)>0?"Agregar al carrito":"Agotado")+'</button>')+'</div>'+ (p.demo?"":crossSellHtml+reviewHtml)+'</div>');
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
function renderFeaturedStoreCards(stores,productsByStore,area,hasGps,shopDistance,coverageByBusiness){
 const host=$("#featuredStores");if(!host)return;
 host.setAttribute("aria-busy","false");
 host.innerHTML=stores.map(shop=>{
  const location=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
  const methods=shop.metodos_entrega||(shop.modalidad_atencion==="recogida"?["recogida"]:shop.modalidad_atencion==="delivery"?["delivery"]:["delivery","recogida"]);
  const coverage=coverageByBusiness?.get(String(shop.id));
  const coverageLabel=!coverageByBusiness?"Cobertura por consultar":coverage?.delivery?"Entrega disponible en tu zona":"Sin cobertura de entrega en tu zona";
  const coverageClass=!coverageByBusiness?"is-unknown":coverage?.delivery?"is-covered":"is-uncovered";
  const realProducts=productsByStore?.get(String(shop.id))||[];
  const products=realProducts;
  const image=shop.logo_url||"",initial=String(shop.nombre||"T").trim().charAt(0).toUpperCase();
  const km=hasGps?shopDistance(shop):Number.POSITIVE_INFINITY,distance=Number.isFinite(km)?" · "+km.toFixed(1)+" km aprox.":"";
  const description=String(shop.descripcion||"").trim()||"Negocio local de "+(location||area)+". Descubre sus productos disponibles.";
  const productsHtml=products.length?'<div class="featured-products-grid">'+products.map(p=>'<article class="featured-product"><button type="button" class="featured-product-open" data-featured-product="'+esc(p.id)+'" aria-label="Ver '+esc(p.nombre)+'"><span class="featured-product-image">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="" loading="lazy" decoding="async" width="120" height="120">':'<span>🛍️</span>')+'</span><span class="featured-product-name">'+esc(p.nombre)+'</span><strong>'+money(p.precio)+' <small>/ '+esc(unitLabel(p.unidad_medida))+'</small></strong></button><button type="button" class="featured-product-add" data-featured-add="'+esc(p.id)+'" aria-label="Agregar '+esc(p.nombre)+' al carrito">＋</button></article>').join("")+'</div>':'<p class="featured-products-empty">'+(productsByStore?'No hay productos disponibles para mostrar todavía.':'Cargando productos de esta tienda…')+'</p>';
  return '<article class="featured-store-card"><header class="featured-store-heading"><div class="featured-store-logo">'+(image?'<img src="'+esc(image)+'" alt="" loading="lazy" decoding="async">':'<span>'+esc(initial)+'</span>')+'</div><div class="featured-store-title"><h3>'+esc(shop.nombre)+'</h3><div class="featured-store-meta"><span class="store-approved-label"><i></i> Aprobada</span><span>'+esc(shop.categoria||"Negocio local")+'</span></div></div></header><p class="featured-store-description">'+esc(description)+'</p><div class="featured-store-location">⌖ '+esc(location||area)+esc(distance)+'</div><div class="featured-store-coverage '+coverageClass+'">'+esc(coverageLabel)+'</div><section class="featured-store-products"><div class="featured-store-products-head"><h4>Productos que ofrece</h4><span>'+(products.length+' destacados')+'</span></div>'+productsHtml+'</section><footer class="featured-store-footer">'+(methods.includes("recogida")?'<span>⌂ Recogida en local</span>':"")+'<button type="button" class="featured-store-visit" data-featured-store="'+esc(shop.id)+'">Ver tienda y catálogo completo <span>→</span></button></footer></article>';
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
 if(location?.mode==="gps")startBuyerLocationTracking();
 const department=String(location?.departamento||"Cabañas").trim(),municipality=String(location?.municipio||"").trim();
 const hasGps=location?.mode==="gps"&&location.latitud!=null&&location.longitud!=null&&Number.isFinite(Number(location.latitud))&&Number.isFinite(Number(location.longitud));
 const userLat=hasGps?Number(location.latitud):null,userLon=hasGps?Number(location.longitud):null;
 const distanceKm=(lat1,lon1,lat2,lon2)=>{const rad=n=>n*Math.PI/180,dLat=rad(lat2-lat1),dLon=rad(lon2-lon1),a=Math.sin(dLat/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dLon/2)**2;return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a))};
 const shopDistance=shop=>shop.latitud!=null&&shop.longitud!=null&&Number.isFinite(Number(shop.latitud))&&Number.isFinite(Number(shop.longitud))?distanceKm(userLat,userLon,Number(shop.latitud),Number(shop.longitud)):Number.POSITIVE_INFINITY;
 host.setAttribute("aria-busy","true");
 host.innerHTML='<div class="stores-loading"><span class="store-loader"></span><p>Buscando negocios cercanos…</p></div>';
 let request=db.from("negocios").select("id,nombre,descripcion,municipio,departamento,categoria,logo_url,portada_url,metodos_entrega,modalidad_atencion,latitud,longitud").eq("estado","aprobado");
 if(department)request=request.eq("departamento",department);
 const {data,error}=await request.order("nombre",{ascending:true}).limit(100);
 if(error){host.setAttribute("aria-busy","false");console.warn("Featured stores:",error);if(count)count.textContent="";host.innerHTML='<div class="stores-empty"><span>⌂</span><h3>No pudimos cargar los negocios</h3><p>Comprueba tu conexión e inténtalo de nuevo.</p><button type="button" class="btn btn-outline" id="retryFeaturedStores">Reintentar</button></div>';$("#retryFeaturedStores")?.addEventListener("click",()=>loadFeaturedStores({force:true}));return}
 const base=data||[];
 const legacyDistrictToMunicipality={"Cinquera":"Cabañas Oeste","Ilobasco":"Cabañas Oeste","Jutiapa":"Cabañas Oeste","Tejutepeque":"Cabañas Oeste","Dolores":"Cabañas Este","Guacotecti":"Cabañas Este","San Isidro":"Cabañas Este","Sensuntepeque":"Cabañas Este","Victoria":"Cabañas Este"};
 const normalizedMunicipality=legacyDistrictToMunicipality[municipality]||municipality;
 const coverageByBusiness=new Map();
 let coverageKnown=false;
 const {data:territoryRows,error:territoryError}=await db.from("territorios").select("id,nombre,parent_id,tipo").eq("activo",true).in("tipo",["departamento","municipio"]);
 if(territoryError)console.warn("Territorial catalog (discovery only):",territoryError);
 else{
  const deptRow=(territoryRows||[]).find(t=>t.tipo==="departamento"&&t.nombre===department);
  const municipalityRows=(territoryRows||[]).filter(t=>t.tipo==="municipio"&&String(t.parent_id)===String(deptRow?.id));
  const municipalityRow=municipalityRows.find(t=>t.nombre===normalizedMunicipality);
  if(deptRow&&municipalityRow){
   const {data:coverageRows,error:coverageError}=await db.from("negocios_cobertura").select("negocio_id,territorio_id,delivery_habilitado,recogida_habilitada,estado").eq("estado","activa").eq("territorio_id",municipalityRow.id);
   if(coverageError)console.warn("Store coverage (discovery only):",coverageError);
   else{
    coverageKnown=true;
    (coverageRows||[]).forEach(row=>coverageByBusiness.set(String(row.negocio_id),{delivery:row.delivery_habilitado===true,pickup:row.recogida_habilitada===true}));
   }
  }
 }
 const query=String($("#searchInput")?.value||"").trim();
 let productMatchedStores=[];
 if(query){
  const {data:catalogMatches,error:catalogError}=await db.rpc("cercasv_search_public_catalog",{p_query:query,p_category:"Todo",p_department:department,p_municipality:municipality,p_min_price:null,p_max_price:null,p_sort:"newest",p_offset:0,p_limit:48});
  if(catalogError)console.warn("Product discovery search:",catalogError);
  else{
   const matchedIds=[...new Set((catalogMatches||[]).map(item=>String(item.negocio_id||item.negocios?.id||"")).filter(Boolean))];
   productMatchedStores=base.filter(shop=>matchedIds.includes(String(shop.id)));
   const knownIds=new Set(base.map(shop=>String(shop.id)));
   const missingIds=matchedIds.filter(id=>!knownIds.has(id));
   if(missingIds.length){
    const {data:matchedShops,error:matchedShopsError}=await db.from("negocios").select("id,nombre,descripcion,municipio,departamento,categoria,logo_url,portada_url,metodos_entrega,modalidad_atencion,latitud,longitud").eq("estado","aprobado").in("id",missingIds);
    if(matchedShopsError)console.warn("Product-matched stores:",matchedShopsError);
    else productMatchedStores=matchedShops||[];
   }
  }
 }
 const searchableStores=[...base,...productMatchedStores].filter((shop,index,all)=>all.findIndex(item=>String(item.id)===String(shop.id))===index);
 featuredStores=searchableStores.filter(shop=>!query||[shop.nombre,shop.categoria,shop.descripcion].some(value=>String(value||"").toLocaleLowerCase("es").includes(query))||productMatchedStores.some(match=>String(match.id)===String(shop.id)));
 if(hasGps)featuredStores.sort((a,b)=>shopDistance(a)-shopDistance(b)||String(a.nombre||"").localeCompare(String(b.nombre||""),"es"));
 else featuredStores.sort((a,b)=>String(a.nombre||"").localeCompare(String(b.nombre||""),"es"));
 if(count)count.textContent=featuredStores.length+(featuredStores.length===100?" +":"")+" negocio"+(featuredStores.length===1?"":"s");
 const area=[municipality,department].filter(Boolean).join(", ")||"tu zona",headerLocation=$("#locationLabel");
 if(headerLocation)headerLocation.textContent=hasGps?"Cerca de mí":municipality||"Cabañas";
 const heading=$("#storesHeading"),subtitle=$("#storesLocationLabel");
 if(heading)heading.textContent=query?"Tiendas que coinciden":"Tiendas cerca de ti";
 if(subtitle)subtitle.textContent=query?"Negocios que coinciden con “"+query+"” en "+(hasGps?"tu zona":area):hasGps?"Negocios disponibles ordenados por distancia desde tu ubicación":"Negocios en "+area;
 if(!featuredStores.length){host.setAttribute("aria-busy","false");host.innerHTML='<div class="stores-empty"><span>⌂</span><h3>'+(query?'No encontramos tiendas para “'+esc(query)+'”':'Aún no hay negocios disponibles en '+esc(area))+'</h3><p>'+(query?'Prueba con otro nombre, categoría o busca un producto.':'Los negocios aprobados aparecerán aquí, aunque todavía no tengan cobertura de entrega en tu zona.')+'</p></div>';return}
 renderFeaturedStoreCards(featuredStores,null,area,hasGps,shopDistance,coverageKnown?coverageByBusiness:null);
 const productsByStore=await loadFeaturedStoreProducts(featuredStores,{force});
 if(productsByStore.size)renderFeaturedStoreCards(featuredStores,productsByStore,area,hasGps,shopDistance,coverageKnown?coverageByBusiness:null);
}

let buyerLocationWatchId=null,buyerLocationLastRefresh=0;
function stopBuyerLocationTracking(){
 if(buyerLocationWatchId!==null&&navigator.geolocation){navigator.geolocation.clearWatch(buyerLocationWatchId);buyerLocationWatchId=null}
}
function startBuyerLocationTracking(){
 if(!navigator.geolocation||buyerLocationWatchId!==null||document.hidden)return;
 const saved=readStoredJSON("cercasv_location",catalogLocation)||catalogLocation;
 if(saved?.mode!=="gps"||saved.latitud==null||saved.longitud==null)return;
 buyerLocationWatchId=navigator.geolocation.watchPosition(position=>{
  const current=readStoredJSON("cercasv_location",catalogLocation)||catalogLocation;
  const distance=(a,b,c,d)=>{const rad=n=>n*Math.PI/180,dl=rad(c-a),dn=rad(d-b),h=Math.sin(dl/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(dn/2)**2;return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h))};
  const moved=distance(Number(current.latitud),Number(current.longitud),position.coords.latitude,position.coords.longitude);
  if(!Number.isFinite(moved)||moved<0.25)return;
  const next={...current,latitud:position.coords.latitude,longitud:position.coords.longitude,mode:"gps"};
  saveStoredJSON("cercasv_location",next);catalogLocation={departamento:next.departamento,municipio:next.municipio};
  const now=Date.now();if(now-buyerLocationLastRefresh<12000)return;buyerLocationLastRefresh=now;
  if($("#featuredStores")&&!document.hidden)loadFeaturedStores({force:true});
 },error=>{console.warn("Buyer location tracking:",error.message||error);stopBuyerLocationTracking()},{enableHighAccuracy:false,maximumAge:15000,timeout:20000});
}
document.addEventListener("visibilitychange",()=>{
 if(document.hidden)stopBuyerLocationTracking();
 else startBuyerLocationTracking();
});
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
async function load(){
 storeCache.clear();featuredStoresCache=null;
 let timeoutId=null;
 try{
  await Promise.race([
   loadFeaturedStores({force:true}),
   new Promise((_,reject)=>{timeoutId=setTimeout(()=>reject(new Error("La consulta del catálogo superó los 12 segundos.")),12000)})
  ]);
 }catch(error){
  console.error("Featured catalog initialization:",error);
  const host=$("#featuredStores");
  if(host){
   host.setAttribute("aria-busy","false");
   host.innerHTML='<div class="stores-empty"><span>⌂</span><h3>No pudimos terminar de cargar las tiendas</h3><p>La conexión con el catálogo está tardando más de lo esperado. Comprueba tu conexión e inténtalo nuevamente.</p><button type="button" class="btn btn-outline" id="retryFeaturedStores">Reintentar</button></div>';
   $("#retryFeaturedStores")?.addEventListener("click",()=>load());
  }
 }finally{if(timeoutId!==null)clearTimeout(timeoutId)}
}

let accountActivityTimer=null,accountActivityLastCall=0,accountActivityListenersReady=false;
async function registerAccountActivity(){
 if(!user)return true;
 const {data,error}=await db.rpc("registrar_actividad_cuenta");
 accountActivityLastCall=Date.now();
 if(error){
  console.error("Account activity check failed; retrying without ending the session:",error);
  clearTimeout(accountActivityTimer);
  accountActivityTimer=setTimeout(()=>{
   if(user)registerAccountActivity().catch(retryError=>console.error("Account activity retry:",retryError));
  },60*1000);
  return true;
 }
 if(data?.ok===false){
  const status=data.estado;
  await stopCourierPresence();await db.auth.signOut();
  user=null;profile=null;watchNotifications();updateNav();
  notify(status==="pendiente_eliminacion"?"Tu cuenta está pendiente de eliminación. Contacta al administrador para recuperarla.":"Tu cuenta está suspendida. Contacta al administrador para solicitar una revisión.");
  return false;
 }
 return true;
}
function queueAccountActivityCheck(){
 if(!user)return;
 clearTimeout(accountActivityTimer);
 accountActivityTimer=setTimeout(async()=>{
  if(!user)return;
  if(Date.now()-accountActivityLastCall<5*60*1000)return;
  await registerAccountActivity();
 },5*60*1000);
}
function startAccountActivityTracking(){
 if(accountActivityListenersReady)return;
 accountActivityListenersReady=true;
 ["pointerdown","keydown","touchstart"].forEach(type=>document.addEventListener(type,queueAccountActivityCheck,{passive:true}));
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")queueAccountActivityCheck()});
}
startAccountActivityTracking();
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
 form.addEventListener("submit",async e=>{e.preventDefault();const data=new FormData(form),password=String(data.get("password")||"");if(password!==String(data.get("confirm")||"")){error.textContent="Las contraseñas no coinciden.";return}button.disabled=true;button.textContent="Actualizando…";try{const {data:result,error:failure}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"complete_password_change",password}});if(failure||!result?.success)throw new Error(result?.error||failure?.message||"No se pudo guardar la contraseña.");await stopCourierPresence();await db.auth.signOut();user=null;profile=null;profileLoaded=false;passwordGateActive=false;root.remove();updateNav();authModal("login")}catch(err){error.textContent=err.message||"No se pudo guardar la contraseña.";button.disabled=false;button.textContent="Guardar mi contraseña"}});
}

let courierPresenceHeartbeat=null,courierPresenceAvailable=false,courierDeliveryRealtimeChannel=null,courierDeliveryRefreshTimer=null,courierRiderNavigationMap=null,courierWorkSession=null,courierWorkClock=null;
function formatWorkDuration(seconds){
 const total=Math.max(0,Math.floor(Number(seconds)||0)),hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),secs=total%60;
 return [hours,minutes,secs].map(value=>String(value).padStart(2,"0")).join(":");
}
function courierWorkElapsed(){
 if(!courierWorkSession)return 0;
 const stored=Number(courierWorkSession.total_active_seconds)||0;
 return stored+(courierWorkSession.status==="active"?Math.max(0,Math.floor((Date.now()-new Date(courierWorkSession.state_changed_at).getTime())/1000)):0);
}
function renderCourierPresenceCard(){
 const card=$("#courierPresenceCard");if(!card)return;
 const active=courierWorkSession?.status==="active",paused=courierWorkSession?.status==="paused";
 const started=active||paused;
 const status=active?"Jornada activa":paused?"Jornada en pausa":"Sin jornada";
 const detail=active?"Estás disponible para recibir nuevas asignaciones":paused?"No recibirás nuevas asignaciones hasta reanudar":"Inicia tu jornada cuando estés listo para repartir";
 const stateClass=active?"is-active":paused?"is-paused":"is-idle";
 const activeTime=started?'<div class="courier-work-stat"><small>Tiempo activo acumulado</small><strong class="courier-work-duration">'+formatWorkDuration(courierWorkElapsed())+'</strong></div>':"";
 const pauseTime=paused?'<div class="courier-work-stat is-pause-time"><small>Pausa actual</small><strong class="courier-pause-duration">'+formatWorkDuration(Math.max(0,Math.floor((Date.now()-new Date(courierWorkSession.state_changed_at).getTime())/1000)))+'</strong></div>':"";
 card.classList.add("courier-presence-card-v2");
 card.innerHTML='<div class="courier-presence-main"><span class="courier-presence-indicator '+stateClass+'"></span><div class="courier-presence-copy"><div class="courier-presence-title-row"><b>'+status+'</b><span class="courier-presence-state '+stateClass+'">'+(active?"DISPONIBLE":paused?"EN PAUSA":"INACTIVO")+'</span></div><small>'+detail+'</small></div></div>'+(started?'<div class="courier-work-stats">'+activeTime+pauseTime+'</div>':'<div class="courier-work-not-started"><span class="courier-work-not-started-icon">◷</span><div><b>Tu jornada aún no comienza</b><small>El tiempo se registrará cuando pulses «Iniciar jornada».</small></div></div>')+'<div class="courier-presence-actions">'+(active?'<button type="button" class="btn btn-primary" id="courierPauseWork">Iniciar pausa</button><button type="button" class="btn btn-outline" id="courierEndWork">Finalizar jornada</button>':'')+(paused?'<button type="button" class="btn btn-primary" id="courierResumeWork">Reanudar jornada</button><button type="button" class="btn btn-outline" id="courierEndWork">Finalizar jornada</button>':'')+(!started?'<button type="button" class="btn btn-primary" id="courierStartWork">Iniciar jornada</button>':'')+'</div>';
 $("#courierPauseWork")?.addEventListener("click",()=>openCourierReasonDialog("pause"));
 $("#courierEndWork")?.addEventListener("click",()=>openCourierReasonDialog("end"));
 $("#courierResumeWork")?.addEventListener("click",()=>transitionCourierWork("resume"));
 $("#courierStartWork")?.addEventListener("click",()=>startCourierWork());
 if(courierWorkClock)clearInterval(courierWorkClock);
 if(active||paused)courierWorkClock=setInterval(()=>{
  const timer=$("#courierPresenceCard .courier-work-duration");
  if(timer)timer.textContent=formatWorkDuration(courierWorkElapsed());
  const pause=$("#courierPresenceCard .courier-pause-duration");
  if(pause&&courierWorkSession?.status==="paused")pause.textContent=formatWorkDuration(Math.max(0,Math.floor((Date.now()-new Date(courierWorkSession.state_changed_at).getTime())/1000)));
 },1000);
}
async function startCourierWork(){
 const button=$("#courierStartWork");if(button)button.disabled=true;
 const {data,error}=await db.rpc("cercasv_start_courier_work_session");
 if(error){notify(error.message||"No se pudo iniciar la jornada.");if(button)button.disabled=false;return}
 courierWorkSession=data;courierPresenceAvailable=data.status==="active";
 renderCourierPresenceCard();
 if(courierPresenceHeartbeat)clearInterval(courierPresenceHeartbeat);
 courierPresenceHeartbeat=setInterval(()=>{if(user&&activeWorkspace==="repartidor")db.rpc("cercasv_set_courier_presence",{p_is_online:["active","paused"].includes(courierWorkSession?.status),p_is_available:courierWorkSession?.status==="active"})},30000);
 notify(data.status==="active"?"Jornada iniciada. Ya puedes recibir asignaciones.":"Tienes una jornada pausada. Reanúdala cuando estés listo.");
}
function openCourierReasonDialog(action){
 const ending=action==="end";
 const title=ending?"Finalizar jornada":"Iniciar pausa";
 const options=ending?'<option value="fin_jornada">Fin de jornada</option><option value="emergencia">Emergencia personal</option><option value="problema_mecanico">Problema mecánico</option><option value="otro">Otro motivo</option>':'<option value="descanso">Descanso</option><option value="alimentacion">Alimentación</option><option value="problema_mecanico">Problema mecánico</option><option value="emergencia">Emergencia personal</option><option value="otro">Otro motivo</option>';
 modal(title,'<form id="courierWorkReasonForm" class="courier-work-reason-form"><label for="courierWorkReason">Motivo</label><select id="courierWorkReason" name="reason" required>'+options+'</select><label for="courierWorkNote">Detalle (opcional)</label><textarea id="courierWorkNote" name="note" rows="3" maxlength="300" placeholder="Añade contexto si hace falta"></textarea><p class="courier-work-reason-help">'+(ending?"La jornada quedará cerrada. No podrás recibir nuevas asignaciones.":"Mientras estés en pausa no recibirás nuevas asignaciones.")+'</p><div class="courier-work-reason-actions"><button type="button" class="btn btn-outline" id="cancelCourierWorkReason">Cancelar</button><button type="submit" class="btn btn-primary">'+(ending?"Finalizar jornada":"Confirmar pausa")+'</button></div></form>',{fullScreen:false});
 $("#cancelCourierWorkReason")?.addEventListener("click",()=>$("#modal")?.remove());
 $("#courierWorkReasonForm")?.addEventListener("submit",async event=>{
  event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type="submit"]'),data=new FormData(form);
  const reason=String(data.get("reason")||"").trim(),note=String(data.get("note")||"").trim();
  button.disabled=true;button.textContent="Guardando…";
  await transitionCourierWork(action,note?reason+": "+note:reason);
  if(!$("#modal"))return;
  if(courierWorkSession?.status===(ending?"ended":"paused"))$("#modal")?.remove();
  else{button.disabled=false;button.textContent=ending?"Finalizar jornada":"Confirmar pausa"}
 });
}
async function transitionCourierWork(action,reason=null){
 const {data,error}=await db.rpc("cercasv_transition_courier_work_session",{p_action:action,p_reason:reason});
 if(error){notify(error.message||"No se pudo actualizar tu jornada.");return false}
 courierWorkSession=data;courierPresenceAvailable=data.status==="active";
 renderCourierPresenceCard();
 if(action==="pause")notify("Jornada pausada. El motivo quedó registrado.");
 else if(action==="resume")notify("Jornada reanudada.");
 else if(action==="end"){if(courierPresenceHeartbeat){clearInterval(courierPresenceHeartbeat);courierPresenceHeartbeat=null}notify("Jornada finalizada. Tu tiempo quedó registrado.")}
 return true;
}
async function stopCourierPresence(){
 if(courierPresenceHeartbeat){clearInterval(courierPresenceHeartbeat);courierPresenceHeartbeat=null}
 if(courierWorkClock){clearInterval(courierWorkClock);courierWorkClock=null}
 if(courierDeliveryRefreshTimer){clearTimeout(courierDeliveryRefreshTimer);courierDeliveryRefreshTimer=null}
 if(courierDeliveryRealtimeChannel){db.removeChannel(courierDeliveryRealtimeChannel);courierDeliveryRealtimeChannel=null}
 if(courierRiderNavigationMap){courierRiderNavigationMap.remove();courierRiderNavigationMap=null}
 if(user){
  if(courierWorkSession?.status==="active"){
   const {data,error}=await db.rpc("cercasv_transition_courier_work_session",{p_action:"pause",p_reason:"Cambio de espacio o cierre de sesión"});
   if(!error&&data)courierWorkSession=data;
  }
  try{await db.rpc("cercasv_set_courier_presence",{p_is_online:false,p_is_available:false})}catch(error){console.warn("Courier offline:",error?.message||error)}
 }
}
async function courierPanel(){
 if(!user){authModal();return}
 if(courierPresenceHeartbeat)clearInterval(courierPresenceHeartbeat);
 const {data:sessionData,error:sessionError}=await db.rpc("cercasv_get_courier_work_session");
 if(sessionError){notify(sessionError.message||"No se pudo recuperar tu jornada.");return}
 courierWorkSession=sessionData;
 courierPresenceAvailable=sessionData.status==="active";
 const publishCourierPresence=()=>db.rpc("cercasv_set_courier_presence",{p_is_online:["active","paused"].includes(courierWorkSession?.status),p_is_available:courierWorkSession?.status==="active"}).then(({error})=>{if(error)console.warn("Courier presence:",error.message)});
 await publishCourierPresence();
 courierPresenceHeartbeat=setInterval(()=>{if(user&&activeWorkspace==="repartidor")publishCourierPresence()},30000);
 showPage("courier");
 const courierScreen=$("#pageScreen");
 if(!courierScreen)return;
 courierScreen.innerHTML='<section class="courier-workspace"><header class="courier-page-heading"><div><span class="courier-eyebrow">ESPACIO DE REPARTIDOR</span><h1>Mis repartos</h1><p>Gestiona tus entregas y mantén actualizado su estado.</p></div><div class="courier-presence-card" id="courierPresenceCard"></div></header><div id="courierAssignments" class="courier-assignments"><p class="admin-empty">Cargando tus asignaciones…</p></div></section>';
 renderCourierPresenceCard();
 const host=$("#courierAssignments");if(!host)return;
 const render=async()=>{
  if(courierRiderNavigationMap){courierRiderNavigationMap.remove();courierRiderNavigationMap=null}
  host.innerHTML='<p class="admin-empty">Actualizando asignaciones…</p>';
  const {data,error}=await db.from("courier_delivery_orders").select("*").order("assigned_at",{ascending:false});
  if(error){host.innerHTML='<p class="admin-empty">No se pudieron cargar tus repartos: '+esc(error.message)+'</p>';return}
  const rows=data||[];
  const rejectionPermissions=new Map();
  const rejectionChecks=await Promise.all(rows.filter(row=>["assigned","accepted"].includes(row.assignment_status)).map(async row=>{
   const {data:allowed,error:permissionError}=await db.rpc("cercasv_can_reject_delivery",{p_assignment_id:row.assignment_id});
   if(permissionError){console.warn("Courier rejection permission:",permissionError.message);return [String(row.assignment_id),false]}
   return [String(row.assignment_id),allowed===true];
  }));
  rejectionChecks.forEach(([id,allowed])=>rejectionPermissions.set(id,allowed));
  const trackingByOrder=new Map();
  if(rows.length){const {data:trackingRows,error:trackingError}=await db.from("order_tracking").select("order_id,status,updated_at,expires_at").in("order_id",rows.map(r=>r.order_id));if(trackingError)console.warn("Courier tracking:",trackingError.message);(trackingRows||[]).forEach(row=>trackingByOrder.set(String(row.order_id),row))}
  if(!rows.length){host.innerHTML='<div class="courier-empty-state"><span aria-hidden="true">📦</span><h2>No tienes repartos asignados</h2><p>Cuando un negocio te asigne una entrega, aparecerá aquí.</p><button type="button" class="btn btn-outline" id="courierRefresh">Actualizar repartos</button></div>';$("#courierRefresh")?.addEventListener("click",render);return}
  const labels={assigned:"Asignado",accepted:"Aceptado",picked_up:"Pedido recogido",delivered:"Entregado",incident:"Incidencia",rejected:"Rechazado",cancelled:"Cancelado"};
  const navigableRows=activeWorkspaceTab==="pedidos"?rows.filter(r=>["assigned","accepted","picked_up"].includes(r.assignment_status)&&r.metodo_entrega==="delivery"&&r.assignment_status==="picked_up"&&r.order_status==="en_camino"&&r.destination_latitude!=null&&r.destination_longitude!=null&&Number.isFinite(Number(r.destination_latitude))&&Number.isFinite(Number(r.destination_longitude))):[];
  const navigationPanel=navigableRows.length?'<section class="rider-navigation-panel"><div class="rider-navigation-heading"><div><span class="courier-eyebrow">NAVEGACIÓN DE ENTREGA</span><h2>¿A dónde vamos?</h2><p>Selecciona una entrega para ver su destino y trazar la ruta desde tu ubicación.</p></div><span class="rider-navigation-pin" aria-hidden="true">⌖</span></div><label class="rider-navigation-select-label" for="riderNavigationOrder">Destino de entrega</label><select id="riderNavigationOrder">'+navigableRows.map(r=>'<option value="'+esc(r.order_id)+'">Pedido #'+esc(String(r.order_id).slice(0,8))+' · '+esc(r.nombre_receptor||r.municipio||"Cliente")+'</option>').join("")+'</select><div id="riderNavigationMap" class="rider-navigation-map" role="application" aria-label="Mapa de ruta al destino de entrega"></div><div class="rider-navigation-footer"><p id="riderNavigationStatus" aria-live="polite">El mapa muestra el punto de entrega. Activa tu ubicación para calcular la ruta.</p><button type="button" class="btn btn-primary" id="riderLocateAndRoute">⌖ Mi ubicación y ruta</button></div></section>':"";
  host.innerHTML=navigationPanel+'<div class="courier-list-toolbar"><div><b>'+rows.length+' '+(rows.length===1?"reparto asignado":"repartos asignados")+'</b><small>Actualiza la lista para consultar los últimos cambios.</small></div><button type="button" class="btn btn-outline" id="courierRefresh">↻ Actualizar</button></div>'+rows.map(r=>{
   const canAccept=["aceptado","preparando","listo_recoger","en_camino"].includes(r.order_status),canReject=rejectionPermissions.get(String(r.assignment_id))===true&&["preparando","listo_recoger","en_camino"].includes(r.order_status);const next=r.assignment_status==="assigned"?[...(canAccept?["accepted"]:[]),...(canReject?["rejected"]:[]),"incident"]:r.assignment_status==="accepted"?[...(canReject?["rejected"]:[]),...(r.order_status==="listo_recoger"?["picked_up"]:[]),"incident"]:r.assignment_status==="picked_up"?(r.order_status==="en_camino"?["delivered","incident"]:["incident"]):[];
   const buttons=next.map(st=>'<button type="button" class="btn '+(st==="incident"||st==="rejected"?"btn-outline":"btn-primary")+'" data-courier-status="'+st+'" data-assignment="'+esc(r.assignment_id)+'">'+({accepted:"Aceptar reparto",rejected:"Rechazar reparto",picked_up:"Confirmar recogida",delivered:"Marcar entregado",incident:"Reportar incidencia"}[st])+'</button>').join("");
   const items=Array.isArray(r.items)?r.items.map(x=>'<li>'+esc(x.nombre_producto)+' × '+formatQuantity(x.cantidad,x.unidad_medida)+'</li>').join(""):"";
   const address=[r.direccion_texto,r.colonia,r.municipio,r.departamento].filter(Boolean).join(", ");
   const destination=encodeURIComponent(address);
   const navigation=address?'<div class="courier-navigation-links"><a class="btn btn-outline" href="https://www.google.com/maps/dir/?api=1&destination='+destination+'" target="_blank" rel="noopener noreferrer">Abrir en Google Maps ↗</a><a class="btn btn-outline" href="https://waze.com/ul?q='+destination+'&navigate=yes" target="_blank" rel="noopener noreferrer">Abrir en Waze ↗</a></div>':"";
   const tracking=trackingByOrder.get(String(r.order_id)),trackingActive=tracking?.status==="active"&&new Date(tracking.expires_at).getTime()>Date.now();
   const trackingButton=r.assignment_status==="picked_up"&&r.order_status==="en_camino"?(trackingActive&&orderTracking.hasWatch(r.order_id)?'<span class="courier-tracking-active">● Ubicación compartida</span><button type="button" class="btn btn-outline" data-stop-delivery-tracking="'+esc(r.order_id)+'">Dejar de compartir</button>':'<button type="button" class="btn btn-outline" data-start-delivery-tracking="'+esc(r.order_id)+'">'+(trackingActive?"Reanudar ubicación":"Compartir ubicación")+"</button>"):"";
   const incidentNotice=r.assignment_status==="incident"?'<div class="seller-order-note courier-incident-notice"><b>Incidencia pendiente de revisión</b><p>El negocio debe revisar el caso antes de liberar o reasignar este pedido.</p></div>':r.assignment_status==="cancelled"&&String(r.assignment_notes||"").includes("Resolución:")?'<div class="seller-order-note courier-incident-notice is-resolved"><b>Incidencia resuelta</b><p>El negocio cerró esta asignación. Consulta el estado actualizado en Mis pedidos.</p></div>':"";
   const readyForPickup=r.metodo_entrega==="delivery"&&r.order_status==="listo_recoger"&&["assigned","accepted"].includes(r.assignment_status);
   return '<article class="order-card seller-order-card courier-delivery-card '+(readyForPickup?"is-ready-for-pickup":"")+'" data-assignment-id="'+esc(r.assignment_id)+'"><div class="seller-order-top courier-delivery-card-head"><div><small>ENTREGA</small><b>#'+esc(String(r.order_id).slice(0,8))+'</b></div><span class="courier-status-badge is-'+esc(r.assignment_status)+'">'+esc(labels[r.assignment_status]||r.assignment_status)+'</span></div><div class="seller-order-section courier-delivery-customer"><b>DATOS DEL CLIENTE</b><span>'+esc(r.nombre_receptor||"Sin nombre")+'</span>'+(r.telefono_receptor?'<a href="tel:'+esc(r.telefono_receptor)+'">'+esc(r.telefono_receptor)+'</a>':"")+'<span>'+esc(address||"Dirección no disponible")+'</span>'+navigation+(r.referencias?'<span>Referencia: '+esc(r.referencias)+'</span>':"")+'</div><div class="seller-order-section courier-delivery-products"><b>PRODUCTOS DEL PEDIDO</b><ul>'+items+'</ul></div>'+(r.notas_comprador?'<div class="seller-order-note"><b>Indicaciones</b><p>'+esc(r.notas_comprador)+'</p></div>':"")+incidentNotice+(readyForPickup?'<div class="courier-ready-pickup-alert" role="status"><b>📦 Pedido listo para recoger</b><span>El negocio terminó de prepararlo. Confirma la recogida cuando tengas el pedido contigo.</span></div>':r.assignment_status==="accepted"&&r.order_status!=="en_camino"?'<small>Esperando que el negocio marque el pedido como “Listo para recoger”.</small>':"")+(r.assignment_notes?'<div class="seller-order-note"><b>Notas del reparto</b><p>'+esc(r.assignment_notes)+'</p></div>':"")+'<small class="seller-order-date">Asignado: '+esc(new Date(r.assigned_at).toLocaleString("es-SV"))+'</small><div class="business-shortcuts courier-delivery-actions">'+buttons+trackingButton+'</div></article>';
  }).join("");
  $("#courierRefresh")?.addEventListener("click",render);
  const navigationMapHost=host.querySelector("#riderNavigationMap");
  if(navigationMapHost&&window.L){
   const orderSelect=host.querySelector("#riderNavigationOrder"),routeStatus=host.querySelector("#riderNavigationStatus"),routeButton=host.querySelector("#riderLocateAndRoute");
   let riderMap=courierRiderNavigationMap,routeLayer=null,riderPosition=null,destinationMarker=null,riderMarker=null;
   const selectedDestination=()=>navigableRows.find(item=>String(item.order_id)===String(orderSelect?.value))||navigableRows[0];
   const destinationPoint=item=>[Number(item.destination_latitude),Number(item.destination_longitude)];
   riderMap=L.map(navigationMapHost,{scrollWheelZoom:false}).setView(destinationPoint(selectedDestination()),15);courierRiderNavigationMap=riderMap;
   L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(riderMap);
   const destinationIcon=L.divIcon({className:"rider-map-destination-icon",html:"<span>⌖</span>",iconSize:[36,36],iconAnchor:[18,34]});
   const riderIcon=L.divIcon({className:"rider-map-current-icon",html:"<span></span>",iconSize:[22,22],iconAnchor:[11,11]});
   function showDestination(){
    const item=selectedDestination();if(!item)return;
    const point=destinationPoint(item);
    if(destinationMarker)destinationMarker.setLatLng(point);else destinationMarker=L.marker(point,{icon:destinationIcon}).addTo(riderMap);
    destinationMarker.bindPopup("<b>Destino de entrega</b><br>"+esc(item.nombre_receptor||"Cliente")+"<br>"+esc([item.direccion_texto,item.colonia,item.municipio].filter(Boolean).join(", ")));
    if(routeLayer){riderMap.removeLayer(routeLayer);routeLayer=null}
    if(riderPosition){drawRoute()}else{riderMap.setView(point,16);if(routeStatus)routeStatus.textContent="Destino marcado. Pulsa «Mi ubicación y ruta» para calcular el recorrido desde donde estás."}
   }
   async function drawRoute(){
    const item=selectedDestination();if(!item||!riderPosition)return;
    const [lat,lng]=destinationPoint(item);
    if(routeStatus)routeStatus.textContent="Calculando recorrido por carretera…";
    try{
     const response=await fetch("https://router.project-osrm.org/route/v1/driving/"+riderPosition.lng+","+riderPosition.lat+";"+lng+","+lat+"?overview=full&geometries=geojson");
     if(!response.ok)throw new Error("El servicio de rutas no respondió.");
     const result=await response.json(),route=result.routes?.[0];
     if(!route)throw new Error("No encontramos una ruta por carretera para este destino.");
     if(routeLayer)riderMap.removeLayer(routeLayer);
     routeLayer=L.geoJSON(route.geometry,{style:{color:"#24845b",weight:6,opacity:.88}}).addTo(riderMap);
     riderMap.fitBounds(routeLayer.getBounds().pad(.16));
     if(routeStatus)routeStatus.textContent=(route.distance/1000).toFixed(1)+" km · "+Math.max(1,Math.round(route.duration/60))+" min estimados por carretera. El tiempo puede variar con el tráfico.";
    }catch(error){if(routeStatus)routeStatus.textContent=error.message||"No se pudo calcular la ruta. Puedes abrir el destino en Google Maps o Waze desde el pedido."}
   }
   function locateAndRoute(){
    if(!navigator.geolocation){if(routeStatus)routeStatus.textContent="Este navegador no permite obtener tu ubicación.";return}
    routeButton.disabled=true;routeButton.textContent="Localizando…";
    navigator.geolocation.getCurrentPosition(position=>{
     riderPosition={lat:position.coords.latitude,lng:position.coords.longitude};
     if(riderMarker)riderMarker.setLatLng([riderPosition.lat,riderPosition.lng]);else riderMarker=L.marker([riderPosition.lat,riderPosition.lng],{icon:riderIcon}).addTo(riderMap).bindPopup("Tu ubicación actual");
     routeButton.disabled=false;routeButton.textContent="↻ Actualizar ruta";drawRoute();
    },error=>{
     const message=error.code===1?"Permite el acceso a tu ubicación para calcular la ruta.":error.code===2?"No pudimos obtener tu ubicación. Comprueba el GPS.":"La ubicación tardó demasiado. Inténtalo de nuevo.";
     if(routeStatus)routeStatus.textContent=message;routeButton.disabled=false;routeButton.textContent="⌖ Mi ubicación y ruta";
    },{enableHighAccuracy:true,timeout:20000,maximumAge:15000});
   }
   orderSelect?.addEventListener("change",showDestination);
   routeButton?.addEventListener("click",locateAndRoute);
   showDestination();setTimeout(()=>riderMap.invalidateSize(),120);
  }else if(navigationMapHost){navigationMapHost.innerHTML='<p class="rider-navigation-unavailable">El mapa no está disponible en este momento.</p>'}
  host.querySelectorAll("[data-start-delivery-tracking]").forEach(button=>button.addEventListener("click",()=>beginOrderLocationTracking(button.dataset.startDeliveryTracking,"delivery",button,()=>render())));
  host.querySelectorAll("[data-stop-delivery-tracking]").forEach(button=>button.addEventListener("click",()=>endOrderLocationTracking(button.dataset.stopDeliveryTracking,"delivery",button,()=>render())));
  host.querySelectorAll("[data-courier-status]").forEach(button=>button.addEventListener("click",async()=>{
   const next=button.dataset.courierStatus;
   let note=null;
   let confirmationCode=null;
   if(next==="incident"||next==="rejected"){note=prompt(next==="rejected"?"Indica por qué rechazas este reparto:":"Describe brevemente la incidencia:");if(note===null)return;if(!note.trim()){notify(next==="rejected"?"Debes indicar el motivo del rechazo.":"Debes describir la incidencia.");return}}
   if(next==="delivered"){confirmationCode=prompt("Solicita al comprador el código de entrega de 6 dígitos:");if(confirmationCode===null)return;confirmationCode=confirmationCode.trim();if(!/^[0-9]{6}$/.test(confirmationCode)){notify("El código debe tener exactamente 6 dígitos.");return}}
   button.disabled=true;
   try{
    const {data:updated,error}=await db.rpc("cercasv_update_delivery_assignment",{p_assignment_id:button.dataset.assignment,p_new_status:next,p_notes:note,p_confirmation_code:confirmationCode});
    if(error)throw error;
    if(updated===false){notify(next==="delivered"?"Código incorrecto, inexistente o temporalmente bloqueado. Comprueba el código con el comprador.":"No se pudo actualizar el reparto.");button.disabled=false;return}
    if(next==="delivered"){const assignment=await db.from("delivery_assignments").select("order_id").eq("id",button.dataset.assignment).maybeSingle();if(assignment.data?.order_id)await endOrderLocationTracking(assignment.data.order_id,"delivery",null);else console.warn("Delivery tracking: no se pudo resolver el pedido para cerrar el seguimiento remoto.")}
    notify(({accepted:"Reparto aceptado",rejected:"Reparto rechazado. El negocio podrá asignarlo a otra persona.",picked_up:"Recogida confirmada",delivered:"Entrega completada",incident:"Incidencia registrada"})[next]);
    await render();
   }catch(error){
    notify(error?.message||"No pudimos confirmar la operación. Comprueba tu conexión y actualiza los repartos.");
    button.disabled=false;
    await render();
   }
  }));
 };
 await render();
 if(courierDeliveryRealtimeChannel)db.removeChannel(courierDeliveryRealtimeChannel);
 courierDeliveryRealtimeChannel=db.channel("courier-deliveries-live-"+String(user.id))
  .on("postgres_changes",{event:"*",schema:"public",table:"delivery_assignments",filter:"courier_id=eq."+user.id},()=>{
   if(activeWorkspace!=="repartidor"||!document.querySelector("#courierAssignments"))return;
   if(courierDeliveryRefreshTimer)clearTimeout(courierDeliveryRefreshTimer);
   courierDeliveryRefreshTimer=setTimeout(()=>{courierDeliveryRefreshTimer=null;if(activeWorkspace==="repartidor"&&document.querySelector("#courierAssignments"))render()},500);
  })
  .on("postgres_changes",{event:"*",schema:"public",table:"pedidos"},()=>{
   if(activeWorkspace!=="repartidor"||!document.querySelector("#courierAssignments"))return;
   if(courierDeliveryRefreshTimer)clearTimeout(courierDeliveryRefreshTimer);
   courierDeliveryRefreshTimer=setTimeout(()=>{courierDeliveryRefreshTimer=null;if(activeWorkspace==="repartidor"&&document.querySelector("#courierAssignments"))render()},500);
  })
  .subscribe(status=>{if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.warn("Courier deliveries Realtime:",status)});
}

function persistWorkspaceState(){
 if(!user?.id)return false;
 const state={workspace:activeWorkspace,tab:activeWorkspaceTab,businessSection:activeBusinessSection,userId:user.id,businessId:localStorage.getItem("cercasv_active_business")||null};
 savedWorkspaceState=state;
 return workspaceState.save(state);
}
function workspaceAllowed(workspace){return workspaceState.workspaceAllowed(workspace,Boolean(user),hasRole)}
function defaultWorkspaceForUser(){return workspaceState.defaultWorkspace(hasRole)}
async function restoreSavedWorkspace(){
 if(!workspaceRestorePending||!profileLoaded)return;
 try{
  /* Sin sesión se muestra Comprador, pero no se destruye el último espacio
     autenticado. La restauración queda pendiente para cuando la sesión esté lista. */
  if(!user){
   activeWorkspace="comprador";activeWorkspaceTab="inicio";activeBusinessSection="inicio";
   showPage("home");renderWorkspaceNav();return;
  }
  savedWorkspaceState=workspaceState.read();
  const sameUser=!savedWorkspaceState.userId||savedWorkspaceState.userId===user.id;
  if(!sameUser){
   savedWorkspaceState={};
   localStorage.removeItem("cercasv_active_business");
   activeWorkspace=defaultWorkspaceForUser();
   activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0];
   activeBusinessSection="inicio";
  }else{
   activeWorkspace=workspaceState.normalizeWorkspace(savedWorkspaceState.workspace);
   activeWorkspaceTab=workspaceState.normalizeTab(activeWorkspace,savedWorkspaceState.tab);
   activeBusinessSection=workspaceState.normalizeBusinessSection(savedWorkspaceState.businessSection);
   if(savedWorkspaceState.businessId)localStorage.setItem("cercasv_active_business",savedWorkspaceState.businessId);
  }
  let sellerAccessAllowed=false;
  if(activeWorkspace==="vendedor"&&!workspaceAllowed("vendedor")){
   try{const businesses=await getAccessibleBusinesses();sellerAccessAllowed=Array.isArray(businesses)&&businesses.length>0}
   catch(error){console.warn("Restore seller workspace access:",error)}
  }
  if(!workspaceAllowed(activeWorkspace)&&!(activeWorkspace==="vendedor"&&sellerAccessAllowed)){
   activeWorkspace=defaultWorkspaceForUser();
   activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0];
   activeBusinessSection="inicio";
  }
  if(!WORKSPACE_TABS[activeWorkspace]?.includes(activeWorkspaceTab))activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0];
  if(activeWorkspace==="vendedor"){
   activeBusinessSection=allowedBusinessSection(savedWorkspaceState.businessSection||activeWorkspaceTab);
   activeWorkspaceTab=activeBusinessSection;
   renderWorkspaceNav();showPage("business");
  }else if(activeWorkspace==="admin"){
   renderWorkspaceNav();
   if(activeWorkspaceTab==="cuenta")showPage("account");
   else{
    const tab={negocios:"shops",productos:"products",pedidos:"orders",usuarios:"users",cuentas:"accounts",repartidores:"riders",recuperaciones:"recovery",cobertura:"coverage",cuenta:"account"}[activeWorkspaceTab]||"shops";
    await adminPanel(tab);
   }
  }else if(activeWorkspace==="repartidor"){
   renderWorkspaceNav();
   if(activeWorkspaceTab==="cuenta")showPage("account");else await courierPanel();
  }else{
   renderWorkspaceNav();
   if(activeWorkspaceTab==="pedidos")showPage("orders");
   else if(activeWorkspaceTab==="cuenta")showPage("account");
   else showPage("home");
  }
  persistWorkspaceState();
 }finally{
  workspaceRestorePending=false;
  document.body.classList.remove("workspace-booting");
  renderWorkspaceNav();
 }
}
async function workspaceSelector(){
 if(!user){authModal("registro");return}
 let businesses=[];
 try{businesses=await getAccessibleBusinesses()}catch(error){console.warn("Workspace business access:",error)}
 const approvedBusinesses=businesses.filter(shop=>String(shop.estado||"").toLowerCase()==="aprobado");
 const hasBusinessRole=hasRole("vendedor")||approvedBusinesses.length>0;
 const hasBusinessRequest=businesses.some(shop=>["pendiente","requiere_correccion","rechazado","suspendido"].includes(String(shop.estado||"").toLowerCase()));
 const spaces=[
  ...(hasRole("comprador")?[{role:"comprador",title:"Comprar",description:"Explora negocios, gestiona tus pedidos y favoritos.",icon:"🛍️",kind:"active",action:()=>{activeWorkspace="comprador";activeWorkspaceTab="inicio";showPage("home");renderWorkspaceNav()}}]:[]),
  ...(hasBusinessRole?[{role:"vendedor",title:"Mi negocio",description:approvedBusinesses.length>1?approvedBusinesses.length+" negocios disponibles · Catálogo, pedidos y ventas.":"Administra tu tienda, productos, inventario y pedidos.",icon:"🏪",kind:"active",action:()=>{activeWorkspace="vendedor";activeWorkspaceTab="inicio";activeBusinessSection="inicio";sellerPanel();renderWorkspaceNav()}}]:[]),
  ...(hasRole("repartidor")?[{role:"repartidor",title:"Mis repartos",description:"Gestiona entregas, confirma recogidas y reporta incidencias.",icon:"🚚",kind:"active",action:()=>{activeWorkspace="repartidor";activeWorkspaceTab="trabajo";courierPanel();renderWorkspaceNav()}}]:[]),
  ...(hasRole("admin")?[{role:"admin",title:"Administración",description:"Gestiona usuarios, negocios y operaciones de CercaSV.",icon:"⚙️",kind:"active",action:()=>{activeWorkspace="admin";activeWorkspaceTab="negocios";adminPanel("shops");renderWorkspaceNav()}}]:[]),
  ...(!hasBusinessRole&&!hasRole("admin")?[{role:"apply-business",title:hasBusinessRequest?"Solicitud de negocio":"Abrir un negocio",description:hasBusinessRequest?"Consulta el estado o continúa las correcciones de tu solicitud.":"Publica tu negocio en CercaSV y gestiona tus productos y pedidos.",icon:"🏪",kind:"apply",action:()=>sellerPanel(),cta:hasBusinessRequest?"Consultar solicitud":"Enviar solicitud"}]:[]),
  ...(!hasRole("repartidor")&&!hasRole("admin")?[{role:"apply-rider",title:"Ser repartidor",description:"Registra tus datos y vehículo para solicitar acceso al espacio de repartos.",icon:"🛵",kind:"apply",action:()=>riderApplicationPanel()}]:[])
 ];
 const active=spaces.filter(x=>x.kind==="active"),apply=spaces.filter(x=>x.kind==="apply");
 const card=x=>{const current=x.kind==="active"&&x.role===activeWorkspace;return '<button type="button" class="workspace-card '+(x.kind==="apply"?"workspace-join-card":"workspace-active-card")+(current?" workspace-current":"")+'" aria-current="'+(current?"page":"false")+'" data-workspace="'+x.role+'"><span class="workspace-icon">'+x.icon+'</span><span class="workspace-copy"><b>'+x.title+'</b><small>'+x.description+'</small><em>'+(current?"Espacio actual":(x.cta||"Entrar a este espacio"))+' <span aria-hidden="true">'+(current?"✓":"↗")+'</span></em></span><span class="workspace-arrow" aria-hidden="true">'+(current?"✓":"›")+'</span></button>'};
 modal("Tu cuenta en CercaSV",'<div class="workspace-selector"><div class="workspace-welcome"><span class="workspace-eyebrow">UN SOLO ACCESO · MÁS POSIBILIDADES</span><h3>Todo CercaSV, desde tu cuenta</h3><p>Accede a tus espacios activos o solicita una nueva modalidad. Puedes comprar, emprender y repartir con la misma cuenta.</p><div class="workspace-welcome-tags"><span>Comprar</span><span>Emprender</span><span>Repartir</span></div></div>'+(active.length?'<section class="workspace-group"><div class="workspace-group-heading"><h4 class="workspace-section-title">Tus espacios</h4><span>'+active.length+' activo'+(active.length===1?"":"s")+'</span></div><div class="workspace-grid">'+active.map(card).join("")+'</div></section>':'')+(apply.length?'<section class="workspace-group workspace-join-group"><div class="workspace-group-heading"><h4 class="workspace-section-title">Descubre nuevas oportunidades</h4><span>Solicitudes</span></div><div class="workspace-grid workspace-join-grid">'+apply.map(card).join("")+'</div></section>':'')+'<p class="workspace-footnote"><span aria-hidden="true">ⓘ</span> Los espacios de negocio y reparto requieren aprobación administrativa. Cada modalidad mantiene sus propios permisos.</p></div>',{fullScreen:false});
 const screen=$("#modal .modal-content");
 screen?.querySelectorAll("[data-workspace]").forEach(button=>button.addEventListener("click",async()=>{const target=spaces.find(x=>x.role===button.dataset.workspace);if(target){$("#closeModal")?.click();if(activeWorkspace==="repartidor"&&target.role!=="repartidor")await stopCourierPresence();target.action();if(target.kind==="active")persistWorkspaceState()}}));
}
async function openBusinessSection(section){
 const allowed=["inicio","productos","pedidos","inventario","rendimiento"];
 activeBusinessSection=allowed.includes(section)?section:"inicio";
 activeWorkspace="vendedor";activeWorkspaceTab=activeBusinessSection;renderWorkspaceNav();showPage("business");persistWorkspaceState();
}
function allowedBusinessSection(section){return workspaceState.normalizeBusinessSection(section)}
function organizeBusinessWorkspace(root,shop,list,sales,pending,permissions,screen){
 const selector=root.querySelector(".business-switcher-label"),hero=root.querySelector(".business-store-hero");
 root.querySelectorAll(".business-section-heading").forEach(el=>{if(el.querySelector("h2")?.textContent.trim()==="Resumen")el.remove()});
 const adminHeading=[...root.querySelectorAll(".business-section-heading:not(.business-products-heading)")].find(el=>el.querySelector("h2")?.textContent.trim()==="Administrar");
 const metrics=root.querySelector(".business-metrics-enhanced"),shortcuts=root.querySelector(".business-shortcuts-enhanced");
 const productsHeading=root.querySelector(".business-products-heading"),productList=root.querySelector(".business-product-list");
 if(!shortcuts||!hero||!metrics)return;
 root.querySelectorAll("#businessAddProduct,#businessAddProductTop,#businessAddProductInline").forEach(button=>button.remove());
 const makePanel=(key,title,description)=>{
  const panel=document.createElement("section");panel.className="business-workspace-panel";panel.dataset.businessSection=key;
  panel.innerHTML='<header class="business-panel-heading"><div><span>GESTIÓN DEL NEGOCIO</span><h2>'+esc(title)+'</h2><p>'+esc(description)+'</p></div></header>';return panel;
 };
 const home=makePanel("inicio","Inicio","Resumen operativo y tareas que necesitan atención.");
 const products=makePanel("productos","Productos","Administra el catálogo, los precios y la publicación.");
 products.querySelector(".business-panel-heading")?.insertAdjacentHTML("beforeend",'<div class="business-products-toolbar"><div class="business-products-primary-actions"><button type="button" class="btn btn-outline" id="businessPreviewProducts">◉ Ver como comprador</button></div><div class="business-products-tools"><label class="business-product-search"><span aria-hidden="true">⌕</span><input type="search" id="businessProductSearch" placeholder="Buscar producto…" autocomplete="off"></label><select id="businessProductFilter" aria-label="Filtrar productos"><option value="todos">Todos los estados</option><option value="publicado">Publicados</option><option value="pausado">Pausados</option><option value="agotado">Agotados</option></select></div><div class="business-products-selection"><label class="business-select-all"><input type="checkbox" id="businessSelectAll"> Seleccionar visibles</label><span id="businessProductCount" aria-live="polite">'+list.length+' productos</span><button type="button" class="btn btn-outline" id="businessDeleteSelected" disabled>Eliminar seleccionados</button></div></div>');
 const orders=makePanel("pedidos","","");
 orders.querySelector(".business-panel-heading")?.remove();
 const inventory=makePanel("inventario","Inventario","Controla existencias, compras y movimientos.");
 const performance=makePanel("rendimiento","Rendimiento","Consulta las ventas y el comportamiento de tu tienda.");
 home.prepend(hero);home.append(metrics);adminHeading?.remove();
 const homeOutOfStock=list.filter(p=>Number(p.stock)<=0).length;
 const attentionItems=[];
 if(pending>0)attentionItems.push('<div><b>'+Number(pending)+' pedido(s) por atender</b><small>Revisa los pedidos nuevos y en preparación.</small></div><button type="button" class="btn btn-outline" data-home-section="pedidos">Ver pedidos</button>');
 if(homeOutOfStock>0)attentionItems.push('<div><b>'+homeOutOfStock+' producto(s) agotado(s)</b><small>Comprueba existencias antes de seguir vendiendo.</small></div><button type="button" class="btn btn-outline" data-home-section="inventario">Ver inventario</button>');
 if(attentionItems.length){
  const attention=document.createElement("section");attention.className="business-home-attention";
  attention.innerHTML='<div class="business-home-block-heading"><b>Requiere atención</b><span>'+attentionItems.length+' aviso(s)</span></div>'+attentionItems.map(item=>'<article>'+item+'</article>').join("");
  home.append(attention);
 }
 if(permissions.canViewOrders){
  const statusLabels={recibido:"Nuevo",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",listo_recoger:"Listo para recoger",recogido:"Recogido",cancelado:"Cancelado",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido"};
  const recent=(sales||[]).slice(0,3),activity=document.createElement("section");activity.className="business-home-activity";
  const statusClass={recibido:"new",aceptado:"progress",preparando:"progress",en_camino:"progress",listo_recoger:"progress",entregado:"done",recogido:"done",recibido_comprador:"done",cancelado:"cancelled",costo_acordado:"progress",despachado:"progress"};
  activity.innerHTML='<div class="business-home-block-heading"><div><b>Actividad reciente</b><small>Últimos movimientos de tu tienda</small></div><button type="button" class="btn btn-outline" data-home-section="pedidos">Ver todos</button></div>'+(recent.length?'<div class="business-home-order-list">'+recent.map(o=>{const date=new Date(o.creado_en),dateLabel=Number.isNaN(date.getTime())?"Fecha no disponible":date.toLocaleString("es-SV",{day:"2-digit",month:"short",hour:"numeric",minute:"2-digit"});return '<article class="business-home-order"><div class="business-home-order-main"><b>Pedido #'+esc(String(o.id).slice(0,8))+'</b><small>'+esc(dateLabel)+'</small></div><div class="business-home-order-meta"><span class="business-home-order-status is-'+(statusClass[o.estado]||"other")+'">'+esc(statusLabels[o.estado]||o.estado||"Sin estado")+'</span><strong>'+money(o.total)+'</strong></div></article>'}).join("")+'</div>':'<p class="business-section-empty">Todavía no hay actividad de pedidos.</p>');
  home.append(activity);
 }
 products.querySelector("#businessPreviewProducts")?.addEventListener("click",()=>openStore(shop.id));
 const orderButton=shortcuts.querySelector("#businessOrders"),purchaseButton=shortcuts.querySelector("#businessInventoryPurchase");
 const movementButton=shortcuts.querySelector("#businessInventoryManual"),historyButton=shortcuts.querySelector("#businessInventoryHistory");
 const addButton=shortcuts.querySelector("#businessAddProduct"),brandButton=shortcuts.querySelector("#businessEditBrandCard");
 const previewButton=shortcuts.querySelector("#businessPreviewCard"),membersButton=shortcuts.querySelector("#businessMembers");
 if(permissions.canViewOrders){
  orders.insertAdjacentHTML("beforeend",'<div class="business-orders-mount"><div class="seller-orders-loading">Cargando gestión de pedidos…</div></div>');
 }else orders.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene acceso a los pedidos de esta tienda.</p>');
 if(orderButton)orderButton.remove();
 if(purchaseButton||movementButton||historyButton){const actions=document.createElement("div");actions.className="business-shortcuts business-shortcuts-enhanced business-inventory-actions";[purchaseButton,movementButton,historyButton].filter(Boolean).forEach(button=>actions.append(button));inventory.append(actions)}
 else inventory.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene permisos para administrar el inventario.</p>');
 window.CercaSvSellerInventory.create({db,$,esc,money,modal,notify,unitLabel,formatQuantity,unitStep,load,renderBusinessPage,createProductFromInventory:(name,onSaved)=>productForm(shop,{stock:0,nombre:name,onSaved})}).renderWorkspace({shop,list,inventory,permissions});
 if(productsHeading&&productList){
  if(list.length){
   const productStats=document.createElement("div");productStats.className="business-products-overview";
   const publishedCount=list.filter(p=>p.activo&&Number(p.stock)>0).length;
   const pausedCount=list.filter(p=>!p.activo).length;
   const emptyCount=list.filter(p=>Number(p.stock)<=0).length;
   productStats.innerHTML='<div><strong>'+list.length+'</strong><span>Productos</span></div><div><strong>'+publishedCount+'</strong><span>Disponibles</span></div><div><strong>'+pausedCount+'</strong><span>Pausados</span></div><div><strong>'+emptyCount+'</strong><span>Agotados</span></div>';
   const tableHead=document.createElement("div");tableHead.className="business-products-table-head";tableHead.setAttribute("aria-hidden","true");
   tableHead.innerHTML='<span></span><span>Producto</span><span>Precio</span><span>Existencias</span><span>Acciones</span>';
   products.append(productsHeading,productStats,tableHead,productList);
  }else products.append(productsHeading,productList);
 }else products.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene permisos para administrar el catálogo.</p>');
 if(!permissions.canCreateProducts){
  products.querySelector(".business-products-selection")?.remove();
  products.querySelectorAll(".business-product-select").forEach(el=>el.remove());
 }
 if(permissions.canViewStats)performance.insertAdjacentHTML("beforeend",'<div id="businessPerformanceContent"><div class="business-performance-card"><div class="business-performance-icon">↗</div><div><b>Estadísticas de ventas</b><p>Ventas entregadas, pedidos, ticket promedio y productos más vendidos. Las ventas no equivalen a ganancias.</p></div><button type="button" class="btn btn-primary" id="businessOpenAnalytics">Cargar rendimiento</button></div></div>');
 else performance.insertAdjacentHTML("beforeend",'<p class="business-section-empty">Tu rol no tiene acceso a las estadísticas.</p>');
 const teamSection=document.createElement("section");teamSection.className="business-home-team";
 teamSection.innerHTML='<div class="business-home-block-heading"><div><b>Equipo y reparto</b><small>Personas autorizadas para trabajar con tu negocio</small></div></div><div class="business-home-team-content"><p class="business-home-team-loading">Consultando equipo y disponibilidad…</p></div>';
 home.append(teamSection);
 (async()=>{
  const host=teamSection.querySelector(".business-home-team-content");
  const canManage=["owner","admin"].includes(shop?._membershipRole);
  const mode=String(shop?.delivery_dispatch_mode||"open");
  const modeLabel={open:"Flota CercaSV",team:"Repartidores de tu negocio",mixed:"Flota mixta"}[mode]||"Modalidad no definida";
  let couriers=[],presence=[];
  try{
   const {data,error}=await db.from("business_memberships").select("id,user_id,active").eq("business_id",shop.id).eq("role","courier");
   if(error)throw error;
   couriers=(data||[]).filter(x=>x.active);
   const ids=couriers.map(x=>x.user_id);
   if(ids.length){
    const result=await db.from("courier_presence").select("user_id,is_online,is_available,last_seen").in("user_id",ids);
    if(result.error)throw result.error;
    presence=result.data||[];
   }
   const online=couriers.filter(c=>{const p=presence.find(x=>String(x.user_id)===String(c.user_id));return p?.is_online&&p?.is_available&&p?.last_seen&&Date.now()-new Date(p.last_seen).getTime()<90000}).length;
   host.innerHTML='<div class="business-home-team-stats"><div><strong>'+couriers.length+'</strong><span>Repartidores locales activos</span></div><div><strong>'+online+'</strong><span>Conectados y disponibles</span></div></div><div class="business-home-team-mode"><span>Modalidad de reparto</span><b>'+esc(modeLabel)+'</b></div><p class="business-home-team-note">'+(couriers.length?'Tu negocio tiene '+couriers.length+' repartidor(es) local(es) asignado(s).':'Todavía no has agregado un repartidor local a este negocio.')+'</p>'+(canManage?'<button type="button" class="btn btn-primary" id="businessManageCouriers">'+(couriers.length?"Gestionar equipo y repartidores":"＋ Configurar repartidor local")+'</button>':'');
   host.querySelector("#businessManageCouriers")?.addEventListener("click",()=>manageBusinessMembers(shop,screen));
  }catch(error){
   host.innerHTML='<p class="business-home-team-note">No se pudo consultar el equipo: '+esc(error.message||"Error de conexión")+'</p>'+(canManage?'<button type="button" class="btn btn-outline" id="businessManageCouriers">Gestionar equipo</button>':'');
   host.querySelector("#businessManageCouriers")?.addEventListener("click",()=>manageBusinessMembers(shop,screen));
  }
 })();
 [addButton,brandButton,previewButton,membersButton].filter(Boolean).forEach(button=>button.remove());
 shortcuts.remove();
 [home,products,orders,inventory,performance].forEach(panel=>root.append(panel));
 root.querySelectorAll("[data-business-section]").forEach(panel=>{panel.hidden=panel.dataset.businessSection!==allowedBusinessSection(activeBusinessSection)});
 root.querySelectorAll("[data-home-section]").forEach(button=>button.addEventListener("click",()=>openBusinessSection(button.dataset.homeSection)));
 if(permissions.canViewOrders)sellerOrders(shop,{container:"#businessContent .business-orders-mount"});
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
   ["trabajo","Mis repartos","🚚",()=>courierPanel()],
   ["cuenta","Cuenta","♙",()=>showPage("account")]
  ],
  admin:[
   ["productos","Productos","▤",()=>adminPanel("products")],
   ["negocios","Negocios","⌂",()=>adminPanel("shops")],
   ["pedidos","Pedidos","▣",()=>adminPanel("orders")],
   ["usuarios","Usuarios","♙",()=>adminPanel("users")],
   ["cuentas","Cuentas","▣",()=>adminPanel("accounts")],
   ["repartidores","Repartidores","♟",()=>adminPanel("riders")],
   ["recuperaciones","Recuperaciones","↻",()=>adminPanel("recovery")],
   ["cobertura","Cobertura","⌖",()=>adminPanel("coverage")],
   ["cuenta","Mi cuenta","♙",()=>adminPanel("account")]
  ]
 };
 const config=configs[activeWorkspace]||configs.comprador;
  document.body.dataset.workspace=activeWorkspace;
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
 const sellerCartButton=$("#cartBtn");
 if(sellerCartButton){
  const hideSellerCart=activeWorkspace==="vendedor";
  sellerCartButton.hidden=hideSellerCart;
  sellerCartButton.setAttribute("aria-hidden",hideSellerCart?"true":"false");
  sellerCartButton.style.display=hideSellerCart?"none":"";
 }
 if(desktop){desktop.hidden=!user;$("#desktopWorkspaceSwitch")?.addEventListener("click",workspaceSelector)}
}
function updateNav(){
 const login=$("#loginBtn");if(login){login.hidden=false;login.textContent=user?"Mi perfil":"Ingresar";login.classList.toggle("is-profile-shortcut",Boolean(user));login.onclick=()=>user?accountMenu():authModal("login")}
 const seller=$("#sellerBtn");
 if(seller){
  const label=user?"Mis espacios":"Únete";
  seller.innerHTML='<svg class="cs-icon" aria-hidden="true"><use href="#cs-store"/></svg><span class="action-label">'+label+'</span>';
  seller.title=user?"Abrir tus espacios o solicitar acceso a nuevas modalidades":"Crea tu cuenta y únete a CercaSV";
  seller.hidden=false;
  seller.onclick=async()=>{
   if(!user){authModal("registro");return}
   if(!profileLoaded){try{await refreshAuth()}catch(error){console.error("Seller access verification:",error);notify("No se pudieron verificar tus permisos. Intenta nuevamente.");return}}
   if(!user){authModal("login");return}
   workspaceSelector();
  };
 }
 const cartButton=$("#cartBtn");if(cartButton)cartButton.onclick=cartModal;
 if(profileLoaded&&user&&!workspaceRestorePending&&activeWorkspace!=="vendedor"&&!workspaceAllowed(activeWorkspace)){activeWorkspace=defaultWorkspaceForUser();activeWorkspaceTab=WORKSPACE_TABS[activeWorkspace][0];activeBusinessSection="inicio";persistWorkspaceState()}
 if(profileLoaded&&!user){activeWorkspace="comprador";activeWorkspaceTab="inicio";activeBusinessSection="inicio"}
 if(!workspaceRestorePending||(profileLoaded&&!user))renderWorkspaceNav();
 updateNotificationBadge();saveCart();
}
function passwordRecoveryRequestModal(){
 modal("Solicitar recuperación de cuenta",'<form id="passwordRecoveryRequestForm" class="form-grid"><p>Escribe el correo asociado a tu cuenta. Administración revisará la solicitud y verificará tu identidad.</p><label>Correo electrónico<input name="email" type="email" required maxlength="254"></label><p id="passwordRecoveryRequestMessage" role="status" aria-live="polite"></p><button class="btn btn-primary" type="submit">Enviar solicitud</button><button class="btn btn-outline" type="button" id="backToLoginFromRecovery">Volver a ingresar</button></form>');
 $("#backToLoginFromRecovery")?.addEventListener("click",()=>authModal("login"));
 $("#passwordRecoveryRequestForm")?.addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),message=$("#passwordRecoveryRequestMessage"),email=String(new FormData(form).get("email")||"").trim().toLowerCase();if(!email||button.disabled)return;button.disabled=true;button.textContent="Enviando…";const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"create_request",email}});if(error||!data?.success){message.textContent=data?.error||error?.message||"No se pudo registrar la solicitud.";button.disabled=false;button.textContent="Reintentar";return}form.innerHTML='<div class="recovery-request-success"><h3>Solicitud recibida</h3><p>Si los datos corresponden a una cuenta, administración podrá revisar la solicitud.</p><button class="btn btn-primary" type="button" id="recoveryRequestDone">Entendido</button></div>';$("#recoveryRequestDone")?.addEventListener("click",()=>authModal("login"))});
}
function authModal(mode="login"){modal(mode==="registro"?"Crear cuenta CercaSV":"Ingresar a CercaSV",'<form id="authForm" class="form-grid"><label>Correo<input name="email" type="email" required autocomplete="email"></label><label>Contraseña<input name="password" type="password" minlength="6" required autocomplete="'+(mode==="registro"?"new-password":"current-password")+'"></label>'+(mode==="registro"?'<label>Nombre completo<input name="nombre" required></label>':'')+'<button class="btn btn-primary" type="submit">'+(mode==="registro"?"Crear cuenta":"Ingresar")+'</button><button class="btn btn-outline" type="button" id="switchAuth">'+(mode==="registro"?"Ya tengo cuenta":"Crear cuenta")+'</button>'+(mode==="login"?'<button class="btn btn-outline" type="button" id="forgotPassword">Olvidé mi contraseña</button>':'')+'</form>');
if($("#switchAuth"))$("#switchAuth").onclick=()=>authModal(mode==="registro"?"login":"registro");if(mode==="login")$("#forgotPassword")?.addEventListener("click",passwordRecoveryRequestModal);$("#authForm").onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');if(button.disabled)return;const fd=new FormData(form),email=String(fd.get("email")||"").trim().toLowerCase(),password=String(fd.get("password")||"");button.disabled=true;button.textContent=mode==="registro"?"Creando cuenta…":"Ingresando…";try{let result;if(mode==="registro"){result=await db.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+window.location.pathname,data:{nombre_completo:String(fd.get("nombre")||"").trim(),rol:"comprador"}}})}else{result=await db.auth.signInWithPassword({email,password})}if(result.error){const code=result.error.code||"",message=result.error.message||"";if(code==="over_email_send_rate_limit"||message.toLowerCase().includes("email rate limit"))notify("Se alcanzó el límite de correos de confirmación. Espera antes de volver a intentarlo o configura SMTP.");else if(code==="invalid_credentials"||message.toLowerCase().includes("invalid login credentials"))notify("Correo o contraseña incorrectos. Revisa los datos o utiliza «Olvidé mi contraseña».");else notify(message);return}if(mode==="registro"&&result.data.user&&Array.isArray(result.data.user.identities)&&result.data.user.identities.length===0){notify("Ese correo ya está registrado. Inicia sesión o recupera la contraseña.");return}if(mode==="registro"&&!result.data.session){$("#modal").remove();confirmationModal(email);return}if(mode==="login"&&result.data.user&&!result.data.user.email_confirmed_at){await stopCourierPresence();await db.auth.signOut();user=null;profile=null;updateNav();$("#modal").remove();confirmationModal(email);notify("Confirma tu correo antes de iniciar sesión.");return}$("#modal").remove();await refreshAuth();notify(mode==="registro"?"Cuenta creada. Si te pide confirmar correo, revisa tu bandeja.":"Sesión iniciada");if(hasRole("vendedor"))sellerPanel()}catch(error){console.error("Authentication:",error);notify("No se pudo completar la operación. Comprueba tu conexión e inténtalo más tarde.")}finally{if(button.isConnected){button.disabled=false;button.textContent=mode==="registro"?"Crear cuenta":"Ingresar"}}}}
function confirmationModal(email){
modal("Confirma tu correo",'<p>Te enviamos un enlace de confirmación a <b>'+esc(email)+'</b>. Abre ese enlace para activar tu cuenta.</p><button class="btn btn-primary" id="resendConfirmation">Reenviar correo</button><button class="btn btn-outline" id="backToLogin">Volver a ingresar</button>');
if($("#resendConfirmation"))$("#resendConfirmation").onclick=async()=>{const {error}=await db.auth.resend({type:"signup",email,options:{emailRedirectTo:window.location.origin+window.location.pathname}});if(error)notify(error.message);else notify("Si el correo puede reenviarse, recibirás un nuevo enlace.");};
if($("#backToLogin"))$("#backToLogin").onclick=()=>authModal("login");
}
async function handlePasswordRecovery(){const hash=new URLSearchParams(window.location.hash.slice(1));const query=new URLSearchParams(window.location.search);if(hash.get("error")||query.get("error")){const message=hash.get("error_description")||query.get("error_description")||"El enlace no es válido o expiró.";modal("Enlace de recuperación",'<p>'+esc(message.replace(/\+/g," "))+'</p>'+ '<button class="btn btn-primary" id="retryRecovery">Solicitar otro enlace</button>');if($("#retryRecovery"))$("#retryRecovery").onclick=()=>{history.replaceState(null,"",window.location.pathname);authModal("login")};return}if(hash.get("type")!=="recovery")return;const {data,error}=await db.auth.getSession();if(error||!data.session){modal("Enlace de recuperación",'<p>La sesión de recuperación no está activa. Solicita un enlace nuevo e intenta de nuevo.</p><button class="btn btn-primary" id="retryRecovery">Solicitar otro enlace</button>');if($("#retryRecovery"))$("#retryRecovery").onclick=()=>{history.replaceState(null,"",window.location.pathname);authModal("login")};return}modal("Crear nueva contraseña",'<form id="newPasswordForm" class="form-grid"><label>Nueva contraseña<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><button class="btn btn-primary">Guardar contraseña</button></form>');$("#newPasswordForm").onsubmit=async e=>{e.preventDefault();const password=new FormData(e.target).get("password");const btn=e.target.querySelector("button");btn.disabled=true;const {error}=await db.auth.updateUser({password});if(error){notify(error.message);btn.disabled=false;return}await stopCourierPresence();await db.auth.signOut();user=null;profile=null;updateNav();history.replaceState(null,"",window.location.pathname+window.location.search);$("#modal").remove();notify("Contraseña actualizada. Ingresa con tu nueva contraseña.")}}
function accountMenu(){showPage("account")}
async function adminSetShop(businessId,decision){
 if(!user||!hasRole("admin")){notify("Acceso exclusivo de administrador.");return}
 if(!["aprobado","requiere_correccion","rechazado"].includes(decision)){notify("Decisión no válida.");return}
 const config={
  aprobado:{title:"Aprobar negocio",description:"El negocio quedará habilitado para operar y publicar su catálogo.",button:"Aprobar y habilitar",tone:"success",reasons:[]},
  requiere_correccion:{title:"Solicitar correcciones",description:"El propietario recibirá estas indicaciones y podrá corregir y reenviar la solicitud sin periodo de espera.",button:"Enviar correcciones",tone:"warning",reasons:["Información de contacto incompleta","Ubicación o dirección insuficiente","Horario de atención por aclarar","Métodos de entrega por aclarar","Categoría del negocio incorrecta","Información del negocio inconsistente","Otro motivo"]},
  rechazado:{title:"Rechazar solicitud",description:"El rechazo es definitivo. Utilízalo únicamente cuando exista un impedimento serio para aceptar el negocio.",button:"Confirmar rechazo definitivo",tone:"danger",reasons:["Actividad no permitida en CercaSv","Información falsa o suplantación comprobada","Solicitud duplicada no subsanable","No fue posible validar la legitimidad del negocio","Otro impedimento serio"]}
 }[decision];
 if(!config)return;
 const reasonField=decision==="aprobado"?"":'<label class="admin-review-field"><span>Motivo <b>Obligatorio</b></span><select name="reason" required><option value="">Selecciona un motivo</option>'+config.reasons.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join("")+'</select></label><label class="admin-review-field" id="adminReviewDetailField" hidden><span>Explica el motivo</span><textarea name="reason_detail" rows="3" maxlength="800" placeholder="Describe el impedimento concreto..." ></textarea></label>';
 const html='<form id="adminBusinessReviewForm" class="admin-review-form" data-decision="'+decision+'"><p class="admin-review-description">'+esc(config.description)+'</p><div class="admin-review-context admin-review-context-'+config.tone+'"><span>'+({aprobado:"✓",requiere_correccion:"!",rechazado:"×"}[decision])+'</span><p>'+({aprobado:"La tienda podrá habilitarse en CercaSv.",requiere_correccion:"El negocio conservará su solicitud y podrá reenviarla después de corregirla.",rechazado:"Esta decisión cerrará la solicitud. Verifica el motivo antes de continuar."}[decision])+'</p></div>'+reasonField+'<label class="admin-review-field"><span>Observaciones para el propietario <small>Opcional</small></span><textarea name="observations" rows="4" maxlength="1200" placeholder="Añade detalles útiles, pasos concretos o contexto adicional..."></textarea><small class="admin-review-hint">Estas observaciones se comunicarán al propietario.</small></label><div class="admin-review-actions"><button type="button" class="btn btn-outline" id="cancelAdminBusinessReview">Cancelar</button><button type="submit" class="btn '+(decision==="aprobado"?"btn-primary":"btn-primary")+'" id="submitAdminBusinessReview">'+config.button+'</button></div></form>';
 modal(config.title,html,{fullScreen:false});
 const form=$("#adminBusinessReviewForm");
 const reasonSelect=form?.querySelector('[name="reason"]');
 const detailField=$("#adminReviewDetailField");
 const detailInput=form?.querySelector('[name="reason_detail"]');
 reasonSelect?.addEventListener("change",()=>{const show=reasonSelect.value.startsWith("Otro");if(detailField)detailField.hidden=!show;if(detailInput){detailInput.required=show;if(!show)detailInput.value=""}});
 $("#cancelAdminBusinessReview")?.addEventListener("click",()=>{$("#modal")?.remove();document.body.classList.remove("modal-open")});
 form?.addEventListener("submit",async event=>{
  event.preventDefault();
  if(form.dataset.submitting==="true")return;
  const values=new FormData(form);
  let reason=decision==="aprobado"?"":String(values.get("reason")||"").trim();
  const detail=String(values.get("reason_detail")||"").trim();
  if(decision!=="aprobado"&&!reason){notify("Selecciona un motivo para continuar.");return}
  if(reason.startsWith("Otro")){if(!detail){notify("Explica el motivo antes de continuar.");detailInput?.focus();return}reason=detail}
  const observations=String(values.get("observations")||"").trim();
  if(!user||!hasRole("admin")){notify("Tu sesión administrativa ya no está activa.");$("#modal")?.remove();document.body.classList.remove("modal-open");return}
  form.dataset.submitting="true";
  const submit=$("#submitAdminBusinessReview"),cancel=$("#cancelAdminBusinessReview");
  if(submit){submit.disabled=true;submit.textContent="Guardando revisión…"}
  if(cancel)cancel.disabled=true;
  try{
   const {data,error}=await db.rpc("cercasv_admin_review_business",{p_business_id:businessId,p_decision:decision,p_reason:reason||null,p_observations:observations||null});
   if(error)throw error;
   if(!data?.success)throw new Error(data?.message||"La solicitud no pudo procesarse. Actualiza la lista.");
   $("#modal")?.remove();document.body.classList.remove("modal-open");
   notify(decision==="aprobado"?"Negocio aprobado y habilitado.":decision==="requiere_correccion"?"Correcciones enviadas al propietario.":"Solicitud rechazada definitivamente.");
   await adminPanel("shops");
  }catch(error){
   console.error("Admin business review:",error);
   notify("No se pudo guardar la revisión: "+(error.message||"Error inesperado"));
   form.dataset.submitting="false";
   if(submit){submit.disabled=false;submit.textContent=config.button}
   if(cancel)cancel.disabled=false;
  }
 });
}

async function adminPanel(initialTab="shops"){
 if(!user||!hasRole("admin")){notify("Acceso exclusivo de administrador.");return}
 const main=$("main.wrap");if(!main){notify("No se pudo abrir administración.");return}let adminScreen=$("#pageScreen");if(!adminScreen){adminScreen=document.createElement("section");adminScreen.id="pageScreen";adminScreen.className="page-screen";main.appendChild(adminScreen)}main.querySelectorAll(":scope > :not(#pageScreen)").forEach(node=>node.hidden=true);adminScreen.hidden=false;document.body.classList.add("admin-workspace-mode");document.body.classList.remove("profile-mode","account-page-mode","orders-page-mode");document.querySelectorAll(".search,.quick-links").forEach(node=>node.hidden=true);adminScreen.innerHTML='<section class="admin-workspace-shell"><div id="adminWorkspaceContent"><div class="admin-loading">Cargando módulo administrativo…</div></div></section>';
 const [usersResult,shopsResult,productsResult,ordersResult,accountsResult,incidentsResult,membershipsResult,auditResult,userDirectoryResult]=await Promise.all([
  db.from("perfiles").select("id,nombre_completo,correo,rol,roles,creado_en").order("creado_en",{ascending:false}),
  db.from("negocios").select("id,nombre,descripcion,municipio,departamento,estado,propietario_id,creado_en,telefono,categoria,modalidad_atencion,logo_url,portada_url,metodos_entrega,direccion_texto,horario_atencion,latitud,longitud,delivery_dispatch_mode,revision_motivo,revision_observaciones,revision_actualizada_en").order("creado_en",{ascending:false}),
  db.from("productos").select("id,nombre,descripcion,precio,stock,stock_minimo,activo,negocio_id,unidad_medida,imagen_url,imagenes,creado_en,categoria_id").order("creado_en",{ascending:false}),
  db.from("pedidos").select("id,estado,total,subtotal,costo_envio,comprador_id,negocio_id,municipio,departamento,nombre_receptor,creado_en").order("creado_en",{ascending:false}).limit(100),
  db.from("cuentas_estado").select("usuario_id,ultima_actividad,estado,suspendida_en,eliminacion_programada_en"),
  db.from("product_incidents").select("id,product_id,business_id,reported_by,reason,details,status,resolution,created_at,resolved_at").order("created_at",{ascending:false}).limit(200),
  db.from("business_memberships").select("id,user_id,business_id,role,active,created_at").order("created_at",{ascending:false}),
  db.from("audit_logs").select("id,actor_id,action,entity_type,entity_id,details,created_at").order("created_at",{ascending:false}).limit(200),
  db.rpc("cercasv_admin_user_directory")
 ]);
 const failure=[usersResult,shopsResult,productsResult,ordersResult,accountsResult,incidentsResult,membershipsResult,auditResult,userDirectoryResult].find(x=>x.error);
 if(failure){
  const message=String(failure.error.message||"Error desconocido");
  const content=adminScreen.querySelector("#adminWorkspaceContent");
  if(content)content.innerHTML='<div class="empty-products"><h3>No se pudo cargar la administración</h3><p>Ocurrió un problema al consultar los datos. No se modificó ninguna cuenta ni negocio.</p><small>Detalle: '+esc(message)+'</small><button type="button" class="btn btn-outline" id="retryAdminPanel">Reintentar</button></div>';
  $("#retryAdminPanel")?.addEventListener("click",()=>adminPanel(initialTab));
  notify("No se pudo cargar el panel de administración.");return
 }
 const {data:recoveryData,error:recoveryLoadError}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"list_requests"}});
 if(recoveryLoadError)console.error("Password recovery requests:",recoveryLoadError);
 const recoveryRequests=recoveryData?.requests||[];
 const recoveryLoadMessage=recoveryLoadError?(recoveryLoadError.message||"No se pudieron consultar las solicitudes."):"";const {data:riderApps,error:riderAppsError}=await db.from("rider_applications").select("*").order("created_at",{ascending:false}).limit(100);if(riderAppsError)console.warn("Rider applications:",riderAppsError);
 const users=usersResult.data||[],shops=shopsResult.data||[],items=productsResult.data||[],orders=ordersResult.data||[],accounts=accountsResult.data||[],incidents=incidentsResult.data||[],memberships=membershipsResult.data||[],auditLogs=auditResult.data||[],userDirectory=userDirectoryResult.data||[],userDirectoryById=new Map(userDirectory.map(x=>[String(x.user_id),x]));
 const byId=new Map(users.map(x=>[String(x.id),x])),shopById=new Map(shops.map(x=>[String(x.id),x])),accountById=new Map(accounts.map(x=>[String(x.usuario_id),x]));
 const roleLabel=p=>(Array.isArray(p.roles)&&p.roles.length?p.roles:[p.rol||"comprador"]).map(x=>({admin:"Administrador",vendedor:"Vendedor",comprador:"Comprador",repartidor:"Repartidor"}[x]||x)).join(" · ");
 const statusLabel=x=>({pendiente:"Pendiente",requiere_correccion:"Requiere correcciones",aprobado:"Aprobado",rechazado:"Rechazo definitivo",recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",cancelado:"Cancelado"}[x]||x||"—");
 const fmtDate=x=>x?new Date(x).toLocaleDateString("es-SV",{day:"2-digit",month:"short",year:"numeric"}):"—";
 const daysSince=x=>x?Math.max(0,Math.floor((Date.now()-new Date(x).getTime())/86400000)):0;
 const shopHtml=shops.map(s=>{const owner=byId.get(String(s.propietario_id)),ownerName=owner?.nombre_completo||"Propietario sin perfil";return '<article class="seller-product admin-row admin-shop-row" data-admin-shop-search="'+esc([s.nombre,ownerName,owner?.correo,s.categoria,s.municipio,s.departamento,s.telefono].join(" ").toLowerCase())+'" data-admin-shop-state="'+esc(String(s.estado||"sin_estado").toLowerCase())+'"><div class="admin-shop-main"><b>'+esc(s.nombre)+'</b><p>'+esc([s.categoria,s.municipio,s.departamento].filter(Boolean).join(" · "))+'</p><small>'+esc(ownerName)+' · '+esc(owner?.correo||"Sin correo")+' · '+fmtDate(s.creado_en)+'</small><span class="admin-shop-status admin-shop-status-'+esc(String(s.estado||"").toLowerCase())+'">'+esc(statusLabel(s.estado))+'</span></div><div class="admin-row-actions"><button type="button" class="btn btn-outline" data-admin-shop-details="'+esc(s.id)+'">Ver ficha</button>'+(["pendiente","requiere_correccion"].includes(s.estado)?'<button type="button" class="btn btn-primary" data-approve="'+esc(s.id)+'">Aprobar</button><button type="button" class="btn btn-outline" data-correction="'+esc(s.id)+'">Solicitar corrección</button><button type="button" class="btn btn-outline" data-reject="'+esc(s.id)+'">Rechazo definitivo</button>':'')+'</div></article>'}).join("");
 const userHtml=users.map(p=>{const owned=shops.filter(s=>String(s.propietario_id)===String(p.id));const bought=orders.filter(o=>String(o.comprador_id)===String(p.id)).length;const roles=Array.isArray(p.roles)&&p.roles.length?p.roles:[p.rol||"comprador"];const membershipNames=memberships.filter(m=>String(m.user_id)===String(p.id)).map(m=>shopById.get(String(m.business_id))?.nombre||"Negocio");const accountState=accountById.get(String(p.id))?.estado||"sin_registro";const authInfo=userDirectoryById.get(String(p.id))||{};const photo=authInfo.avatar_url;const initials=(p.nombre_completo||p.correo||"U").trim().split(/\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase();const emailStatus=authInfo.email_confirmed_at?"Correo confirmado":"Correo sin confirmar";return '<article class="admin-user-table-row" data-user-id="'+esc(p.id)+'" data-user-search="'+esc([p.nombre_completo,p.correo,authInfo.phone,roleLabel(p),...membershipNames].join(" ").toLowerCase())+'" data-user-roles="'+esc(roles.join(",").toLowerCase())+'" data-user-state="'+esc(accountState)+'"><div class="admin-user-person"><div class="admin-user-photo">'+(photo?'<img src="'+esc(photo)+'" alt="Foto de '+esc(p.nombre_completo||"usuario")+'" loading="lazy" referrerpolicy="no-referrer">':'<span>'+esc(initials||"U")+'</span>')+'</div><div class="admin-user-identity"><b>'+esc(p.nombre_completo||"Usuario sin nombre")+'</b><span>'+esc(p.correo||"Sin correo disponible")+'</span><small class="'+(authInfo.email_confirmed_at?"admin-user-email-confirmed":"admin-user-email-pending")+'">'+(authInfo.email_confirmed_at?"✓ ":"○ ")+emailStatus+'</small>'+(authInfo.phone?'<small>☎ '+esc(authInfo.phone)+'</small>':'')+'<small>'+esc(p.id)+'</small></div></div><div class="admin-user-data"><span class="admin-user-column-label">Roles</span><b>'+esc(roleLabel(p))+'</b><small>'+roles.length+' rol(es) de plataforma</small></div><div class="admin-user-data"><span class="admin-user-column-label">Actividad</span><b>'+fmtDate(authInfo.last_sign_in_at||accountById.get(String(p.id))?.ultima_actividad)+'</b><small>'+bought+' pedido(s) recientes</small></div><div class="admin-user-data"><span class="admin-user-column-label">Relaciones</span><b>'+owned.length+' negocio(s) propios</b><small>'+memberships.filter(m=>String(m.user_id)===String(p.id)&&m.active).length+' membresía(s) activas</small></div><div class="admin-user-actions"><span class="admin-user-state '+esc(accountState)+'">'+esc(({activa:"Activa",suspendida:"Suspendida",pendiente_eliminacion:"Pendiente de revisión",sin_registro:"Sin registro"}[accountState]||accountState))+'</span><button type="button" class="btn btn-outline" data-user-details="'+esc(p.id)+'">Ver ficha</button>'+(p.correo?'<button type="button" class="btn btn-outline" data-reset-user="'+esc(p.id)+'">Recuperar acceso</button>':'')+'</div></article>'}).join("");
 const managedAccounts=users.filter(p=>!hasRoleForProfile(p,"admin"));
 const accountCounts={active:managedAccounts.filter(p=>accountById.get(String(p.id))?.estado==="activa").length,suspended:managedAccounts.filter(p=>accountById.get(String(p.id))?.estado==="suspendida").length,pending:managedAccounts.filter(p=>accountById.get(String(p.id))?.estado==="pendiente_eliminacion").length,untracked:managedAccounts.filter(p=>!accountById.has(String(p.id))||!accountById.get(String(p.id))?.estado).length,total:managedAccounts.length};
 const accountHtml=managedAccounts.map(p=>{const a=accountById.get(String(p.id));const days=daysSince(a?.ultima_actividad);const state=a?.estado||"sin_registro";const label=state==="activa"?"Activa":state==="suspendida"?"Suspendida":state==="pendiente_eliminacion"?"Pendiente de revisión":"Sin registro";const activity=a?.ultima_actividad?fmtDate(a.ultima_actividad):"Sin actividad registrada";const inactivityLabel=a?.ultima_actividad?days+" día(s) sin actividad":"Antigüedad no disponible";const statusHint=state==="activa"?"La cuenta puede iniciar sesión.":state==="suspendida"?"El acceso está suspendido.":state==="pendiente_eliminacion"?"Pendiente de revisión administrativa. No se elimina automáticamente.":"El seguimiento comienza con su próxima actividad.";return '<article class="seller-product admin-row admin-account-row" data-account-id="'+esc(p.id)+'" data-account-state="'+esc(state)+'" data-account-search="'+esc([p.nombre_completo,p.correo,p.id].join(" ").toLowerCase())+'"><div class="admin-account-main"><b>'+esc(p.nombre_completo||"Usuario sin nombre")+'</b><p>'+esc(p.correo||"Sin correo disponible")+'</p><small>'+label+' · Última actividad: '+activity+' · '+inactivityLabel+'</small><small>'+statusHint+(a?.eliminacion_programada_en?' · Marcada para revisión: '+fmtDate(a.eliminacion_programada_en):"")+'</small></div><div class="admin-row-actions">'+(state==="activa"||state==="sin_registro"?'<button type="button" class="btn btn-outline" data-account-action="suspend" data-account-user="'+esc(p.id)+'">Suspender</button>':state==="suspendida"?'<button type="button" class="btn btn-primary" data-account-action="reactivate" data-account-user="'+esc(p.id)+'">Reactivar</button>':state==="pendiente_eliminacion"?'<button type="button" class="btn btn-primary" data-account-action="reactivate" data-account-user="'+esc(p.id)+'">Cancelar revisión y reactivar</button>':'<span class="admin-account-state-note">Estado no reconocido: requiere revisión técnica</span>')+'<button type="button" class="btn btn-outline" data-account-history="'+esc(p.id)+'">Historial</button></div></article>'}).join("");
 const recoveryStatusLabel={pending:"Pendiente",rejected:"Rechazada",reset_issued:"Contraseña temporal emitida",completed:"Completada"};
 const recoveryHtml=recoveryRequests.map(r=>'<article class="seller-product admin-row recovery-request-row" data-recovery-state="'+esc(r.status)+'" data-recovery-search="'+esc([r.nombre,r.email,r.phone,r.id].join(" ").toLowerCase())+'"><div><b>'+esc(r.nombre||"Cuenta sin perfil")+'</b><p>'+esc(r.email)+' · '+esc(r.phone||"Sin teléfono registrado")+'</p><small>Solicitud: '+fmtDate(r.created_at)+' · Estado: '+esc(r.status==="pending"&&r.reviewed_by?"En revisión / conciliación":(recoveryStatusLabel[r.status]||r.status))+'</small>'+(r.reviewed_at?'<small>Revisada: '+fmtDate(r.reviewed_at)+(r.verification_method?' · Verificación: '+esc(r.verification_method==="phone_call"?"Llamada al teléfono registrado":"Presencial"):"")+'</small>':"")+(r.completed_at?'<small>Completada: '+fmtDate(r.completed_at)+'</small>':"")+(r.status==="pending"&&!r.user_id?'<small>No existe un perfil asociado a este correo.</small>':"")+'</div>'+(r.status==="pending"&&!r.reviewed_by&&r.user_id?'<div class="admin-row-actions"><button type="button" class="btn btn-primary" data-recovery-reset="'+esc(r.id)+'">Verificar y restablecer</button><button type="button" class="btn btn-outline" data-recovery-reject="'+esc(r.id)+'">Rechazar</button><button type="button" class="btn btn-outline" data-recovery-history="'+esc(r.id)+'">Historial</button></div>':'<div class="admin-row-actions"><button type="button" class="btn btn-outline" data-recovery-history="'+esc(r.id)+'">Historial</button></div>')+'</article>').join("");
 const incidentCountByProduct=new Map();incidents.filter(x=>x.status==="open").forEach(x=>incidentCountByProduct.set(String(x.product_id),(incidentCountByProduct.get(String(x.product_id))||0)+1));
 const productCard=(p)=>{const shop=shopById.get(String(p.negocio_id)),shopName=shop?.nombre||"Negocio no disponible",openIncidents=incidentCountByProduct.get(String(p.id))||0;return '<article class="admin-catalog-card" data-admin-product-search="'+esc([p.nombre,p.descripcion,shopName].join(" ").toLowerCase())+'" data-admin-product-state="'+(p.activo?"publicado":"pausado")+'" data-admin-product-business="'+esc(p.negocio_id)+'"><div class="admin-catalog-thumb">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="">':'<span>▧</span>')+'</div><div class="admin-catalog-info"><div class="admin-catalog-title"><b>'+esc(p.nombre)+'</b><span class="admin-catalog-status '+(p.activo?"is-live":"is-paused")+'">'+(p.activo?"Publicado":"Pausado")+'</span></div><p>'+money(p.precio)+' / '+esc(unitLabel(p.unidad_medida||"unidad"))+' · Existencias: '+esc(formatQuantity(p.stock,p.unidad_medida||"unidad"))+'</p><small>'+esc(shopName)+' · '+esc([shop?.municipio,shop?.departamento].filter(Boolean).join(", "))+'</small>'+(openIncidents?'<span class="admin-catalog-alert">⚑ '+openIncidents+' incidencia(s) abierta(s)</span>':'')+'</div><div class="admin-catalog-actions"><button type="button" class="btn btn-outline" data-product-incident="'+esc(p.id)+'">Registrar incidencia</button><button type="button" class="btn '+(p.activo?"btn-outline":"btn-primary")+'" data-product-moderate="'+esc(p.id)+'" data-action="'+(p.activo?"hide":"restore")+'">'+(p.activo?"Ocultar publicación":"Restaurar publicación")+'</button></div></article>'};
 const productHtml=items.map(productCard).join("");
 const incidentHtml=incidents.map(x=>{const p=items.find(y=>String(y.id)===String(x.product_id)),shop=shopById.get(String(x.business_id));return '<article class="admin-incident-row"><div><div class="admin-catalog-title"><b>'+esc(p?.nombre||"Producto eliminado")+'</b><span class="admin-incident-status '+esc(x.status)+'">'+({open:"Abierta",resolved:"Resuelta",dismissed:"Descartada"}[x.status]||x.status)+'</span></div><p>'+esc(x.reason)+'</p><small>'+esc(shop?.nombre||"Negocio no disponible")+' · '+fmtDate(x.created_at)+'</small>'+(x.details?'<small>'+esc(x.details)+'</small>':'')+(x.resolution?'<small>Resolución: '+esc(x.resolution)+'</small>':'')+'</div>'+(x.status==="open"&&p?'<div class="admin-row-actions"><button type="button" class="btn btn-primary" data-incident-action="resolve" data-incident-id="'+esc(x.id)+'" data-product-id="'+esc(p.id)+'">Resolver</button><button type="button" class="btn btn-outline" data-incident-action="dismiss" data-incident-id="'+esc(x.id)+'" data-product-id="'+esc(p.id)+'">Descartar</button></div>':'')+'</article>'}).join("");
 const orderHtml=orders.map(o=>{const buyer=byId.get(String(o.comprador_id)),shop=shopById.get(String(o.negocio_id));return '<article class="seller-product admin-row"><div><b>Pedido #'+esc(String(o.id).slice(0,8).toUpperCase())+' · '+money(o.total)+'</b><p>'+esc(buyer?.nombre_completo||o.nombre_receptor||"Comprador")+' → '+esc(shop?.nombre||"Negocio")+'</p><small>'+esc(statusLabel(o.estado))+' · '+esc([o.municipio,o.departamento].filter(Boolean).join(", "))+' · '+fmtDate(o.creado_en)+'</small></div></article>'}).join("");
 const content='<div class="admin-dashboard"><div id="adminTabContent"><section data-admin-panel="shops"><h3>Solicitudes y negocios</h3><div class="admin-entity-tools"><input id="adminShopSearch" type="search" placeholder="Buscar negocio, propietario o ubicación…"><select id="adminShopState" aria-label="Filtrar negocios"><option value="todos">Todos los estados</option><option value="pendiente">Pendientes</option><option value="requiere_correccion">Requieren corrección</option><option value="aprobado">Aprobados</option><option value="rechazado">Rechazo definitivo</option></select></div><p class="admin-entity-count" id="adminShopCount">'+shops.length+' negocios</p><div id="adminShopsList">'+(shopHtml||'<p>No hay negocios registrados.</p>')+'</div></section><section data-admin-panel="users" hidden><div class="admin-users-heading"><div><span class="admin-section-kicker">GESTIÓN DE PERSONAS</span><h3>Usuarios de CercaSv</h3><p>Consulta perfiles, roles globales, relaciones con negocios y actividad registrada.</p></div><div class="admin-users-total"><b>'+users.length+'</b><small>Usuarios registrados</small></div></div><div class="admin-users-filters"><input id="adminUserSearch" type="search" placeholder="Buscar nombre, correo o negocio…"><select id="adminUserRole" aria-label="Filtrar usuarios por rol"><option value="todos">Todos los roles</option><option value="admin">Administradores</option><option value="vendedor">Vendedores</option><option value="comprador">Compradores</option><option value="repartidor">Repartidores</option></select><select id="adminUserState" aria-label="Filtrar estado de cuenta"><option value="todos">Todos los estados</option><option value="activa">Activas</option><option value="suspendida">Suspendidas</option><option value="pendiente_eliminacion">Pendiente de revisión</option><option value="sin_registro">Sin registro</option></select></div><p class="admin-entity-count" id="adminUserCount">'+users.length+' usuarios</p><div id="adminUsersList" class="admin-users-list">'+(userHtml||'<p>No hay usuarios.</p>')+'</div></section><section data-admin-panel="products" hidden><div class="admin-catalog-heading"><div><span class="admin-section-kicker">SUPERVISIÓN DEL MARKETPLACE</span><h3>Catálogo global</h3><p>Consulta productos de todos los negocios y gestiona incidencias sin alterar precios ni inventario.</p></div><div class="admin-catalog-summary"><b>'+items.length+'</b><small>Productos</small><b>'+incidents.filter(x=>x.status==="open").length+'</b><small>Incidencias abiertas</small></div></div><div class="admin-catalog-tabs"><button type="button" class="active" data-catalog-view="all">Todos los productos</button><button type="button" data-catalog-view="business">Por negocio</button><button type="button" data-catalog-view="incidents">Incidencias ('+incidents.filter(x=>x.status==="open").length+')</button></div><div data-catalog-panel="all"><div class="admin-entity-tools"><input id="adminProductSearch" type="search" placeholder="Buscar producto o negocio…"><select id="adminProductState" aria-label="Filtrar estado"><option value="todos">Todos los estados</option><option value="publicado">Publicados</option><option value="pausado">Pausados</option></select></div><p class="admin-product-count" id="adminProductCount">'+items.length+' productos</p><div id="adminProductsList" class="admin-catalog-list">'+(productHtml||'<p>No hay productos registrados.</p>')+'</div></div><div data-catalog-panel="business" hidden><div class="admin-entity-tools"><input id="adminBusinessCatalogSearch" type="search" placeholder="Buscar negocio…"><select id="adminBusinessCatalogSelect" aria-label="Seleccionar negocio"><option value="todos">Todos los negocios</option>'+shops.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.nombre)+'</option>').join("")+'</select></div><div id="adminBusinessCatalogList" class="admin-business-catalog-list"></div></div><div data-catalog-panel="incidents" hidden><div class="admin-entity-tools"><input id="adminIncidentSearch" type="search" placeholder="Buscar producto, negocio o motivo…"><select id="adminIncidentState"><option value="open">Abiertas</option><option value="resolved">Resueltas</option><option value="dismissed">Descartadas</option><option value="todos">Todas</option></select></div><p class="admin-product-count" id="adminIncidentCount">'+incidents.length+' incidencias</p><div id="adminIncidentsList" class="admin-incidents-list">'+(incidentHtml||'<p>No hay incidencias registradas.</p>')+'</div></div></section><section data-admin-panel="orders" hidden><h3>Pedidos recientes</h3><p>Se muestran los últimos '+orders.length+' pedidos.</p>'+(orderHtml||'<p>Aún no hay pedidos.</p>')+'</section><section data-admin-panel="accounts" hidden><div class="admin-accounts-heading"><div><span class="admin-section-kicker">SEGURIDAD Y CICLO DE VIDA</span><h3>Control de cuentas</h3><p>Supervisa inactividad, suspensiones y cuentas que requieren revisión.</p></div><div class="admin-accounts-summary"><span><b>'+accountCounts.total+'</b>Total</span><span><b>'+accountCounts.active+'</b>Activas</span><span><b>'+accountCounts.suspended+'</b>Suspendidas</span><span><b>'+accountCounts.pending+'</b>Por revisar</span><span><b>'+accountCounts.untracked+'</b>Sin seguimiento</span></div></div><div class="admin-account-policy"><b>Política automática</b><span>Suspensión a los 30 días sin actividad · Pasa a revisión administrativa a los 45 días. No se elimina automáticamente.</span><small>Las cuentas administradoras quedan excluidas. El sistema no elimina usuarios automáticamente. Las sesiones ya abiertas se validan al volver a cargar o renovar el acceso.</small></div><div class="admin-entity-tools"><input id="adminAccountSearch" type="search" placeholder="Buscar por nombre, correo o ID…"><select id="adminAccountState" aria-label="Filtrar cuentas"><option value="todos">Todos los estados</option><option value="activa">Activas</option><option value="suspendida">Suspendidas</option><option value="pendiente_eliminacion">Por revisar</option><option value="sin_registro">Sin registro</option></select></div><p class="admin-entity-count" id="adminAccountCount">'+managedAccounts.length+' cuentas</p><div id="adminAccountsList">'+(accountHtml||'<p>No hay cuentas registradas para seguimiento.</p>')+'</div></section><section data-admin-panel="riders" hidden><div class="admin-users-heading"><div><span class="admin-section-kicker">GESTIÓN DE REPARTIDORES</span><h3>Solicitudes y accesos</h3><p>Revisa identidad, vehículo y documentación. Las suspensiones y reactivaciones quedan registradas.</p></div><div class="admin-users-total"><b>'+((riderApps||[]).length)+'</b><small>Solicitudes cargadas</small></div></div><div class="admin-entity-tools"><input id="adminRiderSearch" type="search" placeholder="Buscar nombre, DUI, teléfono o placa…"><select id="adminRiderState" aria-label="Filtrar solicitudes"><option value="todos">Todos los estados</option><option value="pending">Pendientes</option><option value="in_review">En revisión</option><option value="approved">Aprobados</option><option value="rejected">Rechazados</option><option value="suspended">Suspendidos</option></select></div><p class="admin-entity-count" id="adminRiderCount">Solicitudes cargadas</p><div id="adminRiderApplications"></div></section><section data-admin-panel="recovery" hidden><h3>Solicitudes de recuperación</h3><p>Verifica la identidad con el teléfono que ya consta en la cuenta o mediante verificación presencial. No uses un número proporcionado en la propia solicitud.</p>'+(recoveryLoadError?'<p class="admin-recovery-error" role="alert">No se pudo cargar la lista: '+esc(recoveryLoadMessage)+'</p>':'<div class="admin-entity-tools"><input id="adminRecoverySearch" type="search" placeholder="Buscar correo, nombre o teléfono…"><select id="adminRecoveryState" aria-label="Filtrar solicitudes de recuperación"><option value="todos">Todos los estados</option><option value="pending">Pendientes</option><option value="reset_issued">Contraseña temporal emitida</option><option value="completed">Completadas</option><option value="rejected">Rechazadas</option></select></div><p class="admin-entity-count" id="adminRecoveryCount">'+recoveryRequests.length+' solicitudes</p><div id="adminRecoveryList">'+(recoveryHtml||'<p>No hay solicitudes registradas.</p>')+'</div>')+'</section><section data-admin-panel="account" hidden><h3>Cuenta de administrador</h3><p>Gestiona tu identidad y el acceso a los espacios autorizados de CercaSV.</p><div class="admin-account-actions"><button type="button" class="btn btn-outline" id="adminEditProfile">Editar datos personales</button><button type="button" class="btn btn-outline" id="adminSwitchWorkspace">Cambiar espacio</button><button type="button" class="btn btn-outline" id="adminSignOut">Cerrar sesión</button></div></section></div></div>';
 const root=adminScreen.querySelector("#adminWorkspaceContent");if(!root)return;root.innerHTML=content;
 const coverageSection=document.createElement("section");coverageSection.dataset.adminPanel="coverage";coverageSection.hidden=true;coverageSection.id="adminCoveragePanel";root.appendChild(coverageSection);window.CercaSvAdminCoverage.create({db,esc,notify,adminPanel}).render(coverageSection);
 const riderHost=adminScreen.querySelector("#adminRiderApplications");if(riderHost){riderHost.innerHTML=(riderApps||[]).length?(riderApps||[]).map(r=>'<article class="seller-product admin-row rider-admin-row" data-rider-state="'+esc(r.status)+'" data-rider-search="'+esc([r.full_name,r.dui,r.phone,r.vehicle_brand,r.vehicle_model,r.vehicle_plate,r.residence_zone].join(" ").toLowerCase())+'"><div><b>'+esc(r.full_name||"Solicitante sin nombre")+'</b><p>'+esc(r.dui)+' · '+esc(r.phone)+' · '+esc([r.vehicle_brand,r.vehicle_model].filter(Boolean).join(" "))+' · '+esc(r.vehicle_plate)+'</p><small>'+esc(r.residence_zone)+' · '+esc(({pending:"Pendiente",in_review:"En revisión",approved:"Aprobado",rejected:"Rechazado",suspended:"Suspendido"}[r.status]||r.status))+' · Recibida: '+fmtDate(r.created_at)+'</small>'+(r.admin_notes?'<small>Observaciones: '+esc(r.admin_notes)+'</small>':'')+'</div><div class="admin-row-actions"><button type="button" class="btn btn-outline" data-rider-docs="'+esc(r.id)+'">Ver documentos</button><button type="button" class="btn btn-outline" data-rider-history="'+esc(r.id)+'">Historial</button>'+(['pending','in_review'].includes(r.status)?'<button type="button" class="btn btn-outline" data-rider-action="in_review" data-rider-id="'+esc(r.id)+'">En revisión</button><button type="button" class="btn btn-primary" data-rider-action="approved" data-rider-id="'+esc(r.id)+'">Aprobar</button><button type="button" class="btn btn-outline" data-rider-action="rejected" data-rider-id="'+esc(r.id)+'">Rechazar</button>':'')+(r.status==="approved"?'<button type="button" class="btn btn-outline" data-rider-action="suspended" data-rider-id="'+esc(r.id)+'">Suspender</button>':r.status==="suspended"?'<button type="button" class="btn btn-primary" data-rider-action="approved" data-rider-id="'+esc(r.id)+'">Reactivar</button>':'')+'</div></article>').join(""):'<p>No hay solicitudes registradas.</p>';const riderSearch=adminScreen.querySelector("#adminRiderSearch"),riderState=adminScreen.querySelector("#adminRiderState"),riderCount=adminScreen.querySelector("#adminRiderCount");const filterRiders=()=>{const query=(riderSearch?.value||"").trim().toLowerCase(),state=riderState?.value||"todos";let visible=0;root.querySelectorAll("[data-rider-search]").forEach(row=>{const show=row.dataset.riderSearch.includes(query)&&(state==="todos"||row.dataset.riderState===state);row.hidden=!show;if(show)visible++});if(riderCount)riderCount.textContent=visible+" de "+(riderApps||[]).length+" solicitudes"};riderSearch?.addEventListener("input",filterRiders);riderState?.addEventListener("change",filterRiders);filterRiders();}root.querySelectorAll("[data-rider-docs]").forEach(b=>b.onclick=async()=>{const r=(riderApps||[]).find(x=>x.id===b.dataset.riderDocs);if(!r)return;b.disabled=true;const links=[],invalid=[];for(const [key,path] of Object.entries(r.document_paths||{})){const safePath=typeof path==="string"&&path.startsWith(String(r.user_id)+"/"+String(r.id)+"/")&&!path.includes("..")&&!path.startsWith("/");if(!safePath){invalid.push(key);continue}const {data,error}=await db.storage.from("rider-documents").createSignedUrl(path,300);if(!error&&data?.signedUrl)links.push('<a class="btn btn-outline" target="_blank" rel="noopener" href="'+esc(data.signedUrl)+'">'+esc(({dui_front:"DUI frente",dui_back:"DUI reverso",license_file:"Licencia",vehicle_card:"Tarjeta de circulación"}[key]||key))+'</a>');else invalid.push(key)}b.disabled=false;const html=links.length?'<div class="rider-document-links">'+links.join("")+'</div>':'<p>No hay documentos válidos disponibles para esta solicitud.</p>';modal("Documentos · "+r.full_name,html+(invalid.length?'<p class="rider-document-warning">No se pudieron validar o abrir '+invalid.length+' documento(s). Revisa los archivos antes de tomar una decisión.</p>':""))});root.querySelectorAll("[data-rider-history]").forEach(b=>b.onclick=async()=>{const {data,error}=await db.from("audit_logs").select("action,actor_id,details,created_at").eq("entity_type","rider_application").eq("entity_id",b.dataset.riderHistory).order("created_at",{ascending:false}).limit(50);if(error){notify("No se pudo cargar el historial: "+error.message);return}const rows=data||[],actorIds=[...new Set(rows.map(x=>x.actor_id).filter(Boolean))];let actorNames=new Map();if(actorIds.length){const {data:actorRows}=await db.from("perfiles").select("id,nombre_completo").in("id",actorIds);actorNames=new Map((actorRows||[]).map(x=>[String(x.id),x.nombre_completo]))}modal("Historial de solicitud",rows.length?'<div class="rider-history-list">'+rows.map(x=>{const actionLabel=x.action==="rider_application_approved"?(x.details?.previous_status==="suspended"?"Reactivación":"Aprobación"):( {rider_application_in_review:"En revisión",rider_application_rejected:"Rechazo",rider_application_suspended:"Suspensión"}[x.action]||x.action);const transition=x.details?.previous_status&&x.details?.new_status?'<p>Estado: '+esc(x.details.previous_status)+' → '+esc(x.details.new_status)+'</p>':'';return '<article><b>'+esc(actionLabel)+'</b><small>'+fmtDate(x.created_at)+'</small><small>Administrador: '+esc(actorNames.get(String(x.actor_id))||"Administrador no identificado")+'</small>'+transition+(x.details?.admin_notes?'<p>'+esc(x.details.admin_notes)+'</p>':'<p>Sin observaciones.</p>')+'</article>'}).join("")+'</div>':'<p>Aún no hay movimientos registrados para esta solicitud.</p>')});root.querySelectorAll("[data-rider-action]").forEach(b=>b.onclick=async()=>{const decision=b.dataset.riderAction,note=(decision==="rejected"||decision==="suspended")?prompt("Observaciones para el solicitante:"):"";if((decision==="rejected"||decision==="suspended")&&note===null)return;b.disabled=true;const {error}=await db.rpc("cercasv_review_rider_application",{p_application_id:b.dataset.riderId,p_decision:decision,p_admin_notes:note||null});if(error){notify("No se pudo actualizar: "+error.message);b.disabled=false;return}notify(({in_review:"Solicitud en revisión",approved:"Repartidor aprobado",rejected:"Solicitud rechazada",suspended:"Acceso suspendido"})[decision]);adminPanel("riders")});const recoveryHost=adminScreen.querySelector("#adminRecoveryList");if(recoveryHost&&!recoveryLoadError){const search=adminScreen.querySelector("#adminRecoverySearch"),state=adminScreen.querySelector("#adminRecoveryState"),count=adminScreen.querySelector("#adminRecoveryCount");const filterRecovery=()=>{const q=(search?.value||"").trim().toLowerCase(),selected=state?.value||"todos";let visible=0;recoveryHost.querySelectorAll("[data-recovery-search]").forEach(row=>{const show=row.dataset.recoverySearch.includes(q)&&(selected==="todos"||row.dataset.recoveryState===selected);row.hidden=!show;if(show)visible++});if(count)count.textContent=visible+" de "+recoveryRequests.length+" solicitudes"};search?.addEventListener("input",filterRecovery);state?.addEventListener("change",filterRecovery);filterRecovery()}
 root.querySelectorAll("[data-admin-panel]").forEach(panel=>panel.hidden=panel.dataset.adminPanel!==initialTab);
 root.querySelectorAll("[data-admin-panel]").forEach(panel=>panel.hidden=panel.dataset.adminPanel!==initialTab);adminScreen.querySelector("#adminEditProfile")?.addEventListener("click",()=>profilePanel());adminScreen.querySelector("#adminSwitchWorkspace")?.addEventListener("click",workspaceSelector);adminScreen.querySelector("#adminSignOut")?.addEventListener("click",async()=>{if(!confirm("¿Cerrar sesión de CercaSV?"))return;const {error}=await db.auth.signOut();if(error)notify("No se pudo cerrar sesión: "+error.message)});
 const filterAdminUsers=()=>{const q=(adminScreen.querySelector("#adminUserSearch")?.value||"").trim().toLowerCase(),role=adminScreen.querySelector("#adminUserRole")?.value||"todos",state=adminScreen.querySelector("#adminUserState")?.value||"todos";let visible=0;root.querySelectorAll("[data-user-search]").forEach(row=>{const show=row.dataset.userSearch.includes(q)&&(role==="todos"||row.dataset.userRoles.split(",").includes(role))&&(state==="todos"||row.dataset.userState===state);row.hidden=!show;if(show)visible++});const count=adminScreen.querySelector("#adminUserCount");if(count)count.textContent=visible+" de "+users.length+" usuarios"};
 $("#adminUserSearch")?.addEventListener("input",filterAdminUsers);$("#adminUserRole")?.addEventListener("change",filterAdminUsers);$("#adminUserState")?.addEventListener("change",filterAdminUsers);
 const filterAdminShops=()=>{const q=(adminScreen.querySelector("#adminShopSearch")?.value||"").trim().toLowerCase(),state=adminScreen.querySelector("#adminShopState")?.value||"todos";let visible=0;root.querySelectorAll("[data-admin-shop-search]").forEach(row=>{const show=row.dataset.adminShopSearch.includes(q)&&(state==="todos"||row.dataset.adminShopState===state);row.hidden=!show;if(show)visible++});const count=adminScreen.querySelector("#adminShopCount");if(count)count.textContent=visible+" de "+shops.length+" negocios"};
 $("#adminShopSearch")?.addEventListener("input",filterAdminShops);$("#adminShopState")?.addEventListener("change",filterAdminShops);
 const filterAdminProducts=()=>{const q=(adminScreen.querySelector("#adminProductSearch")?.value||"").trim().toLowerCase(),state=adminScreen.querySelector("#adminProductState")?.value||"todos";let visible=0;root.querySelectorAll("[data-admin-product-search]").forEach(row=>{const show=row.dataset.adminProductSearch.includes(q)&&(state==="todos"||row.dataset.adminProductState===state);row.hidden=!show;if(show)visible++});const count=adminScreen.querySelector("#adminProductCount");if(count)count.textContent=visible+" de "+items.length+" productos"};
 $("#adminProductSearch")?.addEventListener("input",filterAdminProducts);$("#adminProductState")?.addEventListener("change",filterAdminProducts);
 const businessCatalogHost=$("#adminBusinessCatalogList");
 const renderBusinessCatalog=()=>{if(!businessCatalogHost)return;const q=($("#adminBusinessCatalogSearch")?.value||"").trim().toLowerCase(),selected=$("#adminBusinessCatalogSelect")?.value||"todos";const visibleShops=shops.filter(shop=>(selected==="todos"||String(shop.id)===selected)&&[shop.nombre,shop.municipio,shop.departamento].join(" ").toLowerCase().includes(q));businessCatalogHost.innerHTML=visibleShops.map(shop=>{const own=items.filter(p=>String(p.negocio_id)===String(shop.id)),open=incidents.filter(x=>String(x.business_id)===String(shop.id)&&x.status==="open").length;return '<article class="admin-business-catalog-card"><div class="admin-business-catalog-head"><div><b>'+esc(shop.nombre)+'</b><small>'+esc([shop.municipio,shop.departamento].filter(Boolean).join(" · "))+' · '+esc(statusLabel(shop.estado))+'</small></div><span>'+own.length+' productos</span></div><div class="admin-business-catalog-stats"><span>'+own.filter(p=>p.activo).length+' publicados</span><span>'+own.filter(p=>!p.activo).length+' pausados</span><span class="'+(open?"has-alert":"")+'">'+open+' incidencias abiertas</span></div><div class="admin-catalog-list">'+(own.map(productCard).join("")||'<p>Este negocio todavía no tiene productos.</p>')+'</div></article>'}).join("")||'<p>No se encontraron negocios.</p>';bindProductActions(businessCatalogHost)};
 $("#adminBusinessCatalogSearch")?.addEventListener("input",renderBusinessCatalog);$("#adminBusinessCatalogSelect")?.addEventListener("change",renderBusinessCatalog);
 const incidentHost=$("#adminIncidentsList");
 const renderIncidents=()=>{if(!incidentHost)return;const q=($("#adminIncidentSearch")?.value||"").trim().toLowerCase(),state=$("#adminIncidentState")?.value||"open";const filtered=incidents.filter(x=>{const p=items.find(y=>String(y.id)===String(x.product_id)),shop=shopById.get(String(x.business_id));return(state==="todos"||x.status===state)&&[p?.nombre,shop?.nombre,x.reason,x.details].join(" ").toLowerCase().includes(q)});incidentHost.innerHTML=filtered.map(x=>{const p=items.find(y=>String(y.id)===String(x.product_id)),shop=shopById.get(String(x.business_id));return '<article class="admin-incident-row"><div><div class="admin-catalog-title"><b>'+esc(p?.nombre||"Producto eliminado")+'</b><span class="admin-incident-status '+esc(x.status)+'">'+({open:"Abierta",resolved:"Resuelta",dismissed:"Descartada"}[x.status]||x.status)+'</span></div><p>'+esc(x.reason)+'</p><small>'+esc(shop?.nombre||"Negocio no disponible")+' · '+fmtDate(x.created_at)+'</small>'+(x.details?'<small>'+esc(x.details)+'</small>':'')+(x.resolution?'<small>Resolución: '+esc(x.resolution)+'</small>':'')+'</div>'+(x.status==="open"&&p?'<div class="admin-row-actions"><button type="button" class="btn btn-primary" data-incident-action="resolve" data-incident-id="'+esc(x.id)+'" data-product-id="'+esc(p.id)+'">Resolver</button><button type="button" class="btn btn-outline" data-incident-action="dismiss" data-incident-id="'+esc(x.id)+'" data-product-id="'+esc(p.id)+'">Descartar</button></div>':'')+'</article>'}).join("")||'<p>No hay incidencias en esta vista.</p>';bindIncidentActions(incidentHost);const count=$("#adminIncidentCount");if(count)count.textContent=filtered.length+" incidencias"};
 $("#adminIncidentSearch")?.addEventListener("input",renderIncidents);$("#adminIncidentState")?.addEventListener("change",renderIncidents);
 const bindProductActions=(host)=>{host.querySelectorAll("[data-product-moderate]").forEach(button=>button.onclick=async()=>{const action=button.dataset.action,pid=button.dataset.productModerate;if(action==="hide"&&!confirm("¿Ocultar esta publicación del catálogo público? El precio y el inventario no cambiarán."))return;button.disabled=true;const {data,error}=await db.rpc("cercasv_admin_product_moderate",{p_product_id:pid,p_action:action,p_reason:action==="hide"?"Ocultación administrativa":null});if(error||!data?.success){notify("No se pudo moderar: "+(error?.message||data?.message||"Error"));button.disabled=false;return}notify(action==="hide"?"Publicación ocultada.":"Publicación restaurada.");adminPanel("products")});host.querySelectorAll("[data-product-incident]").forEach(button=>button.onclick=()=>{const pid=button.dataset.productIncident,p=items.find(x=>String(x.id)===String(pid));modal("Registrar incidencia · "+(p?.nombre||"Producto"),'<form id="adminProductIncidentForm" class="form-grid"><label>Motivo<select name="reason" required><option value="">Seleccionar motivo</option><option>Información incorrecta</option><option>Fotografía inadecuada</option><option>Producto prohibido</option><option>Publicación duplicada</option><option>Reporte de comprador</option><option>Disponibilidad incorrecta</option><option>Otro incumplimiento</option></select></label><label>Detalles<textarea name="details" rows="3" maxlength="1000" placeholder="Describe el problema y la evidencia revisada…"></textarea></label><div class="admin-modal-actions"><button type="button" class="btn btn-outline" id="cancelProductIncident">Cancelar</button><button type="submit" class="btn btn-primary">Registrar incidencia</button></div></form>');$("#cancelProductIncident")?.addEventListener("click",()=>{$("#modal")?.remove();document.body.classList.remove("modal-open")});$("#adminProductIncidentForm")?.addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type="submit"]'),fd=new FormData(form);button.disabled=true;const {data,error}=await db.rpc("cercasv_admin_product_moderate",{p_product_id:pid,p_action:"report",p_reason:fd.get("reason"),p_details:fd.get("details")});if(error||!data?.success){notify("No se pudo registrar: "+(error?.message||data?.message||"Error"));button.disabled=false;return}$("#modal")?.remove();document.body.classList.remove("modal-open");notify("Incidencia registrada.");adminPanel("products")})})};
 const bindIncidentActions=(host)=>{host.querySelectorAll("[data-incident-action]").forEach(button=>button.onclick=async()=>{const note=prompt(button.dataset.incidentAction==="resolve"?"Describe la resolución:":"Motivo para descartar la incidencia:");if(note===null)return;if(!note.trim()){notify("Debes escribir una nota.");return}button.disabled=true;const {data,error}=await db.rpc("cercasv_admin_product_moderate",{p_product_id:button.dataset.productId,p_action:button.dataset.incidentAction,p_incident_id:button.dataset.incidentId,p_details:note});if(error||!data?.success){notify("No se pudo actualizar la incidencia: "+(error?.message||data?.message||"Error"));button.disabled=false;return}notify(button.dataset.incidentAction==="resolve"?"Incidencia resuelta.":"Incidencia descartada.");adminPanel("products")})};
 root.querySelectorAll("[data-catalog-view]").forEach(button=>button.onclick=()=>{root.querySelectorAll("[data-catalog-view]").forEach(x=>x.classList.toggle("active",x===button));root.querySelectorAll("[data-catalog-panel]").forEach(x=>x.hidden=x.dataset.catalogPanel!==button.dataset.catalogView);if(button.dataset.catalogView==="business")renderBusinessCatalog();if(button.dataset.catalogView==="incidents")renderIncidents()});
 bindProductActions(root);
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
 output.append(title,note,value,copy);button.closest(".admin-user-table-row")?.append(output);button.textContent="Contraseña generada";
});
 root.querySelectorAll("[data-recovery-history]").forEach(button=>button.onclick=async()=>{button.disabled=true;const {data,error}=await db.from("audit_logs").select("action,actor_id,details,created_at").eq("entity_type","password_recovery_request").eq("entity_id",button.dataset.recoveryHistory).order("created_at",{ascending:false}).limit(50);button.disabled=false;if(error){notify("No se pudo cargar el historial: "+error.message);return}const rows=data||[],actorIds=[...new Set(rows.map(x=>x.actor_id).filter(Boolean))];let names=new Map();if(actorIds.length){const {data:profiles}=await db.from("perfiles").select("id,nombre_completo").in("id",actorIds);names=new Map((profiles||[]).map(x=>[String(x.id),x.nombre_completo]))}const labels={password_recovery_rejected:"Solicitud rechazada",password_recovery_reset_issued:"Contraseña temporal emitida",password_recovery_completed:"Cambio de contraseña completado"};modal("Historial de recuperación",rows.length?'<div class="rider-history-list">'+rows.map(x=>'<article><b>'+esc(labels[x.action]||x.action)+'</b><small>'+fmtDate(x.created_at)+'</small><small>Responsable: '+esc(names.get(String(x.actor_id))||"Usuario no identificado")+'</small>'+(x.details?.verification_method?'<p>Método de verificación: '+esc(x.details.verification_method==="phone_call"?"Llamada al teléfono registrado":"Presencial")+'</p>':"")+(x.details?.method?'<p>Método de cambio: '+esc(x.details.method)+'</p>':"")+'</article>').join("")+'</div>':'<p>No hay movimientos de auditoría asociados a esta solicitud.</p>')});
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

 root.querySelectorAll("[data-user-details]").forEach(button=>button.onclick=()=>{
 const target=users.find(p=>String(p.id)===String(button.dataset.userDetails));if(!target)return;
 const targetRoles=Array.isArray(target.roles)&&target.roles.length?target.roles:[target.rol||"comprador"];
 const roleNames={admin:"Administrador",vendedor:"Vendedor",comprador:"Comprador",repartidor:"Repartidor"};
 const owned=shops.filter(x=>String(x.propietario_id)===String(target.id));
 const boughtOrders=orders.filter(x=>String(x.comprador_id)===String(target.id));
 const rider=(riderApps||[]).filter(x=>String(x.user_id)===String(target.id)).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
 const account=accountById.get(String(target.id));
 const accountNames={activa:"Activa",suspendida:"Suspendida",pendiente_eliminacion:"Pendiente de revisión",sin_registro:"Sin registro de actividad"};
 const riderNames={pending:"Pendiente",in_review:"En revisión",approved:"Aprobada",rejected:"Rechazada",suspended:"Suspendida"};
 const roleHtml=targetRoles.map(r=>'<span class="admin-user-role-pill admin-user-role-'+esc(r)+'">'+esc(roleNames[r]||r)+'</span>').join("");
 const userMemberships=memberships.filter(m=>String(m.user_id)===String(target.id));
 const businessHtml=userMemberships.length?userMemberships.map(m=>{const shop=shopById.get(String(m.business_id));return '<li><b>'+esc(shop?.nombre||"Negocio no disponible")+'</b><span>'+esc(({owner:"Propietario",admin:"Administrador",operator:"Operador",inventory:"Inventario",orders:"Pedidos",finance:"Finanzas",courier:"Repartidor"}[m.role]||m.role))+' · '+(m.active?"Activa":"Inactiva")+'</span><small>'+esc(shop?statusLabel(shop.estado):"")+'</small></li>'}).join(""):'<li class="admin-user-detail-empty">No tiene membresías de negocio.</li>';
 const userAudit=auditLogs.filter(x=>String(x.actor_id)===String(target.id)).slice(0,12);
 const auditHtml=userAudit.length?userAudit.map(x=>'<li><b>'+esc(x.action.replaceAll("_"," "))+'</b><span>'+esc(x.entity_type)+' · '+fmtDate(x.created_at)+'</span></li>').join(""):'<li class="admin-user-detail-empty">No hay acciones administrativas registradas para este usuario.</li>';
 const authInfo=userDirectoryById.get(String(target.id))||{};
 const photo=authInfo.avatar_url;
 const rows=[["Correo",target.correo||"No disponible"],["Teléfono",authInfo.phone||"No registrado"],["ID de usuario",target.id],["Registro del perfil",fmtDate(target.creado_en)],["Registro de autenticación",fmtDate(authInfo.auth_created_at)],["Correo confirmado",authInfo.email_confirmed_at?"Sí · "+fmtDate(authInfo.email_confirmed_at):"No confirmado"],["Último acceso",fmtDate(authInfo.last_sign_in_at)],["Estado de cuenta",accountNames[account?.estado||"sin_registro"]||account.estado],["Pedidos recientes consultados",String(boughtOrders.length)],["Solicitudes de repartidor",rider?(riderNames[rider.status]||rider.status):"Sin solicitud"]];
 modal("Ficha del usuario",'<div class="admin-user-detail"><div class="admin-user-detail-head"><div class="admin-user-avatar">'+(photo?'<img src="'+esc(photo)+'" alt="Foto de '+esc(target.nombre_completo||"usuario")+'" referrerpolicy="no-referrer">':'<span>'+esc((target.nombre_completo||"U").trim().charAt(0).toUpperCase())+'</span>')+'</div><div><h3>'+esc(target.nombre_completo||"Usuario sin nombre")+'</h3><p>'+esc(target.correo||"Sin correo disponible")+'</p>'+(authInfo.phone?'<small>☎ '+esc(authInfo.phone)+'</small>':'<small>Teléfono no registrado</small>')+'</div></div><section><h4>Roles de plataforma</h4><div class="admin-user-role-list">'+roleHtml+'</div><div class="admin-user-role-controls">'+["vendedor","admin"].map(role=>{const active=targetRoles.includes(role);return '<div class="admin-user-role-control"><span>'+esc(roleNames[role])+'</span><button type="button" class="btn btn-outline" data-user-role="'+role+'" data-user-role-enabled="'+(!active)+'" data-user-role-target="'+esc(target.id)+'" '+""+'>'+(active?"Retirar":"Asignar")+'</button></div>'}).join("")+'</div><small>Los roles globales de vendedor y administrador se administran aquí. El acceso de repartidor solo se concede mediante una solicitud aprobada en el módulo Repartidores. Los permisos internos de cada negocio permanecen en sus membresías. El servidor bloquea cualquier intento de cambiar tus propios permisos.</small></section><section><h4>Información de cuenta</h4><dl>'+rows.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join("")+'</dl></section><section><h4>Negocios y membresías</h4><ul>'+businessHtml+'</ul></section><section><h4>Actividad registrada como actor</h4><ul>'+auditHtml+'</ul></section></div>');
});

 if(!window.__cercaSvAdminRoleDelegation){
  window.__cercaSvAdminRoleDelegation=true;
  document.addEventListener("click",async event=>{
   const button=event.target.closest("[data-user-role]");
   if(!button)return;
   const role=button.dataset.userRole,enabled=button.dataset.userRoleEnabled==="true",userId=button.dataset.userRoleTarget;
   if(!role||!userId)return;
   const roleLabel=({admin:"Administrador",vendedor:"Vendedor",repartidor:"Repartidor"})[role]||role;
   if(!confirm((enabled?"¿Asignar":"¿Retirar")+" el rol global de "+roleLabel+" a esta cuenta?"))return;
   button.disabled=true;
   const {error}=await db.rpc("cercasv_admin_set_global_role",{p_user_id:userId,p_role:role,p_enabled:enabled});
   if(error){notify("No se pudo actualizar el rol: "+error.message);button.disabled=false;return}
   notify("Rol "+(enabled?"asignado":"retirado")+" correctamente.");
   const {data:updatedProfile,error:profileError}=await db.from("perfiles").select("id,rol,roles").eq("id",userId).maybeSingle();
   if(profileError||!updatedProfile){console.error("Could not refresh updated user roles:",profileError);button.disabled=false;notify("El rol se guardó, pero no pudimos actualizar su ficha. Cierra y vuelve a abrir la ficha para consultar el estado.");return}
   const roles=Array.isArray(updatedProfile.roles)&&updatedProfile.roles.length?updatedProfile.roles:[updatedProfile.rol||"comprador"];
   const roleNames={admin:"Administrador",vendedor:"Vendedor",comprador:"Comprador",repartidor:"Repartidor"};
   const detail=document.querySelector("#modal .admin-user-detail");
   const roleList=detail?.querySelector(".admin-user-role-list");
   if(roleList)roleList.innerHTML=roles.map(r=>'<span class="admin-user-role-pill admin-user-role-'+esc(r)+'">'+esc(roleNames[r]||r)+'</span>').join("");
   detail?.querySelectorAll("[data-user-role]").forEach(control=>{
    const currentRole=control.dataset.userRole,active=roles.includes(currentRole);
    control.dataset.userRoleEnabled=String(!active);
    control.textContent=active?"Retirar":"Asignar";
    control.disabled=false;
   });
   const userRow=document.querySelector('.admin-user-table-row[data-user-id="'+CSS.escape(userId)+'"]');
   if(userRow){
    const roleData=userRow.querySelector(".admin-user-data");
    if(roleData){const label=roleData.querySelector("b"),count=roleData.querySelector("small");if(label)label.textContent=roles.map(r=>roleNames[r]||r).join(" · ");if(count)count.textContent=roles.length+" rol(es) de plataforma";}
    userRow.dataset.userRoles=roles.join(",").toLowerCase();
   }
  });
 }
root.querySelectorAll("[data-admin-shop-details]").forEach(b=>b.onclick=()=>{const shop=shops.find(x=>String(x.id)===b.dataset.adminShopDetails);if(!shop)return;const owner=byId.get(String(shop.propietario_id));const detailRows=[["Propietario",owner?.nombre_completo||"Sin perfil"],["Correo",owner?.correo||"No disponible"],["Teléfono",shop.telefono||"No registrado"],["Categoría",shop.categoria||"Sin categoría"],["Ubicación",[shop.direccion_texto,shop.municipio,shop.departamento].filter(Boolean).join(", ")||"No registrada"],["Horario",shop.horario_atencion||"No registrado"],["Modalidad",shop.modalidad_atencion||"No definida"],["Entrega",(shop.metodos_entrega||[]).join(", ")||"No definido"],["Coordenadas",shop.latitud!=null&&shop.longitud!=null?shop.latitud+", "+shop.longitud:"No registradas"],["Estado",statusLabel(shop.estado)],["Motivo de revisión",shop.revision_motivo||"Sin observaciones"],["Observaciones",shop.revision_observaciones||"—"],["Última revisión",fmtDate(shop.revision_actualizada_en)],["Fecha de solicitud",fmtDate(shop.creado_en)]];modal("Ficha del negocio · "+shop.nombre,'<div class="admin-shop-detail">'+detailRows.map(([label,value])=>'<div><small>'+esc(label)+'</small><b>'+esc(value)+'</b></div>').join("")+'<section><small>Descripción</small><p>'+esc(shop.descripcion||"Sin descripción")+'</p></section></div>')});
 root.querySelectorAll("[data-approve]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.approve,"aprobado"));
 root.querySelectorAll("[data-correction]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.correction,"requiere_correccion"));
 root.querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.reject,"rechazado"));
 const accountSearch=$("#adminAccountSearch"),accountState=$("#adminAccountState"),accountRows=[...root.querySelectorAll("[data-account-id]")],accountCount=$("#adminAccountCount");
 const filterAccounts=()=>{const term=String(accountSearch?.value||"").trim().toLowerCase(),state=accountState?.value||"todos";let visible=0;accountRows.forEach(row=>{const matchText=!term||row.dataset.accountSearch.includes(term),matchState=state==="todos"||row.dataset.accountState===state;row.hidden=!(matchText&&matchState);if(!row.hidden)visible++});if(accountCount)accountCount.textContent=visible+" de "+accountRows.length+" cuentas"};
 accountSearch?.addEventListener("input",filterAccounts);accountState?.addEventListener("change",filterAccounts);

 const updateAccountRowInPlace=(row,nextState)=>{
  if(!row)return;
  row.dataset.accountState=nextState;
  const main=row.querySelector(".admin-account-main"),actions=row.querySelector(".admin-row-actions");
  const name=main?.querySelector("b")?.textContent||"Usuario";
  const email=main?.querySelector("p")?.textContent||"";
  const labels={activa:"Activa",suspendida:"Suspendida",pendiente_eliminacion:"Pendiente de revisión"};
  const hints={activa:"La cuenta puede iniciar sesión.",suspendida:"El acceso está suspendido.",pendiente_eliminacion:"Pendiente de revisión administrativa. No se elimina automáticamente."};
  const previousActivity=main?.querySelector("small")?.textContent.split(" · Última actividad: ")[1]?.split(" · ")[0]||"Sin actividad registrada";
  const activity=nextState==="activa"?new Date().toLocaleString("es-SV"):previousActivity;
  if(main)main.innerHTML="<b>"+esc(name)+"</b><p>"+esc(email)+"</p><small>"+labels[nextState]+" · Última actividad: "+esc(activity)+"</small><small>"+hints[nextState]+"</small>";
  if(actions){
   const history=actions.querySelector("[data-account-history]"),nextButton=document.createElement("button");
   nextButton.type="button";nextButton.className=nextState==="activa"?"btn btn-outline":"btn btn-primary";
   nextButton.dataset.accountAction=nextState==="activa"?"suspend":"reactivate";
   nextButton.dataset.accountUser=row.dataset.accountId;
   nextButton.textContent=nextState==="activa"?"Suspender":"Reactivar";
   nextButton.onclick=()=>handleAccountAction(nextButton);
   actions.replaceChildren(nextButton);
   if(history)actions.appendChild(history);
  }
  const summary=root.querySelector(".admin-accounts-summary");
  if(summary){
   const states=accountRows.map(x=>x.dataset.accountState);
   const values=[states.length,states.filter(x=>x==="activa").length,states.filter(x=>x==="suspendida").length,states.filter(x=>x==="pendiente_eliminacion").length,states.filter(x=>x==="sin_registro").length];
   [...summary.querySelectorAll("span b")].forEach((el,i)=>{if(values[i]!==undefined)el.textContent=values[i]});
  }
  filterAccounts();
 };
 const handleAccountAction=async b=>{const action=b.dataset.accountAction,userId=b.dataset.accountUser,row=b.closest("[data-account-id]"),state=row?.dataset.accountState||"sin_registro";if(!userId||!["suspend","reactivate"].includes(action))return;const target=byId.get(String(userId));if(action==="suspend"){if(!["activa","sin_registro"].includes(state)){notify("Esta cuenta ya no está en un estado que permita suspenderla desde esta acción.");return}modal("Suspender cuenta",'<div class="admin-account-suspend-intro"><p>Se bloqueará el acceso de esta cuenta en su próxima validación. Las sesiones ya abiertas pueden tardar en detectar el cambio.</p><p><b>Cuenta:</b> '+esc(target?.nombre_completo||target?.correo||"Usuario")+'</p><form id="adminAccountSuspendForm" class="form-grid"><label for="adminAccountSuspendReason">Motivo de la suspensión</label><textarea id="adminAccountSuspendReason" name="reason" required minlength="5" maxlength="500" rows="4" placeholder="Explica brevemente por qué se suspende esta cuenta."></textarea><div class="admin-row-actions"><button type="button" class="btn btn-outline" id="cancelAccountSuspend">Cancelar</button><button type="submit" class="btn btn-primary">Confirmar suspensión</button></div></form></div>',{fullScreen:false});$("#cancelAccountSuspend")?.addEventListener("click",()=>{$("#modal")?.remove();document.body.classList.remove("modal-open")});$("#adminAccountSuspendForm")?.addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,reason=String(new FormData(form).get("reason")||"").trim(),submit=form.querySelector('button[type="submit"]');if(reason.length<5){notify("Escribe un motivo de al menos 5 caracteres.");return}submit.disabled=true;submit.textContent="Suspendiendo…";try{const {data,error}=await db.rpc("cercasv_admin_set_account_state",{p_user_id:userId,p_action:"suspend",p_reason:reason});if(error||data?.ok!==true)throw error||new Error("Respuesta no válida");$("#modal")?.remove();document.body.classList.remove("modal-open");notify("Cuenta suspendida y motivo registrado.");updateAccountRowInPlace(row,"suspendida")}catch(error){console.error("Suspend account:",error);notify("No se pudo suspender la cuenta: "+(error?.message||"Error inesperado"));submit.disabled=false;submit.textContent="Confirmar suspensión"}});return}if(!["suspendida","pendiente_eliminacion"].includes(state)){notify("Esta cuenta no está suspendida ni pendiente de revisión.");return}const pending=state==="pendiente_eliminacion",message=pending?"Esta cuenta está pendiente de revisión por inactividad. Reactivarla cancelará ese estado, limpiará la fecha de revisión y reiniciará el periodo de inactividad.":"Se restablecerá el acceso de esta cuenta y comenzará un nuevo periodo de inactividad.";if(!confirm((pending?"Reactivar cuenta pendiente de revisión":"Reactivar cuenta")+"\n\n"+message+"\n\n¿Continuar?"))return;b.disabled=true;const previous=b.textContent;b.textContent="Reactivando…";try{const {data,error}=await db.rpc("cercasv_admin_set_account_state",{p_user_id:userId,p_action:"reactivate",p_reason:null});if(error||data?.ok!==true)throw error||new Error("Respuesta no válida");notify(pending?"Cuenta reactivada; se canceló la revisión pendiente.":"Cuenta reactivada y cambio registrado.");updateAccountRowInPlace(row,"activa")}catch(error){console.error("Reactivate account:",error);notify("No se pudo reactivar la cuenta: "+(error?.message||"Error inesperado"));b.disabled=false;b.textContent=previous}};
 root.querySelectorAll("[data-account-action]").forEach(b=>b.onclick=()=>handleAccountAction(b));
 root.querySelectorAll("[data-account-history]").forEach(b=>b.onclick=async()=>{const userId=b.dataset.accountHistory,target=byId.get(String(userId));if(!userId)return;const previous=b.textContent;b.disabled=true;b.textContent="Cargando…";try{const {data:entries,error}=await db.from("audit_logs").select("id,actor_id,action,entity_type,entity_id,details,created_at").eq("entity_type","cuenta").eq("entity_id",String(userId)).order("created_at",{ascending:false}).limit(100);if(error)throw error;const rows=entries||[],stateLabel=value=>({activa:"Activa",suspendida:"Suspendida",pendiente_eliminacion:"Pendiente de revisión",sin_registro:"Sin registro"}[value]||value||"No especificado"),actionLabel=value=>({account_suspended:"Cuenta suspendida",account_reactivated:"Cuenta reactivada",account_auto_suspended:"Suspensión automática",account_marked_for_deletion:"Marcada para revisión"}[value]||String(value||"Cambio").replaceAll("_"," ")),sourceLabel=value=>({admin_panel:"Panel de administración",daily_cron:"Proceso automático diario"}[value]||value||"Origen no especificado");const history=rows.length?rows.map(x=>{const d=x.details&&typeof x.details==="object"?x.details:{},transition=d.previous_state||d.new_state?'<p class="admin-account-history-transition">'+esc(stateLabel(d.previous_state))+' → '+esc(stateLabel(d.new_state))+'</p>':"",reason=d.reason?'<p>Motivo: '+esc(d.reason)+'</p>':d.policy_days?'<p>Política aplicada: '+esc(d.policy_days)+' días de inactividad.</p>':'<p>Sin detalle adicional.</p>',review=d.requires_admin_review?'<small>Requiere revisión administrativa antes de cualquier eliminación.</small>':"";return '<li><b>'+esc(actionLabel(x.action))+'</b><small>'+new Date(x.created_at).toLocaleString("es-SV")+' · '+esc(x.actor_id?byId.get(String(x.actor_id))?.nombre_completo||"Administrador":"Sistema automático")+'</small>'+transition+reason+'<small>Origen: '+esc(sourceLabel(d.source))+'</small>'+review+'</li>'}).join(""):'<li>No hay cambios de estado registrados para esta cuenta.</li>';modal("Historial de cuenta",'<div class="admin-account-history"><h3>'+esc(target?.nombre_completo||"Cuenta")+'</h3><p>'+esc(target?.correo||"")+'</p><small>Mostrando los '+rows.length+' eventos más recientes (máximo 100).</small><ol>'+history+'</ol></div>')}catch(error){console.error("Account history:",error);notify("No se pudo cargar el historial de esta cuenta.")}finally{b.disabled=false;b.textContent=previous}});
}
function hasRoleForProfile(p,role){const target=String(role||'').trim().toLowerCase();return String(p?.rol||'').trim().toLowerCase()===target||(Array.isArray(p?.roles)&&p.roles.some(value=>String(value||'').trim().toLowerCase()===target))}

async function riderApplicationPanel(){if(!user){authModal();return}const {data:rows,error}=await db.from("rider_applications").select("*").eq("user_id",user.id).order("created_at",{ascending:false}).limit(1);if(error){notify("No se pudo consultar tu solicitud: "+error.message);return}const a=rows?.[0];const labels={pending:"Pendiente de revisión",in_review:"En revisión",approved:"Aprobada",rejected:"Necesita correcciones",suspended:"Suspendida"};if(a){renderProfileSubpage("Mi solicitud de repartidor",'<div class="rider-status-card"><div class="rider-status-icon">🚲</div><h3>'+esc(labels[a.status]||a.status)+'</h3><p>'+esc(({pending:"Recibimos tus datos. Administración revisará la información y los documentos.",in_review:"Estamos verificando tu identidad y los documentos.",approved:"Tu acceso de repartidor está habilitado.",rejected:"Tu solicitud requiere correcciones.",suspended:"Tu acceso de repartidor está suspendido."}[a.status]||"Consulta el estado de tu solicitud."))+'</p>'+(a.admin_notes?'<div class="rider-admin-note"><b>Observaciones</b><p>'+esc(a.admin_notes)+'</p></div>':'')+(a.status==="rejected"?'<button class="btn btn-primary" id="riderEditApplication">Corregir solicitud</button>':'')+'</div>',screen=>{screen.querySelector("#riderEditApplication")?.addEventListener("click",()=>riderApplicationForm(a))});return}riderApplicationForm()}
function riderApplicationForm(existing=null){const existingId=existing?.id||null,oldPaths=existing?.document_paths||{},value=(key,fallback="")=>esc(existing?.[key]??fallback),selected=(key,val,def)=>String(existing?.[key]??def)===val?"selected":"",docLabel=key=>oldPaths[key]?"Documento guardado. Selecciona otro archivo solo si deseas reemplazarlo.":"Adjunta este documento.";const html='<div class="rider-application-intro"><p>Completa tus datos para verificar tu identidad y el vehículo. Seguirás siendo comprador mientras revisamos la solicitud.</p><p class="rider-private-note">Tus documentos se almacenan de forma privada. Solo tú y administración podrán consultarlos.</p></div><form id="riderApplicationForm" class="form-grid rider-application-form"><h3>Datos personales</h3><label>Nombre completo<input name="full_name" required maxlength="120" value="'+value("full_name",profile?.nombre_completo||user?.user_metadata?.nombre_completo||"")+'"></label><label>DUI<input name="dui" required pattern="[0-9]{8}-[0-9]" maxlength="10" placeholder="00000000-0" value="'+value("dui")+'"></label><label>Teléfono<input name="phone" required type="tel" maxlength="25" value="'+value("phone",user?.user_metadata?.telefono||"")+'"></label><label>Zona de residencia<input name="residence_zone" required maxlength="160" placeholder="Municipio, colonia o zona" value="'+value("residence_zone")+'"></label><h3>Vehículo</h3><label>Tipo<select name="vehicle_type"><option value="motocicleta" '+selected("vehicle_type","motocicleta","motocicleta")+'>Motocicleta</option></select></label><label>Marca<input name="vehicle_brand" required maxlength="60" value="'+value("vehicle_brand")+'"></label><label>Modelo<input name="vehicle_model" required maxlength="60" value="'+value("vehicle_model")+'"></label><label>Año<input name="vehicle_year" type="number" min="1980" max="'+new Date().getFullYear()+'" value="'+value("vehicle_year")+'"></label><label>Placa<input name="vehicle_plate" required maxlength="20" value="'+value("vehicle_plate")+'"></label><label>Color<input name="vehicle_color" required maxlength="40" value="'+value("vehicle_color")+'"></label><h3>Documentación</h3><label>Número de licencia vigente<input name="license_number" required maxlength="40" value="'+value("license_number")+'"></label><label>DUI frente<small>'+docLabel("dui_front")+'</small><input name="dui_front" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.dui_front?"":"required")+'></label><label>DUI reverso<small>'+docLabel("dui_back")+'</small><input name="dui_back" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.dui_back?"":"required")+'></label><label>Licencia de conducir<small>'+docLabel("license_file")+'</small><input name="license_file" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.license_file?"":"required")+'></label><label>Tarjeta de circulación<small>'+docLabel("vehicle_card")+'</small><input name="vehicle_card" type="file" accept="image/jpeg,image/png,application/pdf" '+(oldPaths.vehicle_card?"":"required")+'></label><h3>Disponibilidad y emergencia</h3><label>Contacto de emergencia<input name="emergency_name" required maxlength="120" value="'+value("emergency_name")+'"></label><label>Teléfono de emergencia<input name="emergency_phone" required type="tel" maxlength="25" value="'+value("emergency_phone")+'"></label><label>Disponibilidad<select name="availability"><option value="flexible" '+selected("availability","flexible","flexible")+'>Horario flexible</option><option value="morning" '+selected("availability","morning","flexible")+'>Mañanas</option><option value="afternoon" '+selected("availability","afternoon","flexible")+'>Tardes</option><option value="weekends" '+selected("availability","weekends","flexible")+'>Fines de semana</option></select></label><label class="rider-consent"><input type="checkbox" name="consent" required> Confirmo que la información es verdadera y autorizo su revisión conforme a la política de privacidad.</label><button class="btn btn-primary" id="submitRiderApplication">'+(existingId?"Enviar correcciones":"Enviar solicitud")+'</button></form>';renderProfileSubpage(existingId?"Corregir solicitud de repartidor":"Solicitud para ser repartidor",html,screen=>{const form=screen.querySelector("#riderApplicationForm");form.onsubmit=async e=>{e.preventDefault();const btn=screen.querySelector("#submitRiderApplication"),fd=new FormData(form),keys=["dui_front","dui_back","license_file","vehicle_card"],files={},paths={...oldPaths};for(const key of keys){const file=fd.get(key);if(file instanceof File&&file.size){if(!["image/jpeg","image/png","application/pdf"].includes(file.type)||file.size>10*1024*1024)return notify("Los documentos deben ser JPG, PNG o PDF de máximo 10 MB.");files[key]=file}else if(!paths[key])return notify("Adjunta todos los documentos solicitados.")}const dui=String(fd.get("dui")||"").trim();if(!/^\d{8}-\d$/.test(dui))return notify("El DUI debe tener formato 00000000-0.");btn.disabled=true;btn.textContent="Enviando…";const id=existingId||crypto.randomUUID(),uploaded=[],replaced=[];try{for(const [key,file] of Object.entries(files)){const ext=file.type==="application/pdf"?"pdf":file.type==="image/png"?"png":"jpg",path=user.id+"/"+id+"/"+key+"-"+Date.now()+"-"+crypto.randomUUID()+"."+ext;const {error}=await db.storage.from("rider-documents").upload(path,file,{contentType:file.type,upsert:false});if(error)throw error;uploaded.push(path);if(paths[key])replaced.push(paths[key]);paths[key]=path}const payload={user_id:user.id,full_name:String(fd.get("full_name")).trim(),dui,phone:String(fd.get("phone")).trim(),residence_zone:String(fd.get("residence_zone")).trim(),vehicle_type:String(fd.get("vehicle_type")),vehicle_brand:String(fd.get("vehicle_brand")).trim(),vehicle_model:String(fd.get("vehicle_model")).trim(),vehicle_year:fd.get("vehicle_year")?Number(fd.get("vehicle_year")):null,vehicle_plate:String(fd.get("vehicle_plate")).trim().toUpperCase(),vehicle_color:String(fd.get("vehicle_color")).trim(),license_number:String(fd.get("license_number")).trim(),emergency_name:String(fd.get("emergency_name")).trim(),emergency_phone:String(fd.get("emergency_phone")).trim(),availability:String(fd.get("availability")),document_paths:paths,status:"pending"};const result=existingId?await db.from("rider_applications").update(payload).eq("id",id).eq("user_id",user.id):await db.from("rider_applications").insert(payload);if(result.error)throw result.error;if(replaced.length)await db.storage.from("rider-documents").remove(replaced);notify("Solicitud enviada para revisión.");riderApplicationPanel()}catch(error){if(uploaded.length)await db.storage.from("rider-documents").remove(uploaded);notify("No se pudo enviar la solicitud: "+error.message);btn.disabled=false;btn.textContent=existingId?"Enviar correcciones":"Enviar solicitud"}}});}
function profilePanel(){
 if(!user){authModal();return}
 const name=profile?.nombre_completo||user.user_metadata?.nombre_completo||"",phone=user.user_metadata?.telefono||"",email=user.email||"",verified=!!(user.email_confirmed_at||user.confirmed_at);
 const safeName=esc(name),safePhone=esc(phone),safeEmail=esc(email);
 const html='<form id="profileForm" class="form-grid profile-subpage-form profile-edit-form" novalidate>'+
 '<header class="profile-edit-heading"><span class="profile-edit-eyebrow">TU CUENTA · DATOS PERSONALES</span><h2>Editar perfil</h2><p>Administra tu identidad y la información que usamos para contactarte.</p></header>'+
 '<section class="profile-edit-group profile-edit-photo-group"><div class="profile-edit-group-heading"><span class="profile-edit-group-icon">01</span><div><h3>Fotografía</h3><small>Tu imagen de perfil en CercaSV.</small></div></div><div class="profile-edit-photo-row"><div class="profile-edit-avatar">'+(user.user_metadata?.avatar_url?'<img src="'+esc(user.user_metadata.avatar_url)+'" alt="Fotografía actual">':'<span>'+(esc((name.trim()[0]||"C").toUpperCase()))+'</span>')+'</div><div class="profile-edit-photo-copy"><b>'+(user.user_metadata?.avatar_url?"Fotografía actual":"Todavía no tienes fotografía")+'</b><small>Puedes cambiarla o quitarla cuando quieras.</small><button type="button" class="profile-inline-action" id="editProfilePhoto">Cambiar fotografía</button></div></div></section>'+
 '<section class="profile-edit-group"><div class="profile-edit-group-heading"><span class="profile-edit-group-icon">02</span><div><h3>Información personal</h3><small>El nombre que identifica tu cuenta.</small></div></div><label class="profile-edit-field">Nombre completo<input name="nombre" value="'+safeName+'" required maxlength="100" autocomplete="name" placeholder="Escribe tu nombre"><small>Usa el nombre con el que quieres identificar tu cuenta.</small></label></section>'+
 '<section class="profile-edit-group"><div class="profile-edit-group-heading"><span class="profile-edit-group-icon">03</span><div><h3>Contacto</h3><small>Información para facilitar la comunicación sobre tus compras.</small></div></div><label class="profile-edit-field">Teléfono de contacto<input name="telefono" type="tel" inputmode="tel" value="'+safePhone+'" maxlength="25" autocomplete="tel" placeholder="+503 7000 0000"><small>Admite números locales de 8 dígitos o números internacionales con prefijo. Aún no se verifica por SMS.</small></label><p class="profile-edit-inline-note"><span aria-hidden="true">i</span> El teléfono no se mostrará como verificado hasta que exista una comprobación real.</p></section>'+
 '<section class="profile-edit-group"><div class="profile-edit-group-heading"><span class="profile-edit-group-icon">04</span><div><h3>Cuenta de acceso</h3><small>Dirección asociada a tu inicio de sesión.</small></div></div><div class="profile-edit-email-card"><div><span>Correo electrónico</span><b>'+safeEmail+'</b><small>'+(verified?"Este correo está verificado.":"Este correo aún no aparece como verificado.")+'</small></div><span class="profile-edit-email-status '+(verified?"is-verified":"is-pending")+'">'+(verified?"Verificado":"Pendiente")+'</span></div><p class="profile-edit-inline-note"><span aria-hidden="true">i</span> El cambio de correo requiere un proceso de confirmación independiente. Por seguridad, no se modifica desde este formulario.</p></section>'+
 '<div class="profile-edit-form-actions"><button type="button" class="btn btn-outline" id="cancelProfileEdit">Cancelar</button><button type="submit" class="btn btn-primary" id="saveProfileBtn" disabled>Guardar cambios</button></div></form>';
 renderProfileSubpage("Editar perfil",html,screen=>{
  const form=screen.querySelector("#profileForm"),save=screen.querySelector("#saveProfileBtn"),back=screen.querySelector("#profileSubpageBack"),cancel=screen.querySelector("#cancelProfileEdit");
  if(!form||!save)return;
  const original={nombre:name.trim(),telefono:phone.trim()};
  const fields=()=>({nombre:String(form.elements.nombre.value||"").trim(),telefono:String(form.elements.telefono.value||"").trim()});
  const changed=()=>{const v=fields();return v.nombre!==original.nombre||v.telefono!==original.telefono};
  const sync=()=>{save.disabled=!changed();form.classList.toggle("has-unsaved-changes",changed())};
  form.addEventListener("input",sync);form.addEventListener("change",sync);
  const leave=()=>{if(!changed())return true;return confirm("Tienes cambios sin guardar. ¿Quieres salir y descartarlos?")};
  const guard=e=>{if(!leave()){e.preventDefault();e.stopImmediatePropagation()}};
  back?.addEventListener("click",guard,true);
  cancel?.addEventListener("click",()=>{if(leave())showPage("account")});
  form.onsubmit=async e=>{
   e.preventDefault();
   const v=fields(),btn=save;
   if(!v.nombre){form.elements.nombre.setCustomValidity("Escribe tu nombre completo.");form.elements.nombre.reportValidity();return}
   form.elements.nombre.setCustomValidity("");
   const normalized=v.telefono.replace(/[\s().-]/g,"");
   if(v.telefono&&!(/^[0-9]{8}$/.test(normalized)||/^\+[1-9][0-9]{7,14}$/.test(normalized))){
    form.elements.telefono.setCustomValidity("Escribe 8 dígitos locales o un número internacional con prefijo, por ejemplo +503 7000 0000.");
    form.elements.telefono.reportValidity();return;
   }
   form.elements.telefono.setCustomValidity("");
   btn.disabled=true;btn.textContent="Guardando…";
   const previousName=profile?.nombre_completo||user.user_metadata?.nombre_completo||"";
   try{
    const {data,error}=await db.from("perfiles").update({nombre_completo:v.nombre}).eq("id",user.id).select("id").maybeSingle();
    if(error)throw error;if(!data)throw new Error("No se encontró tu perfil.");
    const authUpdate=await db.auth.updateUser({data:{nombre_completo:v.nombre,telefono:v.telefono}});
    if(authUpdate.error){
     const rollback=await db.from("perfiles").update({nombre_completo:previousName}).eq("id",user.id);
     if(rollback.error)throw new Error("No se pudo guardar el teléfono: "+authUpdate.error.message+". Tampoco se pudo restaurar el nombre anterior: "+rollback.error.message);
     throw authUpdate.error;
    }
    profile={...(profile||{}),nombre_completo:v.nombre};user=authUpdate.data.user||user;updateNav();showPage("account");notify("Datos personales actualizados.");
   }catch(error){notify("No se pudieron guardar los datos: "+(error?.message||"Error de conexión"));btn.disabled=false;btn.textContent="Guardar cambios";sync()}
  };
 });
}
function profilePhotoPanel(){
 if(!user){authModal();return}
 const currentUrl=user.user_metadata?.avatar_url||"",currentPath=user.user_metadata?.avatar_path||"";
 const initial=(profile?.nombre_completo||user.user_metadata?.nombre_completo||"C").trim()[0]?.toUpperCase()||"C";
 const html='<div class="account-info-panel profile-photo-editor profile-photo-editor-v2"><header class="profile-edit-heading"><span class="profile-edit-eyebrow">TU CUENTA · IDENTIDAD</span><h2>Fotografía de perfil</h2><p>Esta imagen ayuda a identificar tu cuenta en CercaSV.</p></header><div class="profile-photo-preview-frame" id="profilePhotoPreview">'+(currentUrl?'<img src="'+esc(currentUrl)+'" alt="Fotografía actual">':'<span>'+esc(initial)+'</span>')+'</div><div class="profile-photo-editor-copy"><b>'+(currentUrl?"Fotografía actual":"Sin fotografía")+'</b><small>JPG, PNG o WebP · Máximo 10 MB. Se optimiza automáticamente hasta 1200 × 1200 px.</small></div><label class="profile-photo-file-label" for="profilePhotoInput">Seleccionar fotografía</label><input id="profilePhotoInput" type="file" accept="image/jpeg,image/png,image/webp"><div class="profile-photo-actions"><button type="button" class="btn btn-outline" id="removeProfilePhoto" '+(currentUrl?"":"hidden")+'>Quitar fotografía</button><button type="button" class="btn btn-primary" id="saveProfilePhoto" disabled>Guardar fotografía</button></div></div>';
 renderProfileSubpage("Fotografía de perfil",html,screen=>{
  const input=screen.querySelector("#profilePhotoInput"),preview=screen.querySelector("#profilePhotoPreview"),save=screen.querySelector("#saveProfilePhoto"),remove=screen.querySelector("#removeProfilePhoto");
  let selectedFile=null,previewUrl=null;
  input?.addEventListener("change",()=>{
   selectedFile=input.files?.[0]||null;
   if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}
   if(!selectedFile){save.disabled=true;return}
   if(!["image/jpeg","image/png","image/webp"].includes(selectedFile.type)||selectedFile.size>10*1024*1024){
    notify("Usa JPG, PNG o WebP de máximo 10 MB.");input.value="";selectedFile=null;save.disabled=true;return;
   }
   previewUrl=URL.createObjectURL(selectedFile);
   preview.innerHTML='<img src="'+previewUrl+'" alt="Vista previa de la nueva fotografía">';
   save.disabled=false;
  });
  save?.addEventListener("click",async()=>{
   if(!selectedFile||!user||save.disabled)return;
   save.disabled=true;save.textContent="Optimizando…";
   let file=selectedFile,bitmap=null,uploadedPath=null;
   try{
    if(typeof createImageBitmap==="function"){
     try{
      bitmap=await createImageBitmap(file);
      const maxDimension=1200,scale=Math.min(1,maxDimension/Math.max(bitmap.width,bitmap.height)),width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale)),canvas=document.createElement("canvas");
      canvas.width=width;canvas.height=height;const context=canvas.getContext("2d");
      if(context){context.drawImage(bitmap,0,0,width,height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.86));if(blob&&blob.size>0)file=new File([blob],"avatar.webp",{type:"image/webp",lastModified:Date.now()})}
     }catch(error){console.warn("No se pudo optimizar la foto; se subirá el archivo original.",error)}
     finally{if(bitmap)bitmap.close()}
    }
    save.textContent="Subiendo…";
    const ext=file.type==="image/webp"?"webp":file.type==="image/png"?"png":"jpg",path=user.id+"/"+Date.now()+"-"+(typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():"avatar")+"."+ext;
    const {error:uploadError}=await db.storage.from("avatars").upload(path,file,{cacheControl:"3600",upsert:false,contentType:file.type});
    if(uploadError)throw uploadError;uploadedPath=path;save.textContent="Guardando…";
    const {data}=db.storage.from("avatars").getPublicUrl(path),oldPath=user.user_metadata?.avatar_path;
    const update=await db.auth.updateUser({data:{avatar_url:data.publicUrl,avatar_path:path}});
    if(update.error)throw update.error;
    user=update.data.user||user;uploadedPath=null;
    let cleanupWarning=false;
    if(oldPath&&oldPath!==path){const {error:removeError}=await db.storage.from("avatars").remove([oldPath]);if(removeError){cleanupWarning=true;console.warn("La foto anterior no pudo eliminarse del almacenamiento:",removeError)}}
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    notify(cleanupWarning?"Foto actualizada. No se pudo eliminar la fotografía anterior.":"Foto de perfil actualizada.");showPage("account");
   }catch(error){
    if(uploadedPath){const {error:cleanupError}=await db.storage.from("avatars").remove([uploadedPath]);if(cleanupError)console.warn("No se pudo limpiar el archivo de foto incompleto:",cleanupError)}
    notify("No se pudo actualizar la foto: "+(error?.message||"Error de conexión"));save.disabled=false;save.textContent="Guardar fotografía";
   }
  });
  remove?.addEventListener("click",async()=>{
   if(!currentUrl||!user||remove.disabled)return;
   if(!confirm("¿Quieres quitar tu fotografía de perfil?"))return;
   remove.disabled=true;save.disabled=true;remove.textContent="Quitando…";
   try{
    const update=await db.auth.updateUser({data:{avatar_url:null,avatar_path:null}});
    if(update.error)throw update.error;
    user=update.data.user||user;
    let cleanupWarning=false;
    if(currentPath){const {error}=await db.storage.from("avatars").remove([currentPath]);if(error){cleanupWarning=true;console.warn("No se pudo eliminar el archivo de fotografía:",error)}}
    notify(cleanupWarning?"La fotografía se quitó del perfil, pero no se pudo borrar el archivo anterior.":"Fotografía eliminada.");showPage("account");
   }catch(error){notify("No se pudo quitar la fotografía: "+(error?.message||"Error de conexión"));remove.disabled=false;remove.textContent="Quitar fotografía";save.disabled=!selectedFile}
  });
 });
}
function unitLabel(unit,quantity=1){const key=String(unit||"unidad").trim().toLowerCase();const labels={unidad:["unidad","unidades"],unidades:["unidad","unidades"],libra:["lb","lb"],libras:["lb","lb"],manojo:["manojo","manojos"],manojos:["manojo","manojos"],atado:["atado","atados"],atados:["atado","atados"],botella:["botella","botellas"],botellas:["botella","botellas"],litro:["litro","litros"],litros:["litro","litros"],bolsa:["bolsa","bolsas"],bolsas:["bolsa","bolsas"],docena:["docena","docenas"],docenas:["docena","docenas"]};const pair=labels[key];return pair?pair[Number(quantity)===1?0:1]:key.replace(/_/g," ")}function unitStep(p){const unit=String(p?.unidad_medida||p?.unit||"unidad").toLowerCase();return unit==="libra"||unit==="libras"?0.5:1}
function saleUnitOptions(selected="unidad"){
 const options=[["unidad","Por unidad"],["libra","Por libra (permite medias libras)"],["manojo","Por manojo"],["atado","Por atado"],["botella","Por botella"],["litro","Por litro"],["bolsa","Por bolsa"],["docena","Por docena"]];
 return options.map(([value,label])=>'<option value="'+value+'" '+(value===selected?"selected":"")+'>'+label+'</option>').join("");
}function formatQuantity(q,unit){const quantity=Number(q)||0;return new Intl.NumberFormat("es-SV",{maximumFractionDigits:3}).format(quantity)+" "+unitLabel(unit,quantity)}
function addressPanel(){return buyerAddressesModule.addressPanel()}
function addressForm(address={}){return buyerAddressesModule.addressForm(address)}

const buyerAddressesModule=window.CercaSvBuyerAddresses.create({db,esc,notify,authModal,renderProfileSubpage,getUser:()=>user,L:window.L});

const checkoutModule=window.CercaSvCheckout.create({db,$,modal,notify,money,esc,formatQuantity,getCart:()=>cart,setCart:value=>{cart=value;updateCartBadge()},saveCart,getUser:()=>user,authModal,cartModal,ordersModal});
const cartModule=window.CercaSvCart.create({$,modal,notify,money,esc,formatQuantity,unitLabel,unitStep,findCachedProduct,showPage,checkout:()=>checkout(),authModal,getUser:()=>user,getCart:()=>cart,setCart:value=>{cart=value;updateCartBadge()},saveStoredJSON});
function addCart(productOrId,requestedQty=null){return cartModule.addCart(productOrId,requestedQty)}
function cartModal(){return cartModule.cartModal()}
function qty(id,d){return cartModule.qty(id,d)}

function checkout(){return checkoutModule.checkout()}

const buyerOrdersModule=window.CercaSvBuyerOrders.create({db,$,notify,money,esc,formatQuantity,getUser:()=>user,getActiveWorkspace:()=>activeWorkspace,getActiveTab:()=>activeWorkspaceTab,authModal,showPage,orderTracking});
function ensureBuyerOrdersRealtime(){return buyerOrdersModule.ensureBuyerOrdersRealtime()}
function stopBuyerOrdersRealtime(){return buyerOrdersModule.stopBuyerOrdersRealtime()}
function buyerOrdersPage(options={}){return buyerOrdersModule.buyerOrdersPage(options)}


async function getAccessibleBusinesses(){
 return window.CercaSvSellerAccess.getAccessibleBusinesses(db,user);
}
function selectedBusinessId(shops){
 return window.CercaSvSellerAccess.selectedBusinessId(shops);
}
function editBusinessCorrection(shop){
 const deps=["Cabañas"],methods=["recogida","delivery","encomienda"];
 const selected=Array.isArray(shop.metodos_entrega)?shop.metodos_entrega:[];
 const field=(name,label,value,required=true)=>'<label>'+label+'<input name="'+name+'" value="'+esc(value||"")+'" '+(required?"required":"")+' maxlength="300"></label>';
 renderStandaloneSubpage("Corregir solicitud",'<form id="shopCorrectionForm" class="form-grid">'+field("nombre","Nombre del negocio",shop.nombre)+'<label>Descripción<textarea name="descripcion" maxlength="600">'+esc(shop.descripcion||"")+'</textarea></label><label>Categoría<select name="categoria" required>'+["Tecnología","Ropa y calzado","Hogar","Comida","Belleza","Artesanías","Hobbies y más","Otros"].map(x=>'<option '+(x===shop.categoria?"selected":"")+'>'+x+'</option>').join("")+'</select></label><label>Departamento<select name="departamento" required>'+deps.map(x=>'<option '+(x===shop.departamento?"selected":"")+'>'+x+'</option>').join("")+'</select></label>'+field("municipio","Municipio",shop.municipio)+field("telefono","Teléfono de contacto",shop.telefono)+field("direccion_texto","Dirección del local",shop.direccion_texto)+'<label>Horario de atención<textarea name="horario_atencion" required maxlength="500">'+esc(shop.horario_atencion||"")+'</textarea></label><fieldset class="delivery-method-choices"><legend>Métodos de entrega</legend>'+methods.map(x=>'<label><input type="checkbox" name="metodos" value="'+x+'" '+(selected.includes(x)?"checked":"")+'> '+({recogida:"Recogida en local",delivery:"Delivery",encomienda:"Encomienda"}[x])+'</label>').join("")+'</fieldset><label>Ubicación del negocio</label><div id="correctionShopMap" style="height:240px;border-radius:12px;overflow:hidden"></div><button type="button" class="btn btn-outline" id="correctionShopUseLocation">Usar mi ubicación actual</button><small id="correctionShopLocationStatus">Toca el mapa o usa tu ubicación para colocar el marcador.</small><button class="btn btn-primary" id="saveShopCorrection">Guardar y reenviar solicitud</button><button type="button" class="btn btn-outline" id="cancelShopCorrection">Cancelar</button></form>',screen=>{
 const form=screen.querySelector("#shopCorrectionForm");
 const getShopPoint=mountBusinessLocationPicker("correctionShopMap","correctionShopUseLocation","correctionShopLocationStatus",shop.latitud,shop.longitud);
 screen.querySelector("#cancelShopCorrection").onclick=()=>sellerPanel();
 form.onsubmit=async e=>{
  e.preventDefault();const f=new FormData(form),selectedMethods=f.getAll("metodos");
  if(!selectedMethods.length){notify("Selecciona al menos un método de entrega.");return}
  const btn=screen.querySelector("#saveShopCorrection");btn.disabled=true;btn.textContent="Enviando…";
  const point=getShopPoint();if(!point&& (shop.latitud==null||shop.longitud==null)){notify("Selecciona la ubicación del negocio en el mapa o usa tu ubicación actual.");btn.disabled=false;btn.textContent="Guardar y reenviar solicitud";return}const payload={...(point?{latitud:point.lat,longitud:point.lng}:{}),nombre:String(f.get("nombre")).trim(),descripcion:String(f.get("descripcion")||"").trim(),categoria:f.get("categoria"),departamento:f.get("departamento"),municipio:String(f.get("municipio")).trim(),telefono:String(f.get("telefono")).trim(),direccion_texto:String(f.get("direccion_texto")).trim(),horario_atencion:String(f.get("horario_atencion")).trim(),metodos_entrega:selectedMethods,modalidad_atencion:selectedMethods.includes("delivery")&&selectedMethods.includes("recogida")?"ambas":selectedMethods.includes("delivery")?"delivery":"recogida",estado:"pendiente",revision_motivo:null,revision_observaciones:null};
  const {error}=await db.from("negocios").update(payload).eq("id",shop.id).eq("propietario_id",user.id);
  if(error){notify("No se pudo reenviar la solicitud: "+error.message);btn.disabled=false;btn.textContent="Guardar y reenviar solicitud";return}
  notify("Solicitud corregida y reenviada. No hay periodo de espera.");await sellerPanel();
 };
 });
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
renderStandaloneSubpage("Solicitar tienda",'<form id="shopForm" class="form-grid"><label>Nombre del negocio<input name="nombre" required maxlength="100"></label><label>Descripción<textarea name="descripcion" maxlength="600"></textarea></label><label>Categoría<select name="categoria" required><option value="">Selecciona categoría</option>'+["Tecnología","Ropa y calzado","Hogar","Comida","Belleza","Artesanías","Hobbies y más","Otros"].map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>Departamento<select name="departamento" required>'+deps.map(x=>'<option '+(x==="Cabañas"?"selected":"disabled")+'>'+x+'</option>').join("")+'</select><small>Prueba piloto: Cabañas está habilitado por ahora.</small></label><label>Municipio<select name="municipio" required>'+towns.map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>Teléfono de contacto<input name="telefono" type="tel" required></label><label>Dirección escrita del local<input name="direccion_texto" maxlength="300" placeholder="Calle, avenida, local o punto de referencia" required></label><label>Horario de atención<textarea name="horario_atencion" maxlength="500" required placeholder="Ej. Lunes a sábado, 7:00 a. m. a 5:00 p. m."></textarea></label><fieldset class="delivery-method-choices"><legend>Métodos de entrega disponibles</legend><label><input type="checkbox" name="metodos" value="recogida" checked> Recogida en local</label><label><input type="checkbox" name="metodos" value="delivery" checked> Delivery</label><label><input type="checkbox" name="metodos" value="encomienda"> Envío por encomienda</label><small>El costo de encomienda lo indicarás al preparar cada pedido.</small></fieldset><label>Ubicación del negocio</label><div id="shopMap" style="height:240px;border-radius:12px;overflow:hidden"></div><button type="button" class="btn btn-outline" id="shopUseLocation">Usar mi ubicación actual</button><small id="shopLocationStatus">Toca el mapa para marcar el local o usa la ubicación actual. No se guardará una ubicación aproximada por defecto.</small><button class="btn btn-primary">Enviar solicitud</button></form>');
const getShopPoint=mountBusinessLocationPicker("shopMap","shopUseLocation","shopLocationStatus");
$("#shopForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);if(!f.getAll("metodos").length){notify("Selecciona al menos un método de entrega.");return}const point=getShopPoint();if(!point){notify("Marca la ubicación exacta del negocio en el mapa o usa tu ubicación actual.");return}const payload={propietario_id:user.id,nombre:f.get("nombre"),descripcion:f.get("descripcion"),categoria:f.get("categoria"),departamento:f.get("departamento"),municipio:f.get("municipio"),latitud:point.lat,longitud:point.lng,telefono:f.get("telefono"),direccion_texto:f.get("direccion_texto").trim(),horario_atencion:f.get("horario_atencion").trim(),modalidad_atencion:(f.getAll("metodos").includes("delivery")&&f.getAll("metodos").includes("recogida")?"ambas":f.getAll("metodos").includes("delivery")?"delivery":"recogida"),metodos_entrega:f.getAll("metodos"),estado:"pendiente"};const {error}=await db.from("negocios").insert(payload);if(error){notify("No se pudo enviar: "+error.message);return}notify("Solicitud enviada para revisión");renderStandaloneSubpage("Solicitud enviada",'<div class="account-info-panel"><b>Tu solicitud fue recibida.</b><p>Está pendiente de revisión. Podrás consultar el estado desde Mi perfil.</p><button type="button" class="btn btn-primary" id="shopRequestBack">Volver a Mi perfil</button></div>',screen=>screen.querySelector("#shopRequestBack")?.addEventListener("click",()=>showPage("account")))};
return}if(shop.estado==="aprobado"){activeWorkspace="vendedor";activeBusinessSection=allowedBusinessSection(activeBusinessSection);activeWorkspaceTab=activeBusinessSection;renderWorkspaceNav();persistWorkspaceState()}if(shop.estado!=="aprobado"){const statusLabels={pendiente:"Pendiente de revisión",requiere_correccion:"Necesita correcciones",rechazado:"Rechazo definitivo",suspendido:"Suspendida"};const statusText=statusLabels[String(shop.estado||"").toLowerCase()]||String(shop.estado||"En revisión");renderStandaloneSubpage("Solicitud de tienda",'<div class="rider-status-card shop-request-status"><div class="rider-status-icon">🏪</div><h3>'+esc(statusText)+'</h3><p>'+esc(shop.estado==="requiere_correccion"?"Revisa el motivo y las observaciones, corrige los datos y reenvía la solicitud. Puedes hacerlo de inmediato.":shop.estado==="rechazado"?"La solicitud fue rechazada definitivamente. Si consideras que existe un error, contacta con soporte.":"Tu solicitud está registrada. Administración revisará la información.")+'</p>'+(shop.revision_motivo?'<div class="rider-admin-note"><b>Motivo</b><p>'+esc(shop.revision_motivo)+'</p></div>':'')+(shop.revision_observaciones?'<div class="rider-admin-note"><b>Observaciones</b><p>'+esc(shop.revision_observaciones)+'</p></div>':'')+'<div class="account-info-panel"><b>'+esc(shop.nombre||"Tu negocio")+'</b><p>'+esc([shop.municipio,shop.departamento].filter(Boolean).join(", "))+'</p></div>'+(shop.estado==="requiere_correccion"?'<button type="button" class="btn btn-primary" id="editShopCorrection">Corregir y reenviar</button>':'')+'<button type="button" class="btn btn-outline" id="refreshShopRequest">Actualizar estado</button></div>',screen=>{screen.querySelector("#refreshShopRequest")?.addEventListener("click",()=>sellerPanel());screen.querySelector("#editShopCorrection")?.addEventListener("click",()=>editBusinessCorrection(shop))});return}showPage("business");return}

async function compressProductImage(file){return window.CercaSvSellerCatalog.compressProductImage(file)}
function productStoragePath(url){return window.CercaSvSellerCatalog.productStoragePath(url)}
async function cleanupUnreferencedProductImages(urls,excludeProductId=null,businessId=null){return window.CercaSvSellerCatalog.cleanupUnreferencedProductImages(db,urls,excludeProductId,businessId)}
async function productForm(shop,p={}){const render=window.CercaSvSellerCatalog.createProductForm({db,esc,modal,$,saleUnitOptions,unitStep,formatQuantity,notify,compressProductImage,cleanupUnreferencedProductImages,storeCache,load,activeWorkspace,renderBusinessPage});return render(shop,p)}
async function sellerAnalytics(shop,days=30,target=null){
 const loading='<div class="seller-analytics-loading">Calculando el rendimiento de tu tienda…</div>';
 if(target)target.innerHTML=loading;else modal("Rendimiento de tu tienda",loading,{fullScreen:true});
 const periodEnd=new Date();periodEnd.setHours(23,59,59,999);
 const periodStart=new Date(periodEnd);periodStart.setDate(periodStart.getDate()-days+1);periodStart.setHours(0,0,0,0);
 const previousEnd=new Date(periodStart.getTime()-1);
 const previousStart=new Date(previousEnd);previousStart.setDate(previousStart.getDate()-days+1);previousStart.setHours(0,0,0,0);
 const loadPeriod=async(start,end,includeDetails)=>{const rows=[],pageSize=1000;for(let offset=0;;offset+=pageSize){let query=db.from("pedidos").select(includeDetails?"id,estado,subtotal,creado_en,metodo_entrega,detalle_pedido(nombre_producto,cantidad,total_linea)":"id,estado,subtotal,creado_en,metodo_entrega").eq("negocio_id",shop.id).gte("creado_en",start.toISOString()).lte("creado_en",end.toISOString()).order("creado_en",{ascending:false}).range(offset,offset+pageSize-1);const result=await query;if(result.error)return{data:null,error:result.error};rows.push(...(result.data||[]));if(!result.data||result.data.length<pageSize)break}return{data:rows,error:null}};
 const [currentResult,previousResult]=await Promise.all([loadPeriod(periodStart,periodEnd,true),loadPeriod(previousStart,previousEnd,false)]);
 const {data,error}=currentResult;
 if(error){const message="No se pudo cargar el rendimiento: "+(error.message||"Error de conexión");notify(message);if(target){target.innerHTML='<p class="business-section-empty">'+esc(message)+'</p><button type="button" class="btn btn-outline" id="retrySellerAnalytics">Reintentar</button>';target.querySelector("#retrySellerAnalytics")?.addEventListener("click",()=>sellerAnalytics(shop,days,target))}else modal("Rendimiento no disponible",'<p>'+esc(message)+'</p>');return}
 if(previousResult.error)console.warn("Comparación del periodo anterior no disponible:",previousResult.error.message);
 const orders=data||[],previous=previousResult.data||[];
 const completedStates=["entregado","recogido","recibido_comprador"];
 const pendingStates=["recibido","aceptado","preparando","listo_recoger","en_camino","costo_acordado","despachado"];
 const delivered=orders.filter(o=>completedStates.includes(o.estado)),cancelled=orders.filter(o=>o.estado==="cancelado"),pending=orders.filter(o=>pendingStates.includes(o.estado));
 const other=orders.filter(o=>!completedStates.includes(o.estado)&&o.estado!=="cancelado"&&!pendingStates.includes(o.estado));
 const previousDelivered=previous.filter(o=>completedStates.includes(o.estado)),previousCancelled=previous.filter(o=>o.estado==="cancelado"),previousPending=previous.filter(o=>pendingStates.includes(o.estado));
 const countComparison=(now,before)=>previousResult.error?"Comparación no disponible":(now-before>0?"+"+(now-before):String(now-before))+" vs. periodo anterior";
 const sales=delivered.reduce((n,o)=>n+Number(o.subtotal||0),0),previousSales=previousDelivered.reduce((n,o)=>n+Number(o.subtotal||0),0);
 const average=delivered.length?sales/delivered.length:0,previousAverage=previousDelivered.length?previousSales/previousDelivered.length:0;
 const completedRate=orders.length?delivered.length/orders.length*100:0,cancelRate=orders.length?cancelled.length/orders.length*100:0;
 const delta=(now,before)=>before===0?(now===0?0:null):(now-before)/before*100;
 const trend=(now,before)=>{const d=delta(now,before);return d===null?"Sin periodo comparable":(d>0?"+":"")+d.toFixed(1)+"% vs. periodo anterior"};
 const products={};delivered.forEach(o=>(o.detalle_pedido||[]).forEach(d=>{const key=d.nombre_producto||"Producto";if(!products[key])products[key]={qty:0,total:0};products[key].qty+=Number(d.cantidad||0);products[key].total+=Number(d.total_linea||0)}));
 const productRows=Object.entries(products).sort((a,b)=>b[1].qty-a[1].qty),top=productRows.slice(0,5),least=productRows.length>5?productRows.slice(-5).reverse():[],productSalesTotal=productRows.reduce((sum,[,v])=>sum+v.total,0),maxProductQty=Math.max(1,...productRows.map(([,v])=>v.qty));
 const productRowHtml=(rows,ranked)=>rows.map(([name,v],i)=>{const share=productSalesTotal>0?v.total/productSalesTotal*100:0;return '<div class="seller-product-performance-row">'+(ranked?'<span class="seller-rank">'+(i+1)+'</span>':'')+'<div class="seller-product-performance-main"><div class="seller-product-performance-title"><b>'+esc(name)+'</b><span>'+v.qty+' uds. · '+money(v.total)+'</span></div><div class="seller-performance-track"><i style="width:'+Math.max(v.qty?2:0,Math.round(v.qty/maxProductQty*100))+'%"></i></div><small>'+share.toFixed(1)+'% del importe de productos vendidos</small></div></div>'}).join("");
 const dayKey=d=>{const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");return y+"-"+m+"-"+day};
 const daysMap={};
 for(let i=days-1;i>=0;i--){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-i);daysMap[dayKey(d)]={sales:0,orders:0}}
 delivered.forEach(o=>{const key=dayKey(new Date(o.creado_en));if(daysMap[key])daysMap[key].sales+=Number(o.subtotal||0)});
 orders.forEach(o=>{const key=dayKey(new Date(o.creado_en));if(daysMap[key])daysMap[key].orders++});
 const dayEntries=Object.entries(daysMap),peak=Math.max(1,...dayEntries.map(([,v])=>v.sales));
 const bestSalesDay=dayEntries.reduce((best,item)=>item[1].sales>best[1].sales?item:best,dayEntries[0]||["", {sales:0,orders:0}]);
 const busiestDay=dayEntries.reduce((best,item)=>item[1].orders>best[1].orders?item:best,dayEntries[0]||["", {sales:0,orders:0}]);
 const dayLabel=key=>key?new Date(key+"T12:00:00").toLocaleDateString("es-SV",{weekday:"long",day:"numeric",month:"short"}):"Sin datos";
 const insightsHtml=orders.length?'<div class="seller-performance-insights"><article><small>Mayor venta diaria</small><strong>'+ (bestSalesDay[1].sales?money(bestSalesDay[1].sales):"Sin ventas") +'</strong><span>'+ (bestSalesDay[1].sales?esc(dayLabel(bestSalesDay[0])):"Aún no hay ventas completadas") +'</span></article><article><small>Más pedidos registrados</small><strong>'+busiestDay[1].orders+'</strong><span>'+ (busiestDay[1].orders?esc(dayLabel(busiestDay[0])):"Sin pedidos") +'</span></article><article><small>Cancelaciones</small><strong>'+cancelRate.toFixed(1)+'%</strong><span>'+cancelled.length+' de '+orders.length+' pedidos registrados</span></article></div>':'<div class="empty-products"><p>Cuando registres actividad, aquí aparecerán señales para entender mejor el comportamiento de tu tienda.</p></div>';
 const initialGrouping=days<=7?"day":days<=30?"week":"month";
 const buildChart=grouping=>{
  const buckets={};
  dayEntries.forEach(([key,value])=>{
   const date=new Date(key+"T12:00:00");let bucketKey,label;
   if(grouping==="month"){bucketKey=key.slice(0,7);label=date.toLocaleDateString("es-SV",{month:"short",year:"2-digit"})}
   else if(grouping==="week"){const monday=new Date(date);monday.setDate(date.getDate()-((date.getDay()+6)%7));bucketKey=dayKey(monday);label=monday.toLocaleDateString("es-SV",{day:"2-digit",month:"short"})}
   else{bucketKey=key;label=date.toLocaleDateString("es-SV",{day:"2-digit",month:"short"})}
   if(!buckets[bucketKey])buckets[bucketKey]={sales:0,orders:0,label};
   buckets[bucketKey].sales+=value.sales;buckets[bucketKey].orders+=value.orders;
  });
  const values=Object.values(buckets),max=Math.max(1,...values.map(v=>v.sales));
  return values.map(v=>'<div class="seller-chart-col" title="'+esc(v.label)+' · '+money(v.sales)+' · '+v.orders+' pedido(s)"><div class="seller-chart-bar" style="height:'+Math.max(v.sales?4:0,Math.round(v.sales/max*100))+'%"></div><small>'+esc(v.label)+'</small></div>').join("");
 };
 let chartGrouping=initialGrouping,chart=buildChart(chartGrouping);
 const statusRows=[["Completados",delivered.length,"delivered"],["En proceso",pending.length,"pending"],["Cancelados",cancelled.length,"cancelled"],...(other.length?[["Otros estados",other.length,"pending"]]:[])];
 const deliveryMethodLabel=value=>({recogida:"Recogida en local",delivery:"Delivery",encomienda:"Encomienda"}[value]||"Sin clasificar");
 const deliveryMethods=["recogida","delivery","encomienda"];
 const methodRows=deliveryMethods.map(method=>({method,label:deliveryMethodLabel(method),orders:orders.filter(o=>o.metodo_entrega===method)}));
 const unclassified=orders.filter(o=>!deliveryMethods.includes(o.metodo_entrega));
 if(unclassified.length)methodRows.push({method:"otros",label:"Sin clasificar",orders:unclassified});
 const statusTotal=Math.max(1,orders.length);
 const methodHtml=methodRows.map(row=>{
  const total=row.orders.length,done=row.orders.filter(o=>completedStates.includes(o.estado)).length,cancel=row.orders.filter(o=>o.estado==="cancelado").length,active=row.orders.filter(o=>pendingStates.includes(o.estado)).length;
  return '<article class="seller-method-card"><div class="seller-method-heading"><b>'+esc(row.label)+'</b><strong>'+total+' pedido'+(total===1?"":"s")+'</strong></div><div class="seller-method-metrics"><span><b>'+done+'</b>Completados</span><span><b>'+active+'</b>En proceso</span><span><b>'+cancel+'</b>Cancelados</span></div><div class="seller-performance-track"><i style="width:'+Math.round(total/statusTotal*100)+'%"></i></div><small>'+Math.round(total/statusTotal*100)+'% de los pedidos del periodo</small></article>';
 }).join("");
 const orderStateLabels={recibido:"Nuevo",aceptado:"Confirmado",preparando:"Preparando",listo_recoger:"Listo para recoger",en_camino:"En reparto",costo_acordado:"Costo acordado",despachado:"Despachado",entregado:"Entregado",recogido:"Retirado",recibido_comprador:"Recibido por comprador",cancelado:"Cancelado"};
 const stateOrder=["recibido","aceptado","preparando","listo_recoger","en_camino","costo_acordado","despachado"];
 const pendingStateRows=stateOrder.map(state=>({state,label:orderStateLabels[state],count:orders.filter(o=>o.estado===state).length})).filter(row=>row.count>0);
 const unknownPendingStates=orders.filter(o=>!completedStates.includes(o.estado)&&o.estado!=="cancelado"&&!pendingStates.includes(o.estado));
 const pendingStateHtml=pendingStateRows.length?pendingStateRows.map(row=>{
  const previousCount=previous.filter(o=>o.estado===row.state).length;
  const comparisonLabel=previousResult.error?"Comparación no disponible":(row.count-previousCount>0?"+"+(row.count-previousCount):String(row.count-previousCount))+" vs. periodo anterior";
  const comparisonClass=previousResult.error?"is-neutral":row.count>previousCount?"is-up":row.count<previousCount?"is-down":"is-neutral";
  return '<div class="seller-backlog-row"><div><b>'+esc(row.label)+'</b><span>'+row.count+' pedido'+(row.count===1?"":"s")+'</span></div><div class="seller-performance-track"><i style="width:'+Math.round(row.count/Math.max(1,pending.length)*100)+'%"></i></div><small>'+Math.round(row.count/Math.max(1,pending.length)*100)+'% de los pedidos en proceso · <em class="'+comparisonClass+'">'+comparisonLabel+'</em></small></div>';
 }).join(""):'<p class="seller-backlog-empty">No hay pedidos pendientes en este periodo.</p>';
 const unknownStateNote=unknownPendingStates.length?'<p class="seller-backlog-note">'+unknownPendingStates.length+' pedido(s) tienen un estado no clasificado. Revisa su detalle en Pedidos.</p>':"";
 const statusHtml=statusRows.map(([name,count,kind])=>'<div class="seller-performance-status"><div><span>'+name+'</span><b>'+count+'</b></div><div class="seller-performance-track"><i class="'+kind+'" style="width:'+Math.round(count/statusTotal*100)+'%"></i></div></div>').join("");
 const label=days+" días",comparison=previousResult.error?"Comparación anterior no disponible":trend(sales,previousSales);
 const body='<div class="seller-analytics"><div class="seller-analytics-head"><div><b>'+esc(shop.nombre)+'</b><p>Actividad de los últimos '+label+'</p></div><select id="sellerStatsRange" aria-label="Periodo de rendimiento"><option value="7" '+(days===7?"selected":"")+'>7 días</option><option value="30" '+(days===30?"selected":"")+'>30 días</option><option value="90" '+(days===90?"selected":"")+'>90 días</option></select></div><section class="seller-performance-highlight"><div><small>Ventas completadas</small><strong>'+money(sales)+'</strong><span>'+comparison+'</span></div><div class="seller-performance-highlight-icon">↗</div></section><div class="seller-stats-grid"><article><small>Pedidos completados</small><strong>'+delivered.length+'</strong><span>'+trend(delivered.length,previousDelivered.length)+'</span></article><article><small>Pedidos en proceso</small><strong>'+pending.length+'</strong><span>'+countComparison(pending.length,previousPending.length)+'</span></article><article><small>Ticket promedio</small><strong>'+money(average)+'</strong><span>'+trend(average,previousAverage)+'</span></article><article><small>Pedidos cancelados</small><strong>'+cancelled.length+'</strong><span>'+cancelRate.toFixed(1)+'% · '+countComparison(cancelled.length,previousCancelled.length)+'</span></article></div><section class="seller-stats-section"><div class="seller-performance-section-head"><div><h3>Actividad comercial</h3><p>Ventas de pedidos completados agrupadas por fecha de registro, no por fecha de entrega.</p></div><label class="seller-performance-grouping">Agrupar por<select id="sellerChartGrouping"><option value="day" '+(chartGrouping==="day"?"selected":"")+'>Día</option><option value="week" '+(chartGrouping==="week"?"selected":"")+'>Semana</option><option value="month" '+(chartGrouping==="month"?"selected":"")+'>Mes</option></select></label></div><div class="seller-chart" id="sellerPerformanceChart">'+chart+'</div></section><section class="seller-stats-section"><h3>Estado de los pedidos</h3><p>Estado actual de los pedidos creados en el periodo. Las comparaciones de volumen usan el periodo anterior equivalente y no representan cambios históricos de estado.</p><div class="seller-performance-status-list">'+statusHtml+'</div><div class="seller-performance-rate"><span>Entregados sobre pedidos registrados</span><strong>'+completedRate.toFixed(1)+'%</strong></div></section><section class="seller-stats-section"><h3>Pedidos que requieren atención</h3><p>Vista del estado actual de los pedidos registrados en cada periodo. La comparación indica la diferencia en cantidad frente al periodo anterior equivalente, no mide tiempos ni retrasos.</p><div class="seller-backlog-list">'+pendingStateHtml+'</div>'+unknownStateNote+'</section><section class="seller-stats-section"><h3>Resultados por método de entrega</h3><p>Compara cuántos pedidos se registraron por modalidad y su estado actual o final. No representa una tasa de conversión ni tiempos de entrega.</p><div class="seller-method-grid">'+methodHtml+'</div></section><section class="seller-stats-section"><h3>Lectura rápida del negocio</h3><p>Indicadores descriptivos del periodo para detectar días de mayor actividad y revisar cancelaciones.</p>'+insightsHtml+'</section><section class="seller-stats-section"><h3>Rendimiento de productos</h3><p>Unidades y participación en el importe de productos incluidos en pedidos completados. No representa ganancias ni margen.</p>'+(top.length?'<div class="seller-product-performance-list">'+productRowHtml(top,true)+'</div>'+(least.length?'<div class="seller-product-low-movement"><h4>Menor movimiento</h4><p>Entre los productos que sí aparecen en pedidos completados durante este periodo.</p><div class="seller-product-performance-list">'+productRowHtml(least,false)+'</div></div>':''):'<div class="empty-products"><p>Aún no hay pedidos completados en este periodo.</p></div>')+'</section><p class="seller-stats-foot">Este panel analiza exclusivamente la actividad comercial registrada en CercaSV. No calcula compras, costos, inventario ni ganancias; esos datos se gestionan en sus respectivos apartados.</p><button class="btn btn-outline" id="backSellerPanel">Volver al panel de tienda</button></div>';
 if(target){target.innerHTML=body;target.querySelector("#backSellerPanel")?.remove()}
 else modal("Rendimiento de tu tienda",body,{fullScreen:true});
 const scope=target||document;
 scope.querySelector("#sellerStatsRange")?.addEventListener("change",e=>sellerAnalytics(shop,Number(e.target.value),target));
 scope.querySelector("#sellerChartGrouping")?.addEventListener("change",e=>{chartGrouping=e.target.value;const host=scope.querySelector("#sellerPerformanceChart");if(host)host.innerHTML=buildChart(chartGrouping)});
 scope.querySelector("#backSellerPanel")?.addEventListener("click",()=>sellerPanel());
}
async function sellerOrders(shop,options={}){return window.CercaSvSellerOrders.create({db,modal,notify,$,esc,money,formatQuantity,renderOrderRouteEstimate}).sellerOrders(shop,options)}

const searchInput=$("#searchInput"),clearSearchButton=$("#clearSearch");function syncSearchClear(){if(clearSearchButton)clearSearchButton.hidden=!String(searchInput?.value||"").length}if(searchInput){searchInput.addEventListener("input",()=>{syncSearchClear();scheduleCatalogFilter()});syncSearchClear()}if(clearSearchButton)clearSearchButton.addEventListener("click",()=>{if(!searchInput)return;searchInput.value="";syncSearchClear();searchInput.focus();filter();loadFeaturedStores()});
$("#cartBtn")?.addEventListener("click",cartModal);$("#loginBtn")?.addEventListener("click",()=>user?accountMenu():authModal());$("#sellerHeroBtn")?.addEventListener("click",()=>user?workspaceSelector():authModal("registro"));$("#sellerInfoBtn")?.addEventListener("click",()=>user?workspaceSelector():authModal("registro"));$("#quickSell")?.addEventListener("click",()=>user?workspaceSelector():authModal("registro"));$("#bottomHome")?.addEventListener("click",()=>showPage("home"));$("#bottomAccount")?.addEventListener("click",()=>user?showPage("account"):authModal());$("#bottomFavorites")?.addEventListener("click",()=>showPage("favorites"));$("#bottomBusiness")?.addEventListener("click",()=>user&&hasRole("vendedor")?showPage("business"):notify("El apartado Negocio requiere el rol vendedor."));$("#bottomAdmin")?.addEventListener("click",()=>user&&hasRole("admin")?adminPanel():notify("Acceso exclusivo de administrador."));$("#locationBtn")?.addEventListener("click",locationModal);$("#notificationBtn")?.addEventListener("click",notificationModal);saveCart();handlePasswordRecovery().catch(error=>{console.error("Password recovery initialization:",error);notify("No se pudo verificar el enlace de recuperación.")});db.auth.onAuthStateChange((_event,session)=>{const nextUser=session?.user||null;if((user?.id||null)!==(nextUser?.id||null))workspaceRestorePending=true;if(user?.id&&user.id!==nextUser?.id)stopBuyerOrdersRealtime();user=nextUser;profile=null;profileLoaded=!nextUser;authRefreshVersion++;updateNav();const expectedUserId=nextUser?.id||null;setTimeout(()=>{if((user?.id||null)!==expectedUserId)return;if(expectedUserId)refreshAuth().catch(error=>console.error('Deferred auth refresh:',error));else watchNotifications()},0)});Promise.all([refreshAuth(),load()]).then(()=>{const failure=$("#appFailure");if(failure&&failure.textContent.startsWith("CercaSV está tardando en iniciar.")){failure.textContent="";failure.style.display="none"}}).catch(error=>{console.error("App initialization:",error);document.body.classList.remove("workspace-booting");const failure=$("#appFailure");if(failure){failure.textContent="CercaSV no pudo completar el inicio. Comprueba tu conexión y recarga la página.";failure.style.display="block"}notify("No se pudo iniciar CercaSV. Recarga e intenta nuevamente.")});

window.addEventListener("pagehide",()=>persistWorkspaceState());
function favoritesModal(){showPage("favorites")}
function ordersModal(){showPage("orders")}
function locationModal(){
 const deps=["Ahuachapán","Santa Ana","Sonsonate","Chalatenango","La Libertad","San Salvador","Cuscatlán","La Paz","San Vicente","Usulután","San Miguel","Morazán","La Unión","Cabañas"];
 const municipalitiesByDepartment={"Cabañas":["Cinquera","Dolores","Guacotecti","Ilobasco","Jutiapa","San Isidro","Sensuntepeque","Tejutepeque","Victoria"]};
 const saved=readStoredJSON("cercasv_location",{departamento:"Cabañas",municipio:"Ilobasco"});
 const department=municipalitiesByDepartment[saved.departamento]?saved.departamento:"Cabañas";
 const municipalities=municipalitiesByDepartment[department];
 const municipality=municipalities.includes(saved.municipio)?saved.municipio:"Ilobasco";
 const gpsSaved=saved.mode==="gps"&&saved.latitud!=null&&saved.longitud!=null;
 const options=deps.map(d=>'<option value="'+esc(d)+'" '+(d===department?"selected":"")+' '+(d==="Cabañas"?"":"disabled")+'>'+esc(d)+(d==="Cabañas"?" · Zona piloto":" · Próximamente")+'</option>').join("");
 const municipalityOptions=municipalities.map(m=>'<option value="'+esc(m)+'" '+(m===municipality?"selected":"")+'>'+esc(m)+'</option>').join("");
 modal("Ubicación de compra",'<form id="locationForm" class="form-grid location-picker-form"><section class="location-current-card"><span class="location-current-icon"><svg class="cs-icon"><use href="#cs-pin"/></svg></span><div><small>Tu zona de compra</small><strong id="locationCurrentSummary">'+esc(municipality)+', '+esc(department)+'</strong><span>Zona disponible en el piloto CercaSV</span></div></section><div class="location-form-heading"><b>Configura tu ubicación</b><p>Selecciona el departamento y el municipio donde quieres encontrar negocios y productos.</p></div><div class="location-fields-grid"><label>Departamento<select name="departamento" id="locationDepartment" required>'+options+'</select></label><label class="location-municipality-field">Municipio<select name="municipio" id="locationMunicipality" required>'+municipalityOptions+'</select></label></div><div class="location-future-note"><span class="location-future-mark">+</span><div><b>Más lugares próximamente</b><p>El piloto está habilitado en Cabañas. Puedes seleccionar cualquiera de los nueve municipios de Cabañas; la disponibilidad de negocios depende de cada zona.</p></div></div><section class="location-gps-panel"><div class="location-gps-heading"><b>Usar ubicación del dispositivo</b><p>El GPS ayuda a ordenar los negocios cercanos dentro de la zona seleccionada.</p></div><button type="button" class="btn btn-outline" id="useCurrentLocation"><svg class="cs-icon"><use href="#cs-pin"/></svg> Usar mi ubicación actual</button><label class="location-gps-confirm"><input type="checkbox" id="confirmCabanasGps" '+(gpsSaved?"checked":"")+'> Confirmo que estoy dentro de Cabañas.</label><small id="locationGpsStatus" role="status" aria-live="polite">El GPS no amplía la cobertura ni guarda tu ubicación en el perfil.</small></section><button class="btn btn-primary location-save-button" type="submit">Guardar ubicación</button></form>');
 const form=$("#locationForm");
 const departmentSelect=$("#locationDepartment"),municipalitySelect=$("#locationMunicipality");
 // Sincroniza el selector con el catálogo territorial administrado en Supabase.
 (async()=>{
  const [territoryResult,coverageResult]=await Promise.all([
   db.from("territorios").select("id,parent_id,tipo,nombre,activo,orden").eq("activo",true).order("orden").order("nombre"),
   db.from("negocios_cobertura").select("territorio_id").eq("estado","activa")
  ]);
  if(territoryResult.error){console.warn("Territorios de ubicación:",territoryResult.error);return}
  const rows=territoryResult.data||[],departments=rows.filter(x=>x.tipo==="departamento"),municipalityRows=rows.filter(x=>x.tipo==="municipio");
  if(!departments.length)return;
  Object.keys(municipalitiesByDepartment).forEach(key=>delete municipalitiesByDepartment[key]);
  departments.forEach(d=>municipalitiesByDepartment[d.nombre]=municipalityRows.filter(m=>String(m.parent_id)===String(d.id)).map(m=>m.nombre));
  const available=new Set((coverageResult.data||[]).map(x=>String(x.territorio_id)));
  const activeByName=new Map(municipalityRows.map(m=>[m.nombre,available.has(String(m.id))]));
  departmentSelect.innerHTML=departments.map(d=>'<option value="'+esc(d.nombre)+'">'+esc(d.nombre)+'</option>').join("");
  const preferred=departments.some(d=>d.nombre===department)?department:departments[0].nombre;
  departmentSelect.value=preferred;
  const renderMunicipalities=selected=>{
   const list=municipalityRows.filter(m=>String(m.parent_id)===String(departments.find(d=>d.nombre===selected)?.id));
   municipalitySelect.innerHTML=list.map(m=>'<option value="'+esc(m.nombre)+'">'+esc(m.nombre)+(coverageResult.error?" · Disponibilidad por confirmar":activeByName.get(m.nombre)?" · Negocios con cobertura":" · Sin cobertura activa")+'</option>').join("");
   municipalitySelect.disabled=!list.length;
   const preferredMunicipality=list.some(m=>m.nombre===municipality)?municipality:(list[0]?.nombre||"");
   if(preferredMunicipality)municipalitySelect.value=preferredMunicipality;
  };
  renderMunicipalities(preferred);updateLocationSummary();
 })();
 const updateLocationSummary=()=>{const d=departmentSelect?.value||"Cabañas",m=municipalitySelect?.value||"Ilobasco";const summary=$("#locationCurrentSummary");if(summary)summary.textContent=m+", "+d};
 departmentSelect?.addEventListener("change",()=>{const available=municipalitiesByDepartment[departmentSelect.value]||[];municipalitySelect.innerHTML=available.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join("");if(!available.length){municipalitySelect.disabled=true;municipalitySelect.innerHTML='<option value="">Próximamente</option>'}else municipalitySelect.disabled=false;updateLocationSummary()});
 municipalitySelect?.addEventListener("change",updateLocationSummary);
 $("#useCurrentLocation")?.addEventListener("click",()=>{
  const status=$("#locationGpsStatus"),button=$("#useCurrentLocation"),confirmGps=$("#confirmCabanasGps");
  if(!confirmGps?.checked){if(status)status.textContent="Confirma primero que estás dentro de Cabañas para usar el GPS en esta zona piloto.";return}
  if(!navigator.geolocation){if(status)status.textContent="Este navegador no permite compartir ubicación.";return}
  if(button){button.disabled=true;button.textContent="Obteniendo ubicación…"}
  if(status)status.textContent="Esperando permiso de ubicación…";
  navigator.geolocation.getCurrentPosition(position=>{
   const selectedDepartment=String(departmentSelect?.value||"Cabañas"),selectedMunicipality=String(municipalitySelect?.value||"Ilobasco");
   const next={departamento:selectedDepartment,municipio:selectedMunicipality,latitud:position.coords.latitude,longitud:position.coords.longitude,mode:"gps"};
   saveStoredJSON("cercasv_location",next);catalogLocation={departamento:selectedDepartment,municipio:selectedMunicipality};startBuyerLocationTracking();
   $("#modal")?.remove();document.body.classList.remove("modal-open");loadFeaturedStores({force:true});loadMoreCatalogReset();notify("Ubicación activada. Mostrando negocios de "+selectedMunicipality+" por cercanía.");
  },error=>{
   if(button){button.disabled=false;button.innerHTML='<svg class="cs-icon"><use href="#cs-pin"/></svg> Usar mi ubicación actual'}
   if(status)status.textContent=error.code===1?"No diste permiso. Puedes guardar el municipio manualmente.":"No pudimos obtener tu ubicación. Comprueba el GPS e inténtalo de nuevo.";
  },{enableHighAccuracy:false,timeout:12000,maximumAge:300000});
 });
 if(form)form.onsubmit=e=>{
  e.preventDefault();const f=new FormData(form),selectedDepartment=String(f.get("departamento")||"Cabañas"),selectedMunicipality=String(f.get("municipio")||"").trim();
  if(!municipalitiesByDepartment[selectedDepartment]?.includes(selectedMunicipality)){notify("Selecciona un municipio disponible.");return}
  const next={departamento:selectedDepartment,municipio:selectedMunicipality,mode:"manual"};
  saveStoredJSON("cercasv_location",next);catalogLocation={departamento:selectedDepartment,municipio:selectedMunicipality};
  $("#modal")?.remove();document.body.classList.remove("modal-open");loadFeaturedStores({force:true});loadMoreCatalogReset();notify("Ubicación actualizada: "+selectedMunicipality);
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
 modal("Avisos y notificaciones",'<div class="notification-modal-layout"><section class="notification-modal-intro"><b>Tu actividad en CercaSV</b><p>Aquí encontrarás las actualizaciones de tus pedidos y avisos importantes.</p></section><div class="profile-notifications"><div id="notificationList"><p class="admin-empty">Cargando notificaciones…</p></div></div></div>',{fullScreen:false});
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
function showPage(page){if(page==="home"&&activeWorkspace==="comprador")startBuyerLocationTracking();else stopBuyerLocationTracking();document.body.classList.remove("admin-workspace-mode");const main=$("main.wrap");if(!main)return;let screen=$("#pageScreen");if(!screen){screen=document.createElement("section");screen.id="pageScreen";screen.className="page-screen";main.appendChild(screen)}const home=[...main.children].filter(x=>x!==screen);home.forEach(x=>x.hidden=page!=="home");screen.hidden=page==="home";if(page==="account"&&!user){document.body.classList.add("profile-mode","account-page-mode");document.querySelectorAll(".search,.quick-links").forEach(x=>x.hidden=true);document.querySelectorAll(".bottom-tab").forEach(x=>x.classList.remove("active"));activeWorkspaceTab="cuenta";screen.innerHTML='<div class="profile-page-toolbar"><button type="button" class="btn btn-outline" id="profileBackHome">← Volver al inicio</button><span>Mi cuenta</span></div><section class="guest-account-hero"><div class="page-icon">♙</div><span class="eyebrow">TU PERFIL EN CERCASV</span><h1>Compra y sigue tus pedidos desde una sola cuenta.</h1><p>Inicia sesión para consultar tus compras, guardar favoritos y administrar tus direcciones. Si aún no tienes cuenta, puedes crearla gratis.</p><div class="guest-account-actions"><button type="button" class="btn btn-primary" id="guestLogin">Iniciar sesión</button><button type="button" class="btn btn-outline" id="guestRegister">Crear cuenta</button></div></section>';document.querySelector('[data-workspace-tab="cuenta"]')?.classList.add("active");$("#guestLogin")?.addEventListener("click",()=>authModal("login"));$("#guestRegister")?.addEventListener("click",()=>authModal("registro"));$("#profileBackHome")?.addEventListener("click",()=>showPage("home"));return}const profileMode=["account","business","orders","favorites"].includes(page);document.body.classList.toggle("profile-mode",profileMode);document.body.classList.toggle("account-page-mode",["account","orders"].includes(page));document.body.classList.toggle("orders-page-mode",page==="orders");[".search",".quick-links"].forEach(sel=>document.querySelector(sel)?.toggleAttribute("hidden",profileMode));document.querySelectorAll(".bottom-tab").forEach(x=>x.classList.remove("active"));const tabKey=({home:"inicio",orders:"pedidos",favorites:"cuenta",account:"cuenta",business:"resumen",courier:"trabajo"}[page]);if(tabKey&&activeWorkspace==="comprador"&&["inicio","pedidos","cuenta"].includes(tabKey))activeWorkspaceTab=tabKey;if(tabKey&&activeWorkspace==="repartidor"&&["trabajo","cuenta"].includes(tabKey))activeWorkspaceTab=tabKey;if(tabKey)persistWorkspaceState();const active=tabKey?document.querySelector('[data-workspace-tab="'+tabKey+'"]'):$("#bottom"+({home:"Home",favorites:"Favorites",account:"Account",business:"Business"}[page]));active?.classList.add("active");if(page==="home")return;if(page==="orders"){buyerOrdersPage();return}if(page==="account"&&activeWorkspace==="repartidor"){const name=profile?.nombre_completo||user?.user_metadata?.nombre_completo||"Repartidor CercaSV",verified=user?.email_confirmed_at||user?.confirmed_at;screen.innerHTML='<div class="profile-page-toolbar rider-account-toolbar"><button type="button" class="btn btn-outline" id="riderAccountBack">← Mis repartos</button><span>Cuenta de Rider</span></div><section class="rider-account-hero"><div class="rider-account-avatar">🚚</div><div class="rider-account-identity"><span class="eyebrow">ESPACIO DE REPARTIDOR</span><h1>'+esc(name)+'</h1><p>'+esc(user?.email||"") +'</p><small class="profile-verification">'+(verified?"✓ Cuenta verificada":"● Cuenta activa")+'</small></div></section><section class="rider-account-section"><h2>Tu cuenta</h2><button type="button" class="rider-account-action" id="riderAccountEdit"><span>♙</span><div><b>Datos personales</b><small>Actualiza tu nombre, teléfono y datos de contacto.</small></div><i>›</i></button></section><section class="rider-account-section"><h2>Tu espacio de trabajo</h2><button type="button" class="rider-account-action" id="riderAccountDeliveries"><span>🚚</span><div><b>Mis repartos</b><small>Consulta entregas asignadas y actualiza su estado.</small></div><i>›</i></button><button type="button" class="rider-account-action" id="riderAccountSpaces"><span>▦</span><div><b>Cambiar de espacio</b><small>Accede a los demás espacios autorizados.</small></div><i>›</i></button></section><section class="rider-account-section"><h2>Seguridad</h2><button type="button" class="rider-account-action" id="riderAccountSecurity"><span>✓</span><div><b>Contraseña y acceso</b><small>Solicita un enlace para restablecer tu contraseña.</small></div><i>›</i></button></section><button type="button" class="btn btn-outline profile-logout" id="riderAccountSignOut">⇥ Cerrar sesión</button>';$("#riderAccountBack")?.addEventListener("click",()=>courierPanel());$("#riderAccountEdit")?.addEventListener("click",profilePanel);$("#riderAccountDeliveries")?.addEventListener("click",()=>courierPanel());$("#riderAccountSpaces")?.addEventListener("click",workspaceSelector);$("#riderAccountSecurity")?.addEventListener("click",()=>renderProfileSubpage("Seguridad",'<div class="account-info-panel"><b>Protege el acceso a tu cuenta</b><p>Solicita un enlace seguro para restablecer la contraseña asociada a tu correo.</p><button class="btn btn-primary" id="riderSecurityRecover">Enviar enlace de recuperación</button></div>',sub=>sub.querySelector("#riderSecurityRecover")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;button.textContent="Enviando…";try{const {error}=await db.auth.resetPasswordForEmail(user.email,{redirectTo:window.location.origin});if(error)throw error;button.textContent="Solicitud enviada";notify("Si tu correo está registrado, recibirás el enlace de recuperación.")}catch(error){notify("No se pudo enviar el enlace: "+(error?.message||"Error de conexión"));button.disabled=false;button.textContent="Enviar enlace de recuperación"}})));$("#riderAccountSignOut")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;await stopCourierPresence();const {error}=await db.auth.signOut();if(error){notify(error.message);button.disabled=false;return}user=null;profile=null;activeWorkspace="comprador";activeWorkspaceTab="inicio";updateNav();showPage("home");persistWorkspaceState();notify("Sesión cerrada")});return}if(page==="account"){const name=profile?.nombre_completo||user?.user_metadata?.nombre_completo||"Cliente CercaSV",verified=user?.email_confirmed_at||user?.confirmed_at;screen.innerHTML='<section class="profile-hero"><div class="profile-hero-title"><span>Mi perfil</span><small>Administra tus datos y preferencias de cuenta</small></div><div class="profile-card"><div class="profile-avatar" id="profileAvatar">'+(user?.user_metadata?.avatar_url?'<img src="'+esc(user.user_metadata.avatar_url)+'" alt="Foto de perfil">':esc((name.trim()[0]||"C").toUpperCase()))+'<button id="profileCamera" aria-label="Cambiar foto"><svg class="cs-icon"><use href="#cs-user"/></svg></button></div><div class="profile-main"><strong>'+esc(name)+'</strong><span>'+esc(user?.email||"")+'</span><small class="profile-verification">'+(verified?'✓ Correo verificado':'● Cuenta activa')+'</small><small class="profile-phone">'+(user?.user_metadata?.telefono?'Tel. '+esc(user.user_metadata.telefono):"Agrega un teléfono de contacto")+'</small></div><button class="btn btn-outline profile-edit" id="pageEditProfile">Editar datos</button></div><button type="button" id="pageWorkspaces" class="profile-space-switch"><span aria-hidden="true">⇄</span><b>Cambiar de espacio</b><small>Comprador · Mi negocio · Repartidor</small><i aria-hidden="true">›</i></button></section><div class="profile-dashboard-grid"><section class="profile-section profile-action-section"><h2><span>♡</span> Tu actividad</h2><button type="button" id="pageFavs" class="profile-action-card"><span class="profile-action-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.4 8.7c0 5-8.4 10-8.4 10s-8.4-5-8.4-10A4.5 4.5 0 0 1 12 6.4a4.5 4.5 0 0 1 8.4 2.3Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="profile-action-copy"><b>Mis favoritos</b><small>Productos que guardaste</small></span><i aria-hidden="true">›</i></button></section><section class="profile-section profile-action-section"><h2><span>⌖</span> Entrega</h2><button type="button" id="pageAddresses" class="profile-action-card"><span class="profile-action-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="10" r="2.3" stroke="currentColor" stroke-width="1.8"/></svg></span><span class="profile-action-copy"><b>Mis direcciones</b><small>Administra tus lugares de entrega</small></span><i aria-hidden="true">›</i></button></section><section class="profile-section profile-action-section"><h2><span>♧</span> Preferencias</h2><button type="button" id="pageNotificationPrefs" class="profile-action-card"><span class="profile-action-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="profile-action-copy"><b>Preferencias de avisos</b><small>Elige qué actualizaciones recibir</small></span><i aria-hidden="true">›</i></button></section><section class="profile-section profile-action-section"><h2><span>✓</span> Seguridad</h2><button type="button" id="pageSecurity" class="profile-action-card"><span class="profile-action-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><span class="profile-action-copy"><b>Contraseña y seguridad</b><small>Protege el acceso a tu cuenta</small></span><i aria-hidden="true">›</i></button></section></div><button class="btn btn-outline profile-logout" id="pageSignOut">Cerrar sesión</button>';const bind=(id,fn)=>{const el=$("#"+id);if(el)el.onclick=fn};bind("pageWorkspaces",workspaceSelector);bind("pageEditProfile",profilePanel);bind("pageFavs",()=>showPage("favorites"));bind("pageAddresses",addressPanel);bind("pageNotificationPrefs",notificationPreferencesModal);bind("pageSecurity",()=>renderProfileSubpage("Seguridad",'<div class="account-info-panel"><b>Protege el acceso a tu cuenta</b><p>Solicita un enlace seguro para restablecer la contraseña asociada a tu correo.</p><button class="btn btn-primary" id="securityRecover">Enviar enlace de recuperación</button></div>',screen=>{screen.querySelector("#securityRecover")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;button.textContent="Enviando…";try{const {error}=await db.auth.resetPasswordForEmail(user.email,{redirectTo:window.location.origin});if(error)throw error;button.textContent="Solicitud enviada";notify("Si tu correo está registrado, recibirás el enlace de recuperación.")}catch(error){notify("No se pudo enviar el enlace: "+(error?.message||"Error de conexión"));button.disabled=false;button.textContent="Enviar enlace de recuperación"}})}));bind("profileCamera",profilePhotoPanel);bind("pageSignOut",()=>renderProfileSubpage("Cerrar sesión",'<div class="account-info-panel"><b>¿Quieres cerrar tu sesión?</b><p>Se cerrará el acceso de esta cuenta en este dispositivo.</p><div class="profile-signout-actions"><button type="button" class="btn btn-outline" id="cancelSignOut">Cancelar</button><button type="button" class="btn btn-primary" id="confirmSignOut">Cerrar sesión</button></div></div>',screen=>{screen.querySelector("#cancelSignOut")?.addEventListener("click",()=>showPage("account"));screen.querySelector("#confirmSignOut")?.addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;button.textContent="Cerrando…";await stopCourierPresence();const {error}=await db.auth.signOut();if(error){notify(error.message);button.disabled=false;button.textContent="Cerrar sesión";return}user=null;profile=null;updateNav();showPage("home");notify("Sesión cerrada")})}));return}if(page==="favorites"){loadFavoritesPage(screen);return}if(page==="business"){screen.innerHTML='<div id="businessContent" class="business-dashboard"><p>Consultando tu negocio…</p></div>';renderBusinessPage(screen);return}}

function mountBusinessLocationPicker(mapId,buttonId,statusId,initialLat=null,initialLon=null){
 const valid=initialLat!=null&&initialLon!=null&&Number.isFinite(Number(initialLat))&&Number.isFinite(Number(initialLon))&&Math.abs(Number(initialLat))<=90&&Math.abs(Number(initialLon))<=180;
 const fallback={lat:13.8417,lng:-88.936};let marker=null,map=null;
 const status=document.getElementById(statusId),button=document.getElementById(buttonId);
 const setPoint=(lat,lng,zoom=17)=>{if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||!map||!window.L)return;if(marker)marker.setLatLng([lat,lng]);else marker=L.marker([lat,lng],{draggable:true}).addTo(map);map.setView([lat,lng],zoom);if(status)status.textContent="Ubicación seleccionada. Puedes arrastrar el marcador para ajustarla."};
 const host=document.getElementById(mapId);
 if(host&&window.L){map=L.map(host).setView(valid?[Number(initialLat),Number(initialLon)]:[fallback.lat,fallback.lng],valid?16:12);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(map);if(valid)setPoint(Number(initialLat),Number(initialLon),16);map.on("click",event=>setPoint(event.latlng.lat,event.latlng.lng));setTimeout(()=>map.invalidateSize(),200)}
 else if(status)status.textContent="No se pudo cargar el mapa. Comprueba tu conexión e inténtalo de nuevo.";
 button?.addEventListener("click",()=>{if(!navigator.geolocation){if(status)status.textContent="Este dispositivo no permite obtener la ubicación.";return}button.disabled=true;button.textContent="Obteniendo ubicación…";if(status)status.textContent="Permite el acceso a la ubicación del negocio.";navigator.geolocation.getCurrentPosition(position=>{setPoint(position.coords.latitude,position.coords.longitude);button.disabled=false;button.textContent="Usar mi ubicación actual"},error=>{button.disabled=false;button.textContent="Usar mi ubicación actual";if(status)status.textContent=error.code===1?"No diste permiso. Puedes marcar el local manualmente en el mapa.":"No pudimos obtener la ubicación. Marca el local manualmente en el mapa."},{enableHighAccuracy:true,timeout:15000,maximumAge:60000})});
 return ()=>marker?marker.getLatLng():null;
}
function editBusinessStore(shop,screen){
 const logo=shop.logo_url||"",cover=shop.portada_url||"";
 modal("Personalizar mi tienda",'<form id="businessBrandForm" class="form-grid business-brand-form"><p>Esta información aparecerá en la tienda pública que ven tus clientes.</p><label>Nombre del negocio<input name="nombre" required maxlength="100" value="'+esc(shop.nombre||"")+'"></label><label>Descripción<textarea name="descripcion" maxlength="600" placeholder="Cuéntales a tus clientes qué ofrece tu negocio">'+esc(shop.descripcion||"")+'</textarea></label><label>Categoría<select name="categoria">'+["Tecnología","Ropa y calzado","Hogar","Comida","Belleza","Artesanías","Hobbies y más","Otros"].map(x=>'<option '+(shop.categoria===x?"selected":"")+'>'+x+'</option>').join("")+'</select></label><div class="business-brand-upload"><label for="businessLogoFile">Logotipo de la tienda</label><div class="business-logo-preview" id="businessLogoPreview">'+(logo?'<img src="'+esc(logo)+'" alt="Logotipo actual">':'<span>Sin logotipo</span>')+'</div><input id="businessLogoFile" type="file" accept="image/png,image/jpeg,image/webp"><small>PNG, JPG o WebP · máximo 5 MB</small><button type="button" class="btn btn-outline business-media-remove" id="removeBusinessLogo" '+(logo?"":"hidden")+'>'+(logo?"Quitar logotipo":"Quitar imagen seleccionada")+'</button><small id="businessLogoStatus">'+(logo?"La imagen actual se conserva hasta que elijas quitarla.":"No hay logotipo guardado.")+'</small></div><div class="business-brand-upload"><label for="businessCoverFile">Portada de la tienda</label><div class="business-cover-preview" id="businessCoverPreview" '+(cover?'style="background-image:url(&quot;'+esc(cover)+'&quot;)"':'')+'>'+(cover?'':'<span class="business-cover-placeholder">Sin portada</span>')+'</div><input id="businessCoverFile" type="file" accept="image/png,image/jpeg,image/webp"><small>Imagen horizontal recomendada · máximo 5 MB</small><button type="button" class="btn btn-outline business-media-remove" id="removeBusinessCover" '+(cover?"":"hidden")+'>'+(cover?"Quitar portada":"Quitar imagen seleccionada")+'</button><small id="businessCoverStatus">'+(cover?"La portada actual se conserva hasta que elijas quitarla.":"No hay portada guardada.")+'</small></div><label>Teléfono de contacto<input name="telefono" type="tel" maxlength="30" value="'+esc(shop.telefono||"")+'"></label><label>Dirección del establecimiento<input name="direccion_texto" maxlength="300" required placeholder="Calle, avenida, local o punto de referencia" value="'+esc(shop.direccion_texto||"")+'"></label><label>Ubicación del negocio</label><div id="editShopMap" style="height:240px;border-radius:12px;overflow:hidden"></div><button type="button" class="btn btn-outline" id="editShopUseLocation">Usar mi ubicación actual</button><small id="editShopLocationStatus">Toca el mapa o usa tu ubicación para colocar el marcador.</small><label>Horario de atención<textarea name="horario_atencion" maxlength="500" required placeholder="Ej. Lunes a sábado, 7:00 a. m. a 5:00 p. m.">'+esc(shop.horario_atencion||"")+'</textarea></label><fieldset class="delivery-method-choices"><legend>Métodos de entrega</legend><label><input type="checkbox" name="metodos_entrega" value="recogida" '+((shop.metodos_entrega||(shop.modalidad_atencion==="delivery"?["delivery"]:shop.modalidad_atencion==="recogida"?["recogida"]:["delivery","recogida"])).includes("recogida")?"checked":"")+' > Recogida en local</label><label><input type="checkbox" name="metodos_entrega" value="delivery" '+((shop.metodos_entrega||(shop.modalidad_atencion==="delivery"?["delivery"]:shop.modalidad_atencion==="recogida"?["recogida"]:["delivery","recogida"])).includes("delivery")?"checked":"")+' > Delivery</label><label><input type="checkbox" name="metodos_entrega" value="encomienda" '+((shop.metodos_entrega||[]).includes("encomienda")?"checked":"")+' > Envío por encomienda</label></fieldset><button class="btn btn-primary" id="saveBusinessBrand">Guardar cambios</button></form>',{fullScreen:true});
 const form=$("#businessBrandForm"),logoInput=$("#businessLogoFile"),coverInput=$("#businessCoverFile");
 let logoFile=null,coverFile=null,removeLogo=false,removeCover=false,logoPreviewUrl="",coverPreviewUrl="";
 const getShopPoint=mountBusinessLocationPicker("editShopMap","editShopUseLocation","editShopLocationStatus",shop.latitud,shop.longitud);
 const renderLogo=()=>{
  const target=$("#businessLogoPreview"),button=$("#removeBusinessLogo"),status=$("#businessLogoStatus");
  if(!target||!button)return;
  if(logoFile&&logoPreviewUrl){target.innerHTML='<img src="'+logoPreviewUrl+'" alt="Vista previa del logotipo">';target.classList.remove("is-empty")}
  else if(logo&&!removeLogo){target.innerHTML='<img src="'+esc(logo)+'" alt="Logotipo actual">';target.classList.remove("is-empty")}
  else{target.innerHTML='<span>Sin logotipo</span>';target.classList.add("is-empty")}
  button.hidden=!(logoFile||logo||removeLogo);
  button.textContent=logoFile?"Quitar imagen seleccionada":removeLogo?"Restaurar logotipo":"Quitar logotipo";
  if(status)status.textContent=removeLogo&&!logoFile?"El logotipo se eliminará al guardar los cambios.":logoFile?"La imagen nueva se guardará al guardar los cambios.":logo?"La imagen actual se conserva hasta que elijas quitarla.":"No hay logotipo guardado.";
 };
 const renderCover=()=>{
  const target=$("#businessCoverPreview"),button=$("#removeBusinessCover"),status=$("#businessCoverStatus");
  if(!target||!button)return;
  const visible=coverFile&&coverPreviewUrl?coverPreviewUrl:cover&&!removeCover?cover:"";
  target.style.backgroundImage=visible?'url("'+visible+'")':"";
  const placeholder=target.querySelector(".business-cover-placeholder");
  if(!visible&&!placeholder)target.insertAdjacentHTML("beforeend",'<span class="business-cover-placeholder">Sin portada</span>');
  if(visible&&placeholder)placeholder.remove();
  button.hidden=!(coverFile||cover||removeCover);
  button.textContent=coverFile?"Quitar imagen seleccionada":removeCover?"Restaurar portada":"Quitar portada";
  if(status)status.textContent=removeCover&&!coverFile?"La portada se eliminará al guardar los cambios.":coverFile?"La imagen nueva se guardará al guardar los cambios.":cover?"La portada actual se conserva hasta que elijas quitarla.":"No hay portada guardada.";
 };
 const previewFile=(input,kind)=>{
  const file=input.files?.[0];if(!file)return;
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)){notify("Usa una imagen PNG, JPG o WebP.");input.value="";return}
  if(file.size>5*1024*1024){notify("Cada imagen debe pesar máximo 5 MB.");input.value="";return}
  const url=URL.createObjectURL(file);
  if(kind==="logo"){if(logoPreviewUrl)URL.revokeObjectURL(logoPreviewUrl);logoFile=file;logoPreviewUrl=url;removeLogo=false;renderLogo()}
  else{if(coverPreviewUrl)URL.revokeObjectURL(coverPreviewUrl);coverFile=file;coverPreviewUrl=url;removeCover=false;renderCover()}
 };
 logoInput.onchange=()=>previewFile(logoInput,"logo");
 coverInput.onchange=()=>previewFile(coverInput,"cover");
 $("#removeBusinessLogo")?.addEventListener("click",()=>{
  if(logoFile){logoFile=null;logoInput.value="";if(logoPreviewUrl)URL.revokeObjectURL(logoPreviewUrl);logoPreviewUrl=""}
  else if(removeLogo)removeLogo=false;
  else if(logo)removeLogo=true;
  renderLogo();
 });
 $("#removeBusinessCover")?.addEventListener("click",()=>{
  if(coverFile){coverFile=null;coverInput.value="";if(coverPreviewUrl)URL.revokeObjectURL(coverPreviewUrl);coverPreviewUrl=""}
  else if(removeCover)removeCover=false;
  else if(cover)removeCover=true;
  renderCover();
 });
 form.onsubmit=async e=>{
  e.preventDefault();const btn=$("#saveBusinessBrand");btn.disabled=true;btn.textContent="Guardando…";
  const fd=new FormData(form);
  if(!fd.getAll("metodos_entrega").length){notify("Selecciona al menos un método de entrega.");btn.disabled=false;btn.textContent="Guardar cambios";return}
  const point=getShopPoint();
  if(point){if(Math.abs(point.lat)>90||Math.abs(point.lng)>180){notify("La ubicación seleccionada no es válida.");btn.disabled=false;btn.textContent="Guardar cambios";return}}
  else if(shop.latitud==null||shop.longitud==null){notify("Selecciona la ubicación del negocio en el mapa o usa tu ubicación actual.");btn.disabled=false;btn.textContent="Guardar cambios";return}
  const payload={nombre:String(fd.get("nombre")).trim(),descripcion:String(fd.get("descripcion")||"").trim(),categoria:fd.get("categoria"),telefono:String(fd.get("telefono")||"").trim(),direccion_texto:String(fd.get("direccion_texto")||"").trim(),...(point?{latitud:point.lat,longitud:point.lng}:{}),horario_atencion:String(fd.get("horario_atencion")||"").trim(),metodos_entrega:fd.getAll("metodos_entrega"),modalidad_atencion:(fd.getAll("metodos_entrega").includes("delivery")&&fd.getAll("metodos_entrega").includes("recogida")?"ambas":fd.getAll("metodos_entrega").includes("delivery")?"delivery":"recogida")};
  if(removeLogo&&!logoFile)payload.logo_url=null;
  if(removeCover&&!coverFile)payload.portada_url=null;
  for(const [kind,file] of [["logo",logoFile],["portada",coverFile]]){
   if(!file)continue;
   const path=shop.id+"/"+kind+"/"+Date.now()+"-"+crypto.randomUUID()+"."+file.type.split("/")[1].replace("jpeg","jpg");
   const {data:uploaded,error:uploadError}=await db.storage.from("tiendas").upload(path,file,{contentType:file.type,cacheControl:"31536000",upsert:false});
   if(uploadError){notify("No se pudo subir "+(kind==="logo"?"el logotipo":"la portada")+": "+uploadError.message);btn.disabled=false;btn.textContent="Guardar cambios";return}
   const {data:publicData}=db.storage.from("tiendas").getPublicUrl(uploaded.path);
   payload[kind==="logo"?"logo_url":"portada_url"]=publicData.publicUrl;
  }
  const {error}=await db.from("negocios").update(payload).eq("id",shop.id);
  if(error){notify("No se pudieron guardar los cambios: "+error.message);btn.disabled=false;btn.textContent="Guardar cambios";return}
  const pathsToRemove=[];
  const getStoreMediaPath=url=>{
   try{const parsed=new URL(url),prefix="/storage/v1/object/public/tiendas/";if(!parsed.pathname.startsWith(prefix))return null;return decodeURIComponent(parsed.pathname.slice(prefix.length))}catch{return null}
  };
  if(removeLogo&&!logoFile&&logo){const path=getStoreMediaPath(logo);if(path&&path.startsWith(shop.id+"/logo/"))pathsToRemove.push(path)}
  if(removeCover&&!coverFile&&cover){const path=getStoreMediaPath(cover);if(path&&path.startsWith(shop.id+"/portada/"))pathsToRemove.push(path)}
  let cleanupWarning=false;
  if(pathsToRemove.length){const {error:removeError}=await db.storage.from("tiendas").remove(pathsToRemove);if(removeError){console.error("Business media cleanup:",removeError);cleanupWarning=true}}
  else if((removeLogo&&!logoFile&&logo)||(removeCover&&!coverFile&&cover)){cleanupWarning=true}
  $("#modal")?.remove();document.body.classList.remove("modal-open");storeCache.delete(String(shop.id));
  notify(cleanupWarning?"La tienda se actualizó, pero no se pudo borrar uno de los archivos de Storage.":"Los datos y la apariencia de tu tienda se actualizaron.");
  await renderBusinessPage(screen);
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
  const roles={owner:"Propietario",admin:"Administrador",operator:"Operaciones",inventory:"Inventario",orders:"Pedidos",finance:"Finanzas",courier:"Repartidor local"};
  host.innerHTML=members.map(m=>{
   const owner=m.role==="owner";
   const name=m.profile?.nombre_completo||"Usuario";
   const email=m.profile?.correo||("Cuenta "+String(m.user_id).slice(0,8));
   return '<article class="business-member-row" data-member="'+esc(m.id)+'"><div class="business-member-identity"><b>'+esc(name)+'</b><small>'+esc(email)+'</small></div><div class="business-member-controls">'+(owner?'<span class="business-member-owner">Propietario</span>':'<label class="business-member-role"><span>Permiso</span><select data-member-role="'+esc(m.id)+'">'+["admin","operator","inventory","orders","finance","courier"].map(r=>'<option value="'+r+'" '+(m.role===r?"selected":"")+'>'+roles[r]+'</option>').join("")+'</select></label>')+'<label class="business-member-active"><input type="checkbox" data-member-active="'+esc(m.id)+'" '+(m.active?"checked":"")+(owner?" disabled":"")+'> Activo</label>'+(!owner?'<button type="button" class="btn btn-outline" data-member-remove="'+esc(m.id)+'">Quitar</button>':'')+'</div></article>';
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
 modal("Colaboradores · "+shop.nombre,'<div class="business-members-manager"><p>Invita cuentas registradas y asigna solo los permisos que necesitan.</p><form id="businessMemberInvite" class="form-grid"><label>Correo de la cuenta<input name="email" type="email" required placeholder="persona@correo.com"></label><label>Permiso inicial<select name="role" required><option value="operator">Operaciones</option><option value="inventory">Inventario</option><option value="orders">Pedidos</option><option value="finance">Finanzas</option><option value="admin">Administrador</option><option value="courier">Repartidor local (solo este negocio)</option></select></label><button class="btn btn-primary" type="submit">＋ Agregar colaborador</button></form><div class="business-section-heading"><div><h3>Equipo del negocio</h3><p>Los cambios se aplican inmediatamente.</p></div></div><div id="businessMembersList"></div><p class="business-member-note">El propietario no puede ser eliminado ni reemplazado desde este panel. Los permisos se validan también en la base de datos.</p></div>');
 await render();
 $("#businessMemberInvite")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector("button[type=submit]");const fd=new FormData(form);button.disabled=true;button.textContent="Agregando…";
  const {error}=await db.rpc("cercasv_add_business_member",{p_business_id:shop.id,p_email:String(fd.get("email")||"").trim(),p_role:String(fd.get("role")||"")});
  if(error){notify("No se pudo agregar: "+error.message);button.disabled=false;button.textContent="＋ Agregar colaborador";return}
  notify("Colaborador agregado o reactivado");form.reset();button.disabled=false;button.textContent="＋ Agregar colaborador";await render();
 });
}


async function supplierPurchaseModal(shop,screen,products){return window.CercaSvSellerInventory.create({db,$,esc,money,modal,notify,unitLabel,formatQuantity,unitStep,load,renderBusinessPage,createProductFromInventory:(name,onSaved)=>productForm(shop,{stock:0,nombre:name,onSaved})}).supplierPurchaseModal(shop,screen,products)}
async function manualInventoryMovementModal(shop,products,screen){return window.CercaSvSellerInventory.create({db,$,esc,money,modal,notify,unitLabel,formatQuantity,unitStep,load,renderBusinessPage}).manualInventoryMovementModal(shop,products,screen)}
async function inventoryHistoryModal(shop){return window.CercaSvSellerInventory.create({db,$,esc,money,modal,notify,unitLabel,formatQuantity,unitStep,load,renderBusinessPage}).inventoryHistoryModal(shop)}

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
 root.innerHTML=businessSelector+'<section class="business-store-hero"><div class="business-store-cover" '+(cover?'style="background-image:linear-gradient(90deg,rgba(8,43,101,.68),rgba(8,43,101,.12)),url(&quot;'+esc(cover)+'&quot;)"':'')+'><span>MI TIENDA · CERCASV</span><button type="button" id="businessEditBrand" class="business-cover-edit">✎ Personalizar</button></div><div class="business-store-identity"><div class="business-store-avatar">'+(logo?'<img src="'+esc(logo)+'" alt="Logotipo de '+esc(shop.nombre)+'">':'<span>'+esc((shop.nombre||"T").charAt(0).toUpperCase())+'</span>')+'</div><div class="business-store-name"><h2>'+esc(shop.nombre)+'</h2><p>'+esc(shop.categoria||"Negocio local")+' · '+esc(loc)+'</p><span class="business-approved">● Tienda aprobada</span></div></div><p class="business-store-description">'+esc(shop.descripcion||"Agrega una descripción para presentar tu negocio a los compradores.")+'</p><div class="business-store-actions"><button class="btn btn-primary" id="businessEditBrandMain">✎ Editar apariencia y datos</button><button class="btn btn-outline" id="businessPreview">Ver tienda pública ↗</button></div></section><div class="business-section-heading"><div><h2>Resumen</h2><p>Así marcha tu negocio en CercaSV</p></div></div><div class="business-metrics business-metrics-enhanced"><div><strong>'+list.length+'</strong><small>Productos</small></div><div><strong>'+list.filter(p=>p.activo).length+'</strong><small>Publicados</small></div><div><strong>'+pending+'</strong><small>Pedidos por atender</small></div><div><strong>'+list.filter(p=>Number(p.stock)<=0).length+'</strong><small>Sin existencias</small></div></div><div class="business-section-heading"><div><h2>Administrar</h2><p>Herramientas para manejar tu tienda</p></div></div><div class="business-shortcuts business-shortcuts-enhanced"><button class="business-shortcut" id="businessOrders"><span>▣</span><b>Pedidos recibidos</b><small>'+sales.length+' pedido(s) · '+pending+' por atender</small></button><button class="business-shortcut" id="businessAddProduct"><span>＋</span><b>Agregar producto</b><small>Publica algo nuevo en tu tienda</small></button><button class="business-shortcut" id="businessEditBrandCard"><span>✎</span><b>Personalizar tienda</b><small>Logotipo, portada e información</small></button><button class="business-shortcut" id="businessPreviewCard"><span>◉</span><b>Ver como comprador</b><small>Revisa tu tienda pública</small></button>'+(canManageStore?'<button class="business-shortcut" id="businessCoverage"><span>⌖</span><b>Mi cobertura</b><small>Configura dónde puedes atender</small></button>':"")+(canManageInventory?'<button class="business-shortcut" id="businessInventoryManual"><span>↕</span><b>Registrar merma o ajuste</b><small>Desperdicios, devoluciones y correcciones</small></button><button class="business-shortcut" id="businessInventoryPurchase"><span>＋</span><b>Registrar compra</b><small>Compra a proveedor y suma existencias</small></button>':"")+(canViewInventory?'<button class="business-shortcut" id="businessInventoryHistory"><span>▤</span><b>Movimientos de inventario</b><small>Entradas, ventas, cancelaciones y ajustes</small></button>':"")+(["owner","admin"].includes(shop._membershipRole)?'<button class="business-shortcut" id="businessMembers"><span>♙</span><b>Colaboradores</b><small>Invita personas y administra permisos</small></button>':"")+'</div><div class="business-section-heading business-products-heading"><div><h2>Mis productos</h2><p>Controla tu catálogo y existencias</p></div><button class="btn btn-primary" id="businessAddProductTop">＋ Agregar</button></div><div class="business-product-list">'+(list.length?list.map(p=>'<article class="business-product-row" data-product-name="'+esc(String(p.nombre||"").toLocaleLowerCase())+'" data-product-status="'+(p.activo?'publicado':'pausado')+'" data-product-stock="'+(Number(p.stock)<=0?'agotado':'disponible')+'"><label class="business-product-select"><input type="checkbox" data-product-select="'+esc(p.id)+'" aria-label="Seleccionar '+esc(p.nombre)+'"><span></span></label><div class="business-product-main">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="" loading="lazy" decoding="async" width="160" height="160">':'<span class="business-product-placeholder">▧</span>')+'<div class="business-product-info"><b>'+esc(p.nombre)+'</b><div class="business-product-badges"><span class="business-product-state '+(p.activo?'is-published':'is-paused')+'">'+(p.activo?'Publicado':'Pausado')+'</span>'+(Number(p.stock)<=0?'<span class="business-product-state is-empty">Agotado</span>':'')+'</div></div></div><div class="business-product-values"><div class="business-product-price"><span class="business-product-mobile-label">Precio</span><div class="business-product-price-control"><span aria-hidden="true">$</span><input type="number" min="0.01" step="0.01" inputmode="decimal" aria-label="Precio de '+esc(p.nombre)+' en dólares" data-quick-price="'+esc(p.id)+'" value="'+Number(p.precio).toFixed(2)+'" '+(!canCreateProducts?'disabled':'')+'><button type="button" class="btn btn-primary" data-quick-save="'+esc(p.id)+'" '+(!canCreateProducts?'disabled':'')+' aria-label="Guardar precio">Guardar</button></div></div><div class="business-product-stock"><span class="business-product-mobile-label">Existencias</span><b>'+formatQuantity(p.stock,p.unidad_medida||"unidad")+'</b></div></div><div class="business-product-actions"><button type="button" class="btn btn-outline" data-edit-business="'+esc(p.id)+'">Editar</button><button type="button" class="btn btn-outline" data-toggle-business="'+esc(p.id)+'" data-active="'+(p.activo?"true":"false")+'">'+(p.activo?"Pausar":"Publicar")+'</button><button type="button" class="btn btn-ghost" data-delete-business="'+esc(p.id)+'">Eliminar</button></div></article>').join(""):'<div class="empty-products"><h3>Aún no tienes productos</h3><p>Agrega tu primer producto para comenzar.</p></div>')+'</div>';
 
 if(!canManageProducts){root.querySelectorAll("#businessAddProduct,#businessAddProductTop,.business-products-heading,.business-product-list").forEach(el=>el.remove())}
 else if(!canCreateProducts){root.querySelectorAll("#businessAddProduct,#businessAddProductTop,[data-toggle-business],[data-delete-business]").forEach(el=>el.remove())}
 if(!canManageStore){root.querySelectorAll("#businessEditBrand,#businessEditBrandMain,#businessEditBrandCard").forEach(el=>el.remove())}
 if(!canViewOrders){root.querySelector("#businessOrders")?.remove()}
 if(!canViewStats){root.querySelector("#businessStats")?.remove()}
 organizeBusinessWorkspace(root,shop,list,sales,pending,{canViewStats,canViewOrders,canViewInventory,canManageInventory,canCreateProducts},screen);
 $("#activeBusinessSelect")?.addEventListener("change",e=>{localStorage.setItem("cercasv_active_business",e.target.value);renderBusinessPage(screen)});
 const openBrand=()=>editBusinessStore(shop,screen),openPreview=()=>openStore(shop.id);
 ["#businessEditBrand","#businessEditBrandMain","#businessEditBrandCard"].forEach(sel=>$(sel)?.addEventListener("click",openBrand));
 ["#businessPreview","#businessPreviewCard"].forEach(sel=>$(sel)?.addEventListener("click",openPreview));
 
 root.querySelector("#businessOrders")?.addEventListener("click",()=>sellerOrders(shop,{readOnly:!canUpdateOrders}));
 root.querySelector("#businessCoverage")?.addEventListener("click",()=>window.CercaSvSellerCoverage.create({db,esc,notify,modal}).open(shop));
 $("#businessMembers")?.addEventListener("click",()=>manageBusinessMembers(shop,screen));
 $("#businessInventoryPurchase")?.addEventListener("click",()=>supplierPurchaseModal(shop,screen,list));
 $("#businessInventoryManual")?.addEventListener("click",()=>manualInventoryMovementModal(shop,list,screen));
 $("#businessInventoryHistory")?.addEventListener("click",()=>inventoryHistoryModal(shop));
 root.querySelectorAll("[data-edit-business]").forEach(b=>b.onclick=()=>productForm(shop,list.find(p=>String(p.id)===b.dataset.editBusiness)));
 window.CercaSvSellerCatalog.bindProductActions({root,list,shop,canCreateProducts,screen,db,notify,load,renderBusinessPage,cleanupUnreferencedProductImages});
 
 const searchInput=root.querySelector("#businessProductSearch"),statusFilter=root.querySelector("#businessProductFilter"),countLabel=root.querySelector("#businessProductCount");
 const productCards=[...root.querySelectorAll(".business-product-row")];
 const applyProductFilters=()=>{
  const query=(searchInput?.value||"").trim().toLocaleLowerCase(),filter=statusFilter?.value||"todos";
  let visible=0;
  productCards.forEach(card=>{
   const matchesText=(card.dataset.productName||"").includes(query);
   const status=card.dataset.productStatus,stock=card.dataset.productStock;
   const matchesStatus=filter==="todos"||(filter==="agotado"?stock==="agotado":status===filter);
   const show=matchesText&&matchesStatus;card.hidden=!show;if(show)visible++;
   if(!show){const check=card.querySelector("[data-product-select]");if(check)check.checked=false}
  });
  if(countLabel)countLabel.textContent=visible+" de "+productCards.length+" productos";
  refreshSelection();
 };
 searchInput?.addEventListener("input",applyProductFilters);
 statusFilter?.addEventListener("change",applyProductFilters);
 const selectedProductIds=()=>[...root.querySelectorAll("[data-product-select]:checked")].filter(input=>!input.closest(".business-product-row")?.hidden).map(input=>input.dataset.productSelect);
 const deleteSelected=root.querySelector("#businessDeleteSelected");
 const refreshSelection=()=>{
  const selected=selectedProductIds(),all=[...root.querySelectorAll("[data-product-select]")].filter(input=>!input.closest(".business-product-row")?.hidden);
  if(deleteSelected){deleteSelected.disabled=!selected.length;deleteSelected.textContent=selected.length?"Eliminar ("+selected.length+")":"Eliminar seleccionados"}
  const selectAll=root.querySelector("#businessSelectAll");
  if(selectAll){selectAll.checked=all.length>0&&selected.length===all.length;selectAll.indeterminate=selected.length>0&&selected.length<all.length;selectAll.disabled=!all.length}
 };
 root.querySelectorAll("[data-product-select]").forEach(input=>input.addEventListener("change",refreshSelection));
 root.querySelector("#businessSelectAll")?.addEventListener("change",e=>{root.querySelectorAll("[data-product-select]").forEach(input=>{if(!input.closest(".business-product-row")?.hidden)input.checked=e.target.checked});refreshSelection()});
 deleteSelected?.addEventListener("click",async()=>{
  const ids=selectedProductIds();if(!ids.length)return;
  if(!confirm("¿Eliminar "+ids.length+" producto(s) seleccionados? Esta acción no se puede deshacer."))return;
  deleteSelected.disabled=true;deleteSelected.textContent="Eliminando…";
  for(const id of ids){
   const product=list.find(p=>String(p.id)===String(id));
   const oldImages=[...new Set([...(product?.imagenes||[]),...(product?.imagen_url?[product.imagen_url]:[])])];
   const {error}=await db.from("productos").delete().eq("id",id).eq("negocio_id",shop.id);
   if(error){notify("No se pudieron eliminar todos los productos: "+error.message);await renderBusinessPage(screen);return}
   if(oldImages.length){const cleanup=await cleanupUnreferencedProductImages(oldImages,id,shop.id);if(cleanup.skipped)console.info("CercaSV: imágenes conservadas porque no se pudo verificar su uso.")}
  }
  notify(ids.length+" producto(s) eliminado(s)");await load();await renderBusinessPage(screen);
 });
 applyProductFilters();
}