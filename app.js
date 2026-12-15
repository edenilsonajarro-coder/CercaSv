function readStoredJSON(key,fallback){
 try{const raw=localStorage.getItem(key);if(raw===null)return fallback;const value=JSON.parse(raw);return value??fallback}
 catch(error){console.warn("Local storage read failed:",key,error);return fallback}
}
function readStoredArray(key){const value=readStoredJSON(key,[]);return Array.isArray(value)?value:[]}
function saveStoredJSON(key,value){
 try{localStorage.setItem(key,JSON.stringify(value));return true}
 catch(error){console.warn("Local storage write failed:",key,error);return false}
}
const AUTH_REDIRECT_URL="https://redesign-cercasv-identidad-2.cercasv.pages.dev";
const SUPABASE_URL="https://kxbcndsjfbngawzvhdpj.supabase.co";
const SUPABASE_KEY="sb_publishable_zRdDOMuJDegj8oWHtYdnKQ_CfNvTJKw";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
let notificationChannel=null,notificationUserId=null,notificationUnread=0,courierDispatchChannel=null,sellerDispatchChannel=null,courierOfferRefreshTimer=null;
const $=s=>document.querySelector(s); const toast=$("#toast"); let timer,products=[],storeCache=new Map(),cart=readStoredArray("cercasv_cart"),user=null,profile=null,profileLoaded=false,authRefreshVersion=0,activeCategory="Todo";
let catalogOffset=0,catalogPageSize=24,catalogHasMore=false,catalogLoading=false,catalogRequestId=0,catalogSearchTimer=null;
let activeWorkspace="comprador",activeWorkspaceTab="inicio";
function notify(m){toast.textContent=m;toast.style.display="block";clearTimeout(timer);timer=setTimeout(()=>toast.style.display="none",3500)}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function money(v){return new Intl.NumberFormat("es-SV",{style:"currency",currency:"USD"}).format(Number(v)||0)}
function modal(title,html,options={}){if(courierOfferRefreshTimer){clearInterval(courierOfferRefreshTimer);courierOfferRefreshTimer=null}if(courierDispatchChannel){db.removeChannel(courierDispatchChannel);courierDispatchChannel=null}if(sellerDispatchChannel){db.removeChannel(sellerDispatchChannel);sellerDispatchChannel=null}const previous=$("#modal");if(previous)previous.remove();document.body.classList.add("modal-open");const fullScreen=options.fullScreen??/solicitar tienda|agregar producto|editar producto|confirmar compra|nueva dirección|editar dirección|mis pedidos|panel vendedor|administración/i.test(String(title));document.body.insertAdjacentHTML("beforeend",'<div class="modal-backdrop '+(fullScreen?'modal-backdrop-full':'')+'" id="modal"><section class="modal '+(fullScreen?'modal-fullscreen':'')+'" role="dialog" aria-modal="true" aria-labelledby="modalTitle" tabindex="-1"><div class="modal-header"><h2 id="modalTitle">'+esc(title)+'</h2><button class="modal-close" aria-label="Cerrar" id="closeModal" type="button">×</button></div><div class="modal-content">'+html+'</div></section></div>');const root=$("#modal"),close=()=>{root?.remove();document.body.classList.remove("modal-open");document.removeEventListener("keydown",onKey)};const onKey=e=>{if(e.key==="Escape")close()};const closeButton=$("#closeModal");if(closeButton)closeButton.onclick=close;if(root)root.addEventListener("click",e=>{if(e.target===root)close()});document.addEventListener("keydown",onKey);requestAnimationFrame(()=>closeButton?.focus())}
function hasRole(role){const target=String(role||'').trim().toLowerCase();return String(profile?.rol||'').trim().toLowerCase()===target||(Array.isArray(profile?.roles)&&profile.roles.some(value=>String(value||'').trim().toLowerCase()===target))}
function saveCart(){saveStoredJSON("cercasv_cart",cart);const count=$("#cartCount");if(count)count.textContent=cart.reduce((n,x)=>n+x.qty,0)}
function render(items){const host=$("#emptyState");if(!host)return;host.onclick=e=>{const store=e.target.closest(".store-link");if(store){openStore(store.dataset.store);return}const add=e.target.closest(".add-cart"),fav=e.target.closest(".favorite-toggle"),detail=e.target.closest(".product-detail");if(add){addCart(add.dataset.id);return}if(fav){const id=String(fav.dataset.favorite);let ids=readStoredArray("cercasv_favorites");ids=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];saveStoredJSON("cercasv_favorites",ids);fav.textContent=ids.includes(id)?"♥ Guardado":"♡ Favoritos";fav.classList.toggle("is-saved",ids.includes(id));fav.setAttribute("aria-pressed",ids.includes(id)?"true":"false");fav.setAttribute("aria-label",ids.includes(id)?"Quitar de favoritos":"Guardar en favoritos");notify(ids.includes(id)?"Añadido a favoritos":"Quitado de favoritos");return}if(detail){const p=findCachedProduct(detail.dataset.id);if(p)productDetail(p)}};const count=$("#catalogCount");if(count)count.textContent=items.length+" coincidencia"+(items.length===1?"":"s");const favorites=new Set(readStoredArray("cercasv_favorites").map(String));if(!items.length){host.className="empty-products catalog-empty";host.innerHTML='<div class="big">🛍️</div><h3>No encontramos productos</h3><p>Prueba cambiar la búsqueda, quitar algún filtro o explorar otras categorías.</p><button class="btn btn-outline" id="clearCatalogFilters">Limpiar filtros</button>';$("#clearCatalogFilters")?.addEventListener("click",clearCatalogFilters);renderCatalogPagination(host);return}host.className="product-grid";host.innerHTML=items.map(p=>'<article class="product-card catalog-card"><button class="favorite-toggle '+(favorites.has(String(p.id))?"is-saved":"")+'" data-favorite="'+esc(p.id)+'" aria-label="Guardar en favoritos" aria-pressed="'+(favorites.has(String(p.id))?"true":"false")+'">'+(favorites.has(String(p.id))?"♥":"♡")+'</button><button class="product-detail" type="button" data-id="'+esc(p.id)+'" aria-label="Ver detalles de '+esc(p.nombre)+'"><div class="product-symbol">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async" fetchpriority="low" width="640" height="640" referrerpolicy="no-referrer">':'<span class="product-placeholder">🛍️</span>')+'</div><div class="catalog-card-info"><h3>'+esc(p.nombre)+'</h3><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong><span class="stock">'+(Number(p.stock)>0?"Disponible":"Agotado")+'</span></div></button><button type="button" class="product-store store-link" data-store="'+esc(p.negocio_id||p.negocios?.id||"")+'">'+esc(p.negocios?.nombre||"Negocio local")+'</button><button type="button" class="btn btn-primary add-cart" data-id="'+esc(p.id)+'" '+(Number(p.stock)<=0?"disabled":"")+'>'+(Number(p.stock)>0?"Agregar al carrito":"Agotado")+'</button></article>').join("");renderCatalogPagination(host)}
function renderCatalogPagination(host){const old=$("#catalogPagination");old?.remove();if(!catalogHasMore&&!catalogLoading)return;const note=document.createElement("div");note.id="catalogPagination";note.className="catalog-pagination";note.innerHTML='<p>Has cargado '+products.length+' productos que coinciden con tus filtros. Hay más resultados disponibles.</p><button type="button" class="btn btn-outline" id="loadMoreCatalog" '+(catalogLoading?"disabled":"")+'>'+(catalogLoading?"Cargando…":"Cargar más productos")+'</button>';host.insertAdjacentElement("afterend",note);note.querySelector("button")?.addEventListener("click",()=>loadMoreCatalog())}
function findCachedProduct(id){const key=String(id),found=products.find(x=>String(x.id)===key);if(found)return found;for(const cached of storeCache.values()){const item=(cached.items||[]).find(x=>String(x.id)===key);if(item)return item}return null}
async function openStore(storeId){
 if(!storeId){notify("No se encontró la tienda.");return}
 modal("Cargando tienda",'<div class="store-loading"><span class="store-loader"></span><p>Estamos preparando esta tienda…</p></div>',{fullScreen:true});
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
 if(error||!shop){notify(error?.message||"No encontramos esta tienda.");$("#modal")?.remove();document.body.classList.remove("modal-open");return}
 if(itemsError){console.error("Store products:",itemsError);notify("No se pudieron cargar los productos de esta tienda.");}
 const list=items||[],cats=["Todos",...new Set(list.map(x=>x.categorias?.nombre).filter(Boolean))];
 const location=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
 const delivery=(shop.metodos_entrega|| (shop.modalidad_atencion==="recogida"?["recogida"]:shop.modalidad_atencion==="delivery"?["delivery"]:["delivery","recogida"])).map(m=>({delivery:"Delivery",recogida:"Recogida en local",encomienda:"Envío por encomienda"}[m]||m)).join(" · ");
 const logo=shop.logo_url||shop.imagen_url||"",cover=shop.portada_url||shop.banner_url||"";
 const root=$("#modal .modal-content");if(!root)return;
 root.innerHTML='<div class="storefront"><div class="store-cover" '+(cover?'style="background-image:linear-gradient(90deg,rgba(8,43,101,.72),rgba(8,43,101,.12)),url(&quot;'+esc(cover)+'&quot;)"':'')+'><span>TIENDA LOCAL · CERCASV</span></div><div class="store-profile"><div class="store-avatar">'+(logo?'<img src="'+esc(logo)+'" alt="Logo de '+esc(shop.nombre)+'">':'<span>'+esc((shop.nombre||"T").trim().charAt(0).toUpperCase())+'</span>')+'</div><div class="store-identity"><h3>'+esc(shop.nombre)+'</h3><p>'+esc(shop.categoria||"Negocio local")+(location?" · "+esc(location):"")+'</p></div></div><div class="store-description">'+esc(shop.descripcion||"Descubre los productos de este negocio local.")+'</div><div class="store-facts">'+(delivery?'<span>↗ '+esc(delivery)+'</span>':"")+(shop.telefono?'<span>☎ '+esc(shop.telefono)+'</span>':"")+(shop.direccion_texto?'<span>⌖ '+esc(shop.direccion_texto)+'</span>':"")+(shop.horario_atencion?'<span>◷ '+esc(shop.horario_atencion)+'</span>':"")+(location?'<span>⌖ '+esc(location)+'</span>':"")+'</div><div class="store-catalog-head"><div><h4>Productos de la tienda</h4><small>'+list.length+' producto'+(list.length===1?"":"s")+' disponible'+(list.length===1?"":"s")+'</small></div><label>Ordenar <select id="storeSort"><option value="newest">Recientes</option><option value="price-asc">Menor precio</option><option value="price-desc">Mayor precio</option><option value="name">Nombre A–Z</option></select></label></div><div class="store-category-tabs" id="storeCategories">'+cats.map((cat,i)=>'<button type="button" class="'+(i===0?"active":"")+'" data-store-category="'+esc(cat)+'">'+esc(cat)+'</button>').join("")+'</div><div class="store-product-grid" id="storeProducts">'+(list.length?list.map(storeProductCard).join(""):'<div class="empty-products"><h3>Esta tienda aún no tiene productos</h3><p>Vuelve pronto para descubrir sus novedades.</p></div>')+'</div></div>';
 let category="Todos",sort="newest";
 const draw=()=>{let visible=list.filter(x=>category==="Todos"||x.categorias?.nombre===category);if(sort==="price-asc")visible.sort((x,y)=>Number(x.precio)-Number(y.precio));else if(sort==="price-desc")visible.sort((x,y)=>Number(y.precio)-Number(x.precio));else if(sort==="name")visible.sort((x,y)=>String(x.nombre).localeCompare(String(y.nombre),"es"));else visible.sort((x,y)=>new Date(y.creado_en||0)-new Date(x.creado_en||0));const host=$("#storeProducts");if(host)host.innerHTML=visible.length?visible.map(storeProductCard).join(""):'<div class="empty-products"><h3>No hay productos en esta categoría</h3><p>Prueba otra categoría.</p></div>'};
 $("#storeCategories")?.addEventListener("click",e=>{const btn=e.target.closest("[data-store-category]");if(!btn)return;category=btn.dataset.storeCategory;$("#storeCategories").querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===btn));draw()});
 $("#storeSort")?.addEventListener("change",e=>{sort=e.target.value;draw()});
 $("#storeProducts")?.addEventListener("click",e=>{const add=e.target.closest("[data-store-add]"),detail=e.target.closest("[data-store-detail]");if(add){addCart(add.dataset.storeAdd);return}if(detail){const product=list.find(x=>String(x.id)===detail.dataset.storeDetail);if(product)productDetail(product)}});
}
function storeProductCard(p){return '<article class="store-product-card"><button type="button" class="store-product-open" data-store-detail="'+esc(p.id)+'"><div class="store-product-image">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async" fetchpriority="low" width="640" height="640">':'<span>🛍️</span>')+'</div><b>'+esc(p.nombre)+'</b><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong></button><button type="button" class="btn btn-primary" data-store-add="'+esc(p.id)+'">Agregar</button></article>'}
async function productDetail(p){
 const saved=readStoredArray("cercasv_favorites").map(String).includes(String(p.id));
 const photos=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];
 const [reviewsResult,eligibleResult]=await Promise.all([
  db.from("resenas_productos").select("id,pedido_id,puntuacion,comentario,creado_en").eq("producto_id",p.id).eq("visible",true).order("creado_en",{ascending:false}).limit(20),
  user?db.from("pedidos").select("id,detalle_pedido!inner(producto_id)").eq("comprador_id",user.id).eq("estado","entregado").eq("detalle_pedido.producto_id",p.id).limit(1).maybeSingle():Promise.resolve({data:null,error:null})
 ]);
 const reviews=reviewsResult.data||[];
 if(reviewsResult.error)console.error("Reviews:",reviewsResult.error);
 if(eligibleResult.error)console.error("Review eligibility:",eligibleResult.error);
 const eligibleOrder=eligibleResult.data||null;
 const alreadyReviewed=!!eligibleOrder&&reviews.some(r=>String(r.pedido_id)===String(eligibleOrder.id));
 const average=reviews.length?reviews.reduce((n,r)=>n+Number(r.puntuacion),0)/reviews.length:0;
 const stars=n=>"★".repeat(Math.max(0,Math.min(5,Math.round(n))))+"☆".repeat(5-Math.max(0,Math.min(5,Math.round(n))));
 const reviewHtml='<section class="product-reviews"><div class="reviews-heading"><h4>Opiniones de compradores</h4><strong>'+(reviews.length?average.toFixed(1)+' / 5':'Sin calificaciones')+'</strong></div>'+(reviews.length?'<div class="reviews-summary"><span>'+stars(average)+'</span><small>'+reviews.length+' reseña'+(reviews.length===1?'':'s')+'</small></div>':'<p class="reviews-empty">Todavía no hay reseñas. Sé el primero en compartir tu experiencia.</p>')+'<div class="reviews-list">'+reviews.map(r=>'<article class="review-item"><div><b>'+stars(r.puntuacion)+'</b><small>Compra verificada · '+new Date(r.creado_en).toLocaleDateString("es-SV")+'</small></div>'+(r.comentario?'<p>'+esc(r.comentario)+'</p>':'<p class="review-no-comment">Sin comentario escrito.</p>')+'</article>').join("")+'</div>'+(eligibleOrder&&!alreadyReviewed?'<form id="productReviewForm" class="review-form"><h4>Califica tu compra</h4><label>Puntuación<select name="puntuacion" required><option value="5">5 · Excelente</option><option value="4">4 · Muy bueno</option><option value="3">3 · Bueno</option><option value="2">2 · Regular</option><option value="1">1 · Malo</option></select></label><label>Comentario (opcional)<textarea name="comentario" maxlength="1500" rows="3" placeholder="¿Cómo fue tu experiencia con este producto?"></textarea></label><button class="btn btn-primary" type="submit">Publicar reseña</button></form>':alreadyReviewed?'<p class="review-thanks">Ya calificaste este producto por esta compra.</p>':user?'<p class="review-hint">Podrás calificarlo cuando tu pedido figure como entregado.</p>':'<p class="review-hint">Inicia sesión y realiza una compra para poder dejar una reseña verificada.</p>')+'</section>';
 modal("Detalle del producto",'<div class="product-detail-view"><div class="product-detail-image" id="detailMainImage">'+(photos[0]?'<img src="'+esc(photos[0])+'" alt="'+esc(p.nombre)+'" decoding="async" fetchpriority="high" width="800" height="600">':'<span>🛍️</span>')+'</div><div class="product-detail-gallery">'+photos.map((url,i)=>'<button type="button" data-detail-photo="'+i+'" class="'+(i===0?"active":"")+'"><img src="'+esc(url)+'" alt="Foto '+(i+1)+'" loading="lazy" decoding="async" width="160" height="160"></button>').join("")+'</div><button type="button" class="product-store store-link" id="detailStore" data-store="'+esc(p.negocio_id||p.negocios?.id||"")+'">'+esc(p.negocios?.nombre||"Negocio local")+' · '+esc([p.negocios?.municipio,p.negocios?.departamento].filter(Boolean).join(", "))+'</button><h3>'+esc(p.nombre)+'</h3><strong class="product-detail-price">'+money(p.precio)+' / '+unitLabel(p.unidad_medida) +'</strong><p>'+esc(p.descripcion||"Consulta directamente con el negocio para conocer más detalles de este producto.")+'</p><p class="product-detail-stock">'+(Number(p.stock)>0?"Disponibles: "+Number(p.stock):"Producto agotado")+'</p><div class="product-detail-actions"><button class="btn btn-outline" id="detailFavorite">'+(saved?"♥ Guardado":"♡ Guardar favorito")+'</button><button class="btn btn-primary" id="detailAdd" '+(Number(p.stock)<=0?"disabled":"")+'>'+(Number(p.stock)>0?"Agregar al carrito":"Agotado")+'</button></div>'+reviewHtml+'</div>');
 $("#modal")?.querySelectorAll("[data-detail-photo]").forEach(b=>b.onclick=()=>{$("#detailMainImage").innerHTML='<img src="'+esc(photos[Number(b.dataset.detailPhoto)])+'" alt="'+esc(p.nombre)+'" decoding="async" fetchpriority="high" width="800" height="600">';$("#modal").querySelectorAll("[data-detail-photo]").forEach(x=>x.classList.toggle("active",x===b))});
 $("#detailStore")?.addEventListener("click",()=>openStore(p.negocio_id||p.negocios?.id));
 $("#detailFavorite")?.addEventListener("click",()=>{let ids=readStoredArray("cercasv_favorites").map(String);ids=ids.includes(String(p.id))?ids.filter(x=>x!==String(p.id)):[...ids,String(p.id)];saveStoredJSON("cercasv_favorites",ids);$("#detailFavorite").textContent=ids.includes(String(p.id))?"♥ Guardado":"♡ Guardar favorito";$("#detailFavorite").setAttribute("aria-pressed",ids.includes(String(p.id))?"true":"false");notify(ids.includes(String(p.id))?"Añadido a favoritos":"Quitado de favoritos")});
 $("#detailAdd")?.addEventListener("click",()=>{addCart(p.id);$("#modal")?.remove();document.body.classList.remove("modal-open")});
 $("#productReviewForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector("button[type=submit]");button.disabled=true;button.textContent="Publicando…";
  const fd=new FormData(form),rating=Number(fd.get("puntuacion")),comment=String(fd.get("comentario")||"").trim();
  const {error}=await db.from("resenas_productos").insert({pedido_id:eligibleOrder.id,producto_id:p.id,negocio_id:p.negocio_id||p.negocios?.id,nombre_producto:p.nombre,puntuacion:rating,comentario:comment});
  if(error){console.error("Publish review:",error);notify(error.code==="23505"?"Ya existe una reseña para este producto y pedido.":"No se pudo publicar la reseña. Verifica tu compra e inténtalo de nuevo.");button.disabled=false;button.textContent="Publicar reseña";return}
  notify("Reseña publicada. Gracias por compartir tu experiencia.");await productDetail(p);
 });
}

async function load(){storeCache.clear();await filter()}
let catalogLocation={departamento:"Cabañas",municipio:"Ilobasco"};
async function loadMoreCatalog(){if(catalogLoading||!catalogHasMore)return;const requestId=catalogRequestId;catalogLoading=true;const host=$("#emptyState");if(host)renderCatalogPagination(host);try{const {data,error}=await db.rpc("cercasv_search_public_catalog",{p_query:($("#searchInput")?.value||"").trim(),p_category:activeCategory,p_department:catalogLocation?.departamento||"",p_municipality:catalogLocation?.municipio||"",p_min_price:catalogMinPrice===""?null:Number(catalogMinPrice),p_max_price:catalogMaxPrice===""?null:Number(catalogMaxPrice),p_sort:catalogSort,p_offset:catalogOffset,p_limit:catalogPageSize});if(requestId!==catalogRequestId)return;if(error){console.error("Public catalog search:",error);notify("No se pudo cargar el catálogo. Intenta nuevamente.");return}const page=data||[];products=products.concat(page);catalogOffset+=page.length;catalogHasMore=page.length===catalogPageSize;render(products);renderCatalogActiveFilters()}finally{if(requestId===catalogRequestId){catalogLoading=false;const currentHost=$("#emptyState");if(currentHost)renderCatalogPagination(currentHost)}}}
async function filter(){catalogRequestId++;catalogOffset=0;catalogHasMore=true;catalogLoading=false;products=[];try{catalogLocation=readStoredJSON("cercasv_location",catalogLocation)||{}}catch{catalogLocation={}}const host=$("#emptyState");if(host)host.innerHTML='<div class="store-loading"><span class="store-loader"></span><p>Buscando productos…</p></div>';await loadMoreCatalog()}
function scheduleCatalogFilter(){clearTimeout(catalogSearchTimer);catalogSearchTimer=setTimeout(()=>filter(),280)}
function renderCatalogActiveFilters(){const active=$("#catalogActiveFilters");if(!active)return;const tags=[];if(activeCategory!=="Todo")tags.push(activeCategory);if(catalogMinPrice)tags.push("Desde "+money(catalogMinPrice));if(catalogMaxPrice)tags.push("Hasta "+money(catalogMaxPrice));active.innerHTML=tags.map(x=>'<span class="active-filter-tag">'+esc(x)+'</span>').join("")+(tags.length?'<button type="button" id="clearActiveCatalog">Limpiar</button>':"");$("#clearActiveCatalog")?.addEventListener("click",clearCatalogFilters)}
let catalogMinPrice="",catalogMaxPrice="",catalogSort="newest";
function clearCatalogFilters(){catalogMinPrice="";catalogMaxPrice="";activeCategory="Todo";catalogSort="newest";document.querySelectorAll(".chip").forEach(x=>x.classList.toggle("active",x.textContent.trim()==="Todo"));const sort=$("#catalogSort");if(sort)sort.value=catalogSort;filter()}
function openCatalogFilters(){modal("Filtrar productos",'<form id="catalogFilterForm" class="form-grid"><p>Encuentra productos dentro del presupuesto que tienes en mente.</p><div class="catalog-price-fields"><label>Precio mínimo (USD)<input name="min" type="number" min="0" step="0.01" placeholder="Ej. 5" value="'+esc(catalogMinPrice)+'"></label><label>Precio máximo (USD)<input name="max" type="number" min="0" step="0.01" placeholder="Ej. 50" value="'+esc(catalogMaxPrice)+'"></label></div><button class="btn btn-primary" type="submit">Aplicar filtros</button><button class="btn btn-outline" type="button" id="resetCatalogFilters">Limpiar filtros</button></form>');$("#catalogFilterForm")?.addEventListener("submit",e=>{e.preventDefault();const fd=new FormData(e.currentTarget),min=String(fd.get("min")||"").trim(),max=String(fd.get("max")||"").trim();if(min&&Number(min)<0||max&&Number(max)<0){notify("Los precios no pueden ser negativos.");return}if(min&&max&&Number(min)>Number(max)){notify("El precio mínimo no puede superar el máximo.");return}catalogMinPrice=min;catalogMaxPrice=max;$("#modal")?.remove();document.body.classList.remove("modal-open");filter()});$("#resetCatalogFilters")?.addEventListener("click",()=>{catalogMinPrice="";catalogMaxPrice="";$("#modal")?.remove();document.body.classList.remove("modal-open");filter()})}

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
async function refreshAuth(){const version=++authRefreshVersion;profileLoaded=false;const {data,error}=await db.auth.getSession();if(version!==authRefreshVersion)return;if(error){console.error('Session refresh:',error);user=null;profile=null;profileLoaded=true;watchNotifications();updateNav();return}const sessionUser=data.session?.user||null;user=sessionUser;profile=null;if(!sessionUser){profileLoaded=true;watchNotifications();updateNav();await enforcePasswordChange();return}const result=await db.from('perfiles').select('*').eq('id',sessionUser.id).maybeSingle();if(version!==authRefreshVersion)return;if(result.error)console.error('Profile refresh:',result.error);profile=result.data||null;profileLoaded=true;const active=await registerAccountActivity();if(version!==authRefreshVersion)return;if(active)watchNotifications();updateNav();await enforcePasswordChange();}

let passwordGateActive=false;
async function enforcePasswordChange(){
 const required=user?.app_metadata?.cercasv_password_change_required===true;
 if(!required){document.getElementById("forcedPasswordChange")?.remove();if(passwordGateActive){passwordGateActive=false;document.body.style.overflow="";}return}
 if(passwordGateActive||!user)return;
 passwordGateActive=true;document.body.style.overflow="hidden";
 const root=document.createElement("div");root.id="forcedPasswordChange";
 root.style.cssText="position:fixed;inset:0;z-index:100000;background:rgba(8,18,35,.96);display:grid;place-items:center;padding:20px;overflow:auto";
 root.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="forcedPasswordTitle" style="width:min(100%,460px);background:#fff;color:#142033;border-radius:20px;padding:26px;box-shadow:0 20px 80px rgba(0,0,0,.35)"><span style="font-size:12px;font-weight:800;letter-spacing:.12em;color:#a47722">SEGURIDAD DE CUENTA</span><h2 id="forcedPasswordTitle" style="margin:10px 0">Crea tu contraseña personal</h2><p>La contraseña temporal ya cumplió su función. Antes de continuar, debes reemplazarla por una que solo tú conozcas.</p><form id="forcedPasswordForm" class="form-grid"><label>Nueva contraseña<input name="password" type="password" minlength="10" pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{10,}" autocomplete="new-password" required></label><small>Usa al menos 10 caracteres, una mayúscula, una minúscula y un número.</small><label>Confirmar contraseña<input name="confirm" type="password" minlength="10" autocomplete="new-password" required></label><p id="forcedPasswordError" role="alert" style="color:#b42318"></p><button class="btn btn-primary" type="submit">Guardar mi contraseña</button></form></section>';
 document.body.append(root);
 const form=root.querySelector("#forcedPasswordForm"),button=form.querySelector("button"),errorBox=root.querySelector("#forcedPasswordError");
 form.addEventListener("submit",async e=>{
  e.preventDefault();const values=new FormData(form),password=String(values.get("password")||""),confirmPassword=String(values.get("confirm")||"");
  if(password!==confirmPassword){errorBox.textContent="Las contraseñas no coinciden.";return}
  if(button.disabled)return;button.disabled=true;button.textContent="Actualizando…";errorBox.textContent="";
  try{
   const {error:updateError}=await db.auth.updateUser({password});
   if(updateError)throw updateError;
   const {data:completion,error:completionError}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"complete_password_change",password}});
   if(completionError||!completion?.success)throw new Error(completion?.error||completionError?.message||"No se pudo confirmar el cambio.");
   const {data:sessionData,error:refreshError}=await db.auth.refreshSession();
   if(refreshError)throw refreshError;
   user=sessionData.session?.user||user;
   root.remove();passwordGateActive=false;document.body.style.overflow="";notify("Contraseña personal guardada. Ya puedes continuar.");
  }catch(err){console.error("Forced password change:",err);errorBox.textContent=err.message||"No se pudo guardar la contraseña. Inténtalo de nuevo.";button.disabled=false;button.textContent="Guardar mi contraseña"}
 });
}

async function courierPanel(filterMode="available"){
 if(!user){authModal("login","repartidor");return}
 if(courierDispatchChannel){db.removeChannel(courierDispatchChannel);courierDispatchChannel=null}
 const activeTab=["available","active","history"].includes(filterMode)?filterMode:"available";
 modal("Centro de delivery",'<div id="courierAssignments" class="courier-workspace"><div class="courier-loading"><span class="courier-loader"></span><p>Preparando tu centro de entregas…</p></div></div>',{fullScreen:true});
 const host=$("#courierAssignments");if(!host)return;
 let isAvailable=false,rendering=false;
 const tabLabel={available:"Disponibles",active:"Mis entregas",history:"Historial"};
 const render=async()=>{
  if(rendering)return;if(!$("#courierAssignments")){if(courierOfferRefreshTimer){clearInterval(courierOfferRefreshTimer);courierOfferRefreshTimer=null}return;}
  rendering=true;
  const currentHost=$("#courierAssignments");
  if(!currentHost){rendering=false;return}
  const previousScroll=currentHost.scrollTop;
  currentHost.innerHTML='<div class="courier-loading"><span class="courier-loader"></span><p>Actualizando operaciones…</p></div>';
  if(!hasRole("repartidor")){
   currentHost.innerHTML='<section class="courier-empty-state"><div class="courier-empty-icon">🛵</div><h3>Tu cuenta no tiene el rol de repartidor</h3><p>El administrador debe habilitar el rol de repartidor antes de que puedas recibir solicitudes.</p></section>';
   rendering=false;return;
  }
  const presenceResult=await db.from("courier_presence").select("is_available").eq("user_id",user.id).maybeSingle();
  if(presenceResult.error){
   currentHost.innerHTML='<section class="courier-empty-state"><h3>No se pudo cargar tu disponibilidad</h3><p>'+esc(presenceResult.error.message)+'</p><button class="btn btn-outline" id="courierRefresh">Reintentar</button></section>';
   $("#courierRefresh")?.addEventListener("click",render);rendering=false;return;
  }
  isAvailable=!!presenceResult.data?.is_available;
  const assignmentsResult=await db.from("courier_delivery_orders").select("*").order("assigned_at",{ascending:false});
  const allAssignments=assignmentsResult.data||[];
  const activeCount=allAssignments.filter(x=>["assigned","accepted","picked_up"].includes(x.assignment_status)).length;
  const offersResult=isAvailable&&!assignmentsResult.error&&activeCount===0
   ?await db.from("delivery_offers").select("id,business_id,order_id,business_name,pickup_address,pickup_municipio,pickup_departamento,destination_municipio,destination_departamento,destination_colonia,estimated_distance_km,delivery_fee,item_count,items_summary,created_at,public_after").eq("status","open").order("created_at",{ascending:false})
   :{data:[],error:null};
  const {data:courierRatingRows}=await db.from("delivery_reviews").select("rating").eq("courier_id",user.id);
  const courierRatingCount=(courierRatingRows||[]).length;
  const courierRatingAverage=courierRatingCount?(courierRatingRows.reduce((sum,row)=>sum+Number(row.rating||0),0)/courierRatingCount).toFixed(1):null;
  const offerError=assignmentsResult.error||offersResult.error,assignmentError=assignmentsResult.error;
  const assignmentRows=activeTab==="active"?allAssignments.filter(x=>["assigned","accepted","picked_up"].includes(x.assignment_status)):activeTab==="history"?allAssignments.filter(x=>["delivered","incident","cancelled"].includes(x.assignment_status)):[];
  const offers=offersResult.data||[];
  const businessIds=[...new Set(assignmentRows.map(x=>x.business_id).filter(Boolean))];
  const orderIds=assignmentRows.map(x=>x.order_id).filter(Boolean);
  const [businessResult,orderResult]=assignmentRows.length?await Promise.all([
   db.from("negocios").select("id,nombre,telefono,direccion_texto,municipio,departamento,latitud,longitud").in("id",businessIds),
   db.from("pedidos").select("id,latitud,longitud").in("id",orderIds)
  ]):[{data:[],error:null},{data:[],error:null}];
  const businessById=new Map((businessResult.data||[]).map(x=>[String(x.id),x]));
  const orderById=new Map((orderResult.data||[]).map(x=>[String(x.id),x]));
  const deliveredCount=allAssignments.filter(x=>x.assignment_status==="delivered").length;
  const header='<section class="courier-command-header"><div class="courier-command-copy"><span class="courier-kicker">CERCASV · REPARTIDORES</span><h2>Tu jornada, bajo control.</h2><p>Encuentra servicios, organiza tus entregas y mantén cada pedido en movimiento.</p></div><div class="courier-online-card '+(isAvailable?"is-online":"is-offline")+'"><span class="courier-online-indicator"></span><div><b>'+(isAvailable?"Estás disponible":"Estás desconectado")+'</b><small>'+(isAvailable?"Puedes recibir nuevas solicitudes":"Activa tu disponibilidad para recibir pedidos")+'</small></div><button type="button" class="courier-switch" id="courierAvailability" role="switch" aria-checked="'+isAvailable+'" aria-label="Cambiar disponibilidad"><span></span></button></div></section>'+
   '<section class="courier-metrics"><article><span class="courier-metric-icon">📦</span><div><b>'+activeCount+'</b><small>En curso</small></div></article><article><span class="courier-metric-icon">✓</span><div><b>'+deliveredCount+'</b><small>Completadas</small></div></article><article><span class="courier-metric-icon">✦</span><div><b>'+offers.length+'</b><small>Oportunidades</small></div></article><article><span class="courier-metric-icon">★</span><div><b>'+(courierRatingAverage||"—")+'</b><small>'+(courierRatingCount?courierRatingCount+" valoración(es)":"Sin valoraciones")+'</small></div></article></section>'+
   '<nav class="courier-tabs" aria-label="Secciones de repartidor">'+["available","active","history"].map(tab=>'<button type="button" data-courier-tab="'+tab+'" class="'+(activeTab===tab?"is-active":"")+'"><span>'+({available:"◉",active:"▣",history:"◷"})[tab]+'</span>'+tabLabel[tab]+(tab==="available"&&offers.length?' <i>'+offers.length+'</i>':"")+'</button>').join("")+'</nav>';
  let content="";
  if(activeTab==="available"){
   if(!isAvailable){
    content='<section class="courier-empty-state courier-availability-prompt"><div class="courier-empty-icon">🛵</div><span class="courier-state-label">LISTO CUANDO TÚ LO ESTÉS</span><h3>Activa tu jornada</h3><p>Al ponerte disponible, verás las entregas publicadas para la red abierta y los equipos a los que pertenezcas.</p><button type="button" class="btn btn-primary" id="courierEnable">Activar disponibilidad</button></section>';
   }else if(offerError){
    content='<section class="courier-empty-state"><h3>No se pudieron cargar las solicitudes</h3><p>'+esc(offerError.message)+'</p><button class="btn btn-outline" id="courierRefresh">Actualizar</button></section>';
   }else if(activeCount>0){
    content='<section class="courier-empty-state courier-availability-prompt"><div class="courier-empty-icon">📦</div><span class="courier-state-label">UNA ENTREGA A LA VEZ</span><h3>Completa tu entrega actual</h3><p>Para repartir las oportunidades entre más personas, solo puedes mantener un pedido activo. Al completar o cerrar esta entrega, volverás a recibir solicitudes.</p><button type="button" class="btn btn-outline" data-courier-tab="active">Ver mi entrega</button></section>';
   }else if(!offers.length){
    content='<section class="courier-empty-state"><div class="courier-empty-icon">🔎</div><span class="courier-state-label">BUSCANDO OPORTUNIDADES</span><h3>No hay entregas disponibles</h3><p>Tu jornada está activa. Cuando un negocio publique una solicitud abierta, aparecerá aquí. Algunas entregas pueden reservarse primero para el equipo del negocio.</p><button type="button" class="btn btn-outline" id="courierRefresh">Actualizar solicitudes</button></section>';
   }else{
    content='<div class="courier-section-intro"><div><span class="courier-state-label">NUEVAS OPORTUNIDADES</span><h3>Entregas cerca de tu red</h3><p>Revisa los datos y acepta solo los servicios que puedas completar.</p></div><span class="courier-live-tag"><i></i> En vivo</span></div><div class="courier-offer-grid">'+offers.map(o=>{
     const itemList=Array.isArray(o.items_summary)?o.items_summary:[];
     const itemPreview=itemList.slice(0,3).map(x=>esc(x.nombre||"Producto")+(x.cantidad?" × "+esc(x.cantidad):"")).join(" · ");
     const pickup=[o.pickup_municipio,o.pickup_departamento].filter(Boolean).join(", ");
     const destination=[o.destination_colonia,o.destination_municipio,o.destination_departamento].filter(Boolean).join(", ");
     return '<article class="courier-offer-card"><div class="courier-offer-top"><span class="courier-offer-tag"><i></i> '+(o.public_after==null?"Equipo del negocio":new Date(o.public_after)>new Date()?"Prioridad del equipo":"Red abierta")+'</span><small>'+esc(new Date(o.created_at).toLocaleTimeString("es-SV",{hour:"2-digit",minute:"2-digit"}))+'</small></div><div class="courier-offer-business"><span class="courier-business-mark">⌂</span><div><b>'+esc(o.business_name||"Negocio CercaSV")+'</b><small>Recogida · '+esc(pickup||"Ubicación por confirmar")+'</small></div></div><div class="courier-route-preview"><div class="courier-route-line"><span class="courier-route-dot pickup"></span><div><small>RECOGER EN</small><b>'+esc(o.business_name||"Negocio")+'</b><p>'+esc(o.pickup_address||pickup||"Dirección disponible al aceptar")+'</p></div></div><div class="courier-route-line"><span class="courier-route-dot destination"></span><div><small>ENTREGAR EN</small><b>'+esc(destination||"Destino por confirmar")+'</b><p>Dirección exacta y contacto se revelan al aceptar.</p></div></div></div><div class="courier-offer-facts"><div><small>Distancia estimada</small><b>'+(o.estimated_distance_km!=null?esc(Number(o.estimated_distance_km).toFixed(1))+" km":"Por calcular")+'</b></div><div><small>Costo de envío</small><b>'+money(o.delivery_fee)+'</b></div><div><small>Artículos</small><b>'+Number(o.item_count||0)+'</b></div></div>'+(itemPreview?'<p class="courier-offer-items">'+itemPreview+(itemList.length>3?" y más":"")+'</p>':"")+'<button type="button" class="courier-accept-button" data-claim-offer="'+esc(o.id)+'"><span>Tomar esta entrega</span><b>→</b></button></article>';
    }).join("")+'</div>';
   }
  }else if(assignmentError){
   content='<section class="courier-empty-state"><h3>No se pudieron cargar tus entregas</h3><p>'+esc(assignmentError.message)+'</p><button class="btn btn-outline" id="courierRefresh">Reintentar</button></section>';
  }else if(!assignmentRows.length){
   content='<section class="courier-empty-state"><div class="courier-empty-icon">'+(activeTab==="history"?"🧾":"📍")+'</div><h3>'+(activeTab==="history"?"Todavía no tienes historial":"Todavía no tienes entregas asignadas")+'</h3><p>'+(activeTab==="history"?"Cuando completes servicios, podrás consultar aquí su historial.":"Acepta una solicitud disponible y aparecerá aquí con toda la información necesaria.")+'</p><button type="button" class="btn btn-outline" data-courier-tab="available">Ver entregas disponibles</button></section>';
  }else{
   const labels={assigned:"Asignada",accepted:"Aceptada",picked_up:"En camino",delivered:"Completada",incident:"Incidencia",cancelled:"Cancelada"};
   content='<div class="courier-section-intro"><div><span class="courier-state-label">'+(activeTab==="active"?"SERVICIOS EN CURSO":"REGISTRO DE SERVICIOS")+'</span><h3>'+(activeTab==="active"?"Mantén el ritmo.":"Tu actividad reciente.")+'</h3><p>'+(activeTab==="active"?"Cada paso actualiza el estado del pedido.":"Consulta los servicios que ya gestionaste.")+'</p></div><button type="button" class="btn btn-outline" id="courierRefresh">Actualizar</button></div><div class="courier-active-list">'+assignmentRows.map(r=>{
    const shop=businessById.get(String(r.business_id))||{};
    const destination=[r.direccion_texto,r.colonia,r.municipio,r.departamento].filter(Boolean).join(", ");
    const pickup=[shop.direccion_texto,shop.municipio,shop.departamento].filter(Boolean).join(", ");
    const destinationCoords=orderById.get(String(r.order_id));
    const customerQuery=destinationCoords?.latitud!=null&&destinationCoords?.longitud!=null?destinationCoords.latitud+","+destinationCoords.longitud:destination;
    const pickupQuery=shop.latitud!=null&&shop.longitud!=null?shop.latitud+","+shop.longitud:pickup;
    const progress=["accepted","picked_up","delivered"].indexOf(r.assignment_status);
    const steps=["Aceptada","Recogida","Entregada"];
    const progressHtml=steps.map((label,i)=>'<div class="courier-timeline-step '+(progress>=i?"is-done":"")+'"><span>'+(progress>=i?"✓":i+1)+'</span><small>'+label+'</small></div>').join("");
    const next=r.assignment_status==="assigned"?["accepted","incident"]:r.assignment_status==="accepted"?["picked_up","incident"]:r.assignment_status==="picked_up"?["delivered","incident"]:[];
    const buttons=next.map(st=>'<button type="button" class="'+(st==="incident"?"courier-secondary-action":"courier-primary-action-button")+'" data-courier-status="'+st+'" data-assignment="'+esc(r.assignment_id)+'">'+({accepted:"Aceptar servicio",picked_up:"Confirmar recogida",delivered:"Confirmar entrega",incident:"Reportar incidencia"})[st]+'</button>').join("");
    const items=(Array.isArray(r.items)?r.items:[]).map(x=>'<li><span>'+esc(x.nombre_producto)+'</span><b>'+formatQuantity(x.cantidad,x.unidad_medida)+'</b></li>').join("");
    return '<article class="courier-active-card"><div class="courier-active-card-head"><div><span class="courier-state-label">PEDIDO '+esc(String(r.order_id).slice(0,8).toUpperCase())+'</span><h3>'+esc(shop.nombre||"Entrega CercaSV")+'</h3></div><span class="courier-status-pill status-'+esc(r.assignment_status)+'">'+esc(labels[r.assignment_status]||r.assignment_status)+'</span></div><div class="courier-timeline">'+progressHtml+'</div><div class="courier-delivery-route"><section><span class="courier-route-dot pickup"></span><div><small>RECOGIDA</small><b>'+esc(shop.nombre||"Negocio")+'</b><p>'+esc(pickup||"Ubicación no disponible")+'</p>'+(pickup?'<a href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(pickupQuery)+'" target="_blank" rel="noopener noreferrer">Cómo llegar ↗</a>':"")+'</div></section><section><span class="courier-route-dot destination"></span><div><small>DESTINO</small><b>'+esc(r.nombre_receptor||"Cliente")+'</b><p>'+esc(destination||"Dirección no disponible")+'</p>'+(r.telefono_receptor?'<a href="tel:'+esc(r.telefono_receptor)+'">Llamar · '+esc(r.telefono_receptor)+'</a>':"")+(customerQuery?'<a href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(customerQuery)+'" target="_blank" rel="noopener noreferrer">Abrir ruta ↗</a>':"")+'</div></section></div>'+(r.notas_comprador?'<div class="courier-customer-note"><b>Indicaciones del cliente</b><p>'+esc(r.notas_comprador)+'</p></div>':"")+'<div class="courier-active-items"><b>Contenido del pedido</b><ul>'+(items||"<li>Detalle no disponible</li>")+'</ul></div>'+(r.assignment_status==="incident"?'<div class="courier-customer-note"><b>Incidencia</b><p>'+esc(r.assignment_notes||"Incidencia reportada al negocio")+'</p></div>':"")+'<div class="courier-active-card-foot"><small>Actualizado '+esc(new Date(r.assignment_updated_at||r.assigned_at).toLocaleString("es-SV"))+'</small>'+(buttons?'<div class="courier-active-actions">'+buttons+'</div>':r.assignment_status==="delivered"?'<div class="courier-completed-note">✓ Servicio completado</div>':"")+'</div></article>';
   }).join("")+'</div>';
  }
  currentHost.innerHTML=header+'<main class="courier-workspace-content">'+content+'</main>';
  currentHost.scrollTop=previousScroll;
  $("#courierAvailability")?.addEventListener("click",()=>toggleAvailability($("#courierAvailability")));
  $("#courierEnable")?.addEventListener("click",()=>toggleAvailability($("#courierEnable")));
  $("#courierRefresh")?.addEventListener("click",render);
  currentHost.querySelectorAll("[data-courier-tab]").forEach(button=>button.addEventListener("click",()=>courierPanel(button.dataset.courierTab)));
  currentHost.querySelectorAll("[data-claim-offer]").forEach(button=>button.addEventListener("click",async()=>{
   button.disabled=true;button.innerHTML="<span>Reservando entrega…</span>";
   const {error}=await db.rpc("cercasv_claim_delivery_offer",{p_offer_id:button.dataset.claimOffer});
   if(error){notify(error.code==="23505"?"Ya tienes una entrega activa. Complétala antes de aceptar otra.":(error.message||"Esta entrega ya no está disponible."));await render();return}
   notify("Entrega aceptada. Ya puedes consultar los datos del cliente.");courierPanel("active");
  }));
  currentHost.querySelectorAll("[data-courier-status]").forEach(button=>button.addEventListener("click",async()=>{
   const next=button.dataset.courierStatus;let note=null;
   if(next==="incident"){note=prompt("Describe qué ocurrió. Esta nota se compartirá con el negocio:");if(note===null)return;if(!note.trim()){notify("Debes describir la incidencia.");return}}
   if(next==="delivered"&&!confirm("¿Confirmas que entregaste el pedido al cliente?"))return;
   button.disabled=true;button.textContent="Guardando…";
   const {error}=await db.rpc("cercasv_update_delivery_assignment",{p_assignment_id:button.dataset.assignment,p_new_status:next,p_notes:note});
   if(error){notify(error.message||"No se pudo actualizar la entrega.");button.disabled=false;button.textContent=({accepted:"Aceptar servicio",picked_up:"Confirmar recogida",delivered:"Confirmar entrega",incident:"Reportar incidencia"})[next];return}
   notify(({accepted:"Servicio aceptado",picked_up:"Recogida confirmada",delivered:"Entrega completada",incident:"Incidencia enviada al negocio"})[next]);await render();
  }));
  rendering=false;
 };
 async function toggleAvailability(button){
  if(button){button.disabled=true}
  const next=!isAvailable;
  const payload={user_id:user.id,is_available:next,updated_at:new Date().toISOString()};
  const result=isAvailable?await db.from("courier_presence").update({is_available:false,updated_at:payload.updated_at}).eq("user_id",user.id):await db.from("courier_presence").upsert(payload,{onConflict:"user_id"});
  if(result.error){notify(result.error.message||"No se pudo actualizar tu disponibilidad.");if(button)button.disabled=false;return}
  notify(next?"Ya estás disponible para recibir entregas.":"Has pausado las nuevas solicitudes.");
  await render();
 }
 await render();
 courierDispatchChannel=db.channel("cercasv-delivery-dispatch-"+user.id)
  .on("postgres_changes",{event:"*",schema:"public",table:"delivery_offers"},()=>render())
  .on("postgres_changes",{event:"*",schema:"public",table:"delivery_assignments",filter:"courier_id=eq."+user.id},()=>{if(activeTab!=="available")render()})
  .subscribe(status=>{if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.warn("Delivery realtime status:",status)});
 courierOfferRefreshTimer=setInterval(()=>{if(activeTab==="available"&&isAvailable)render()},30000);
}

function workspaceSelector(){
 if(!user){authModal();return}
 if(!profileLoaded){notify('Estamos verificando tus permisos. Intenta de nuevo en unos segundos.');refreshAuth().then(()=>{if(user&&profileLoaded)workspaceSelector()}).catch(error=>{console.error('Workspace permissions:',error);notify('No se pudieron verificar tus permisos.')});return}
 const spaces=[
  {role:"comprador",title:"Comprar",description:"Explora negocios, gestiona tus pedidos y favoritos.",icon:"🛍️",action:()=>{activeWorkspace="comprador";activeWorkspaceTab="inicio";showPage("home");renderWorkspaceNav()}},
  ...(hasRole("vendedor")?[{role:"vendedor",title:"Mi negocio",description:"Productos, inventario, pedidos y ventas.",icon:"🏪",action:()=>{activeWorkspace="vendedor";activeWorkspaceTab="resumen";showPage("business");renderWorkspaceNav()}}]:[]),
  ...(hasRole("repartidor")?[{role:"repartidor",title:"Mis repartos",description:"Acepta entregas, confirma recogidas y reporta incidencias.",icon:"🚚",action:()=>{activeWorkspace="repartidor";activeWorkspaceTab="disponibles";courierPanel("available");renderWorkspaceNav()}}]:[]),
  ...(hasRole("admin")?[{role:"admin",title:"Administración",description:"Usuarios, negocios, catálogo y operaciones de CercaSV.",icon:"⚙️",action:()=>{activeWorkspace="admin";activeWorkspaceTab="negocios";adminPanel("shops");renderWorkspaceNav()}}]:[])
 ];
 const html='<div class="workspace-selector"><p class="workspace-intro">Elige el espacio al que quieres entrar. Solo aparecen los accesos autorizados para tu cuenta.</p><div class="workspace-grid">'+spaces.map(x=>'<button type="button" class="workspace-card" data-workspace="'+x.role+'"><span class="workspace-icon">'+x.icon+'</span><span class="workspace-copy"><b>'+x.title+'</b><small>'+x.description+'</small></span><span class="workspace-arrow">›</span></button>').join("")+'</div><p class="workspace-footnote">Una sola cuenta, varios espacios. Tus permisos no cambian al seleccionar una opción.</p></div>';
 modal("Tus espacios CercaSV",html,{fullScreen:true});
 const root=$("#modal .modal-content");
 root?.querySelectorAll("[data-workspace]").forEach(button=>button.addEventListener("click",()=>{const target=spaces.find(x=>x.role===button.dataset.workspace);if(!target)return;$("#modal")?.remove();document.body.classList.remove("modal-open");target.action()}));
}
function courierGuideModal(){
 const sections=[
  ["1. Activa tu disponibilidad","Solo mientras estés listo para recibir solicitudes. Puedes desactivarla cuando termines tu jornada."],
  ["2. Revisa antes de aceptar","Comprueba negocio, punto de recogida, zona de destino, distancia estimada, costo de envío y resumen de productos. La dirección completa y el teléfono se muestran después de aceptar."],
  ["3. Acepta una entrega","La primera aceptación confirmada por el servidor obtiene el pedido. Si otro repartidor ya lo tomó, la solicitud dejará de estar disponible."],
  ["4. Confirma la recogida","Cuando tengas el pedido físicamente contigo, confirma la recogida. Ese paso informa al comprador y al negocio que el pedido va en camino."],
  ["5. Completa o reporta","Confirma la entrega solo cuando el comprador reciba el pedido. Si surge un problema, registra una incidencia con información clara."],
  ["6. Cuida tu reputación","El comprador puede valorar la entrega una vez completada. Tu promedio aparece en el centro de repartidor."]
 ];
 modal("Guía del repartidor",'<div class="courier-guide">'+sections.map(([title,description])=>'<article><b>'+title+'</b><p>'+description+'</p></article>').join("")+'<p class="courier-guide-note">El costo de envío que aparece en la solicitud es el importe cobrado al cliente. No representa automáticamente tu pago o ganancia como repartidor.</p></div>');
}
async function workspaceMoreMenu(){
 const groups=[];
 const add=(group,title,description,icon,action)=>{let g=groups.find(x=>x.title===group);if(!g){g={title,items:[]};groups.push(g)}g.items.push({title,description,icon,action})};
 if(activeWorkspace==="vendedor"){
  let shops=[];try{shops=await getAccessibleBusinesses()}catch(error){notify("No se pudieron cargar las opciones del negocio: "+error.message);return}
  const shop=shops.find(x=>String(x.id)===selectedBusinessId(shops));
  const role=shop?._membershipRole||"";
  if(!shop){add("Tu negocio","Registrar negocio","Envía la solicitud para abrir tu tienda.","🏪",()=>sellerPanel())}
  else{
   if(["owner","admin","operator","orders","finance"].includes(role))add("Gestión del negocio","Estadísticas","Ventas, pedidos, productos y rendimiento por periodo.","📊",()=>sellerAnalytics(shop,30));
   if(["owner","admin"].includes(role))add("Gestión del negocio","Colaboradores","Administra permisos y habilita repartidores para tu negocio.","👥",()=>manageBusinessMembers(shop,document.querySelector("#pageScreen")));
   if(["owner","admin","operator","inventory","finance"].includes(role))add("Inventario y compras","Movimientos de inventario","Consulta entradas, ventas, mermas, ajustes y existencias.","↕",()=>inventoryHistoryModal(shop));
   if(["owner","admin","operator","inventory"].includes(role))add("Inventario y compras","Comprar a proveedores","Registra compras y suma existencias al inventario.","📦",async()=>{const {data,error}=await db.from("productos").select("*").eq("negocio_id",shop.id).order("nombre");if(error){notify("No se pudieron cargar los productos: "+error.message);return}supplierPurchaseModal(shop,document.querySelector("#pageScreen"),data||[])});
   if(["owner","admin"].includes(role))add("Presentación y configuración","Personalizar tienda","Actualiza identidad, datos, ubicación, horarios y métodos de entrega.","🎨",()=>editBusinessStore(shop,document.querySelector("#pageScreen")));
   add("Presentación y configuración","Ver tienda pública","Comprueba cómo ven tu negocio los compradores.","◉",()=>openStore(shop.id));
   if(["owner","admin","operator","orders","finance"].includes(role))add("Presentación y configuración","Gestión de pedidos y reparto",role==="finance"?"Consulta pedidos y estados sin modificarlos.":"Revisa solicitudes, estados y modalidad de despacho.","🚚",()=>sellerOrders(shop,{readOnly:role==="finance"}));
  }
  add("Tu cuenta","Mi cuenta","Datos personales y seguridad de acceso.","♙",()=>showPage("account"));
  add("Tu cuenta","Cambiar de espacio","Accede a los demás roles habilitados en tu cuenta.","⋯",()=>workspaceSelector());
 }else if(activeWorkspace==="admin"){
  add("Administración","Control de cuentas","Actividad, suspensiones y reactivaciones.","♙",()=>adminPanel("accounts"));
  add("Administración","Entorno de pruebas","Herramientas para preparar pruebas controladas.","🧪",()=>adminPanel("qa"));
  add("Tu cuenta","Mi cuenta","Datos personales y seguridad de acceso.","♙",()=>showPage("account"));
  add("Tu cuenta","Cambiar de espacio","Accede a los demás roles habilitados.","⋯",()=>workspaceSelector());
 }else if(activeWorkspace==="repartidor"){
  add("Ayuda y operación","Cómo funciona el reparto","Guía de disponibilidad, aceptación, recogida, entrega e incidencias.","ⓘ",()=>courierGuideModal());
  add("Ayuda y operación","Seguridad y privacidad","La dirección completa y el teléfono del cliente se muestran solo después de aceptar.","🛡️",()=>courierGuideModal());
  add("Tu cuenta","Mi cuenta","Datos personales y seguridad de acceso.","♙",()=>showPage("account"));
  add("Tu cuenta","Cambiar de espacio","Accede a los demás roles habilitados.","⋯",()=>workspaceSelector());
 }
 const html='<div class="workspace-more-menu">'+groups.map(group=>'<section class="workspace-more-group"><h3>'+esc(group.title)+'</h3><div>'+group.items.map((item,index)=>'<button type="button" class="workspace-more-item" data-more-group="'+groups.indexOf(group)+'" data-more-index="'+index+'"><span class="workspace-more-icon">'+item.icon+'</span><span class="workspace-more-copy"><b>'+esc(item.title)+'</b><small>'+esc(item.description)+'</small></span><span class="workspace-more-arrow">›</span></button>').join("")+'</div></section>').join("")+'</div>';
 modal("Más opciones",html,{fullScreen:true});
 const root=$("#modal .modal-content");
 root?.querySelectorAll("[data-more-index]").forEach(button=>button.addEventListener("click",async()=>{
  const item=groups[Number(button.dataset.moreGroup)]?.items[Number(button.dataset.moreIndex)];if(!item)return;
  $("#modal")?.remove();document.body.classList.remove("modal-open");
  try{await item.action()}catch(error){console.error("Workspace more menu:",error);notify("No se pudo abrir esta sección: "+error.message)}
 }));
}
function renderWorkspaceNav(){
 const nav=$("#bottomNav");if(!nav)return;
 const configs={
  comprador:[
   ["inicio","Inicio","⌂",()=>showPage("home")],
   ["pedidos","Pedidos","▣",()=>ordersModal()],
   ["favoritos","Favoritos","♡",()=>favoritesModal()],
   ["cuenta","Cuenta","♙",()=>showPage("account")],
   ["espacios","Espacios","⋯",()=>workspaceSelector()]
  ],
  vendedor:[
   ["resumen","Resumen","▦",()=>showPage("business")],
   ["pedidos","Pedidos","▣",async()=>{try{const shops=await getAccessibleBusinesses(),shop=shops.find(x=>String(x.id)===selectedBusinessId(shops));if(!shop){sellerPanel();return}const role=shop._membershipRole||"unknown";if(!["owner","admin","operator","orders","finance"].includes(role)){notify("Tu rol no tiene permiso para consultar los pedidos.");return}sellerOrders(shop,{readOnly:role==="finance"})}catch(e){notify("No se pudieron cargar los pedidos: "+e.message)}}],
   ["productos","Productos","＋",async()=>{await showPage("business");const heading=document.querySelector(".business-products-heading");if(heading)heading.scrollIntoView({behavior:"smooth",block:"start"});else notify("El catálogo estará disponible cuando tu tienda esté aprobada.")}],
   ["inventario","Inventario","↕",async()=>{try{const shops=await getAccessibleBusinesses(),shop=shops.find(x=>String(x.id)===selectedBusinessId(shops));if(!shop){sellerPanel();return}const role=shop._membershipRole||"unknown";if(!["owner","admin","operator","inventory","finance"].includes(role)){notify("Tu rol no tiene permiso para consultar el inventario.");return}inventoryHistoryModal(shop)}catch(e){notify("No se pudo abrir el inventario: "+e.message)}}],
   ["mas","Más","⋯",()=>workspaceMoreMenu()]
  ],
  repartidor:[
   ["disponibles","Disponibles","◉",()=>courierPanel("available")],
   ["activas","Mis entregas","🚚",()=>courierPanel("active")],
   ["historial","Historial","◷",()=>courierPanel("history")],
   ["cuenta","Cuenta","♙",()=>showPage("account")],
   ["mas","Más","⋯",()=>workspaceMoreMenu()]
  ],
  admin:[
   ["negocios","Negocios","⌂",()=>adminPanel("shops")],
   ["pedidos","Pedidos","▣",()=>adminPanel("orders")],
   ["usuarios","Usuarios","♙",()=>adminPanel("users")],
   ["productos","Productos","▤",()=>adminPanel("products")],
   ["mas","Más","⋯",()=>workspaceMoreMenu()]
  ]
 };
 const config=configs[activeWorkspace]||configs.comprador;
 nav.style.gridTemplateColumns="repeat("+config.length+",minmax(0,1fr))";
 nav.innerHTML=config.map(([key,label,icon])=>'<button type="button" class="bottom-tab '+(key===activeWorkspaceTab?"active":"")+'" data-workspace-tab="'+key+'" aria-label="'+label+'" aria-current="'+(key===activeWorkspaceTab?"page":"false")+'"><span class="bottom-tab-icon" aria-hidden="true">'+icon+'</span><span>'+label+'</span></button>').join("");
 nav.querySelectorAll("[data-workspace-tab]").forEach(button=>{
  const item=config.find(x=>x[0]===button.dataset.workspaceTab);if(!item)return;
  button.addEventListener("click",async()=>{activeWorkspaceTab=item[0];renderWorkspaceNav();$("#modal")?.remove();document.body.classList.remove("modal-open");try{await item[3]()}catch(error){console.error("Workspace navigation:",error);notify("No se pudo abrir esta sección. Inténtalo de nuevo.")}});
 });
 nav.dataset.workspace=activeWorkspace;
}

function updateNav(){
 const login=$("#loginBtn");
 if(login){login.textContent=user?"Mis espacios":"Ingresar";login.title=user?"Cambiar de espacio":"Ingresar";login.onclick=()=>user?workspaceSelector():authModal();}
 const seller=$("#sellerBtn");
 if(seller){seller.hidden=!!user;seller.textContent="Vender";seller.onclick=()=>user?workspaceSelector():authModal();}
 const cartButton=$("#cartBtn");if(cartButton)cartButton.onclick=cartModal;
 if(!user){activeWorkspace="comprador";activeWorkspaceTab="inicio"}
 else if(activeWorkspace==="vendedor"&&!hasRole("vendedor"))activeWorkspace="comprador";
 else if(activeWorkspace==="repartidor"&&!hasRole("repartidor"))activeWorkspace="comprador";
 else if(activeWorkspace==="admin"&&!hasRole("admin"))activeWorkspace="comprador";
 renderWorkspaceNav();
 updateNotificationBadge();saveCart();
}
function passwordRecoveryRequestModal(){
 modal("Solicitar recuperación de cuenta",'<form id="passwordRecoveryRequestForm" class="form-grid"><p>Escribe el correo asociado a tu cuenta. Administración revisará la solicitud y verificará tu identidad usando los datos de contacto que ya estén registrados.</p><label>Correo electrónico<input name="email" type="email" autocomplete="email" placeholder="tu@correo.com" required maxlength="254"></label><p id="passwordRecoveryRequestMessage" role="status" aria-live="polite"></p><button class="btn btn-primary" type="submit">Enviar solicitud</button><button class="btn btn-outline" type="button" id="backToLoginFromRecovery">Volver a ingresar</button></form>');
 $("#backToLoginFromRecovery")?.addEventListener("click",()=>authModal("login"));
 $("#passwordRecoveryRequestForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),message=$("#passwordRecoveryRequestMessage");
  const email=String(new FormData(form).get("email")||"").trim().toLowerCase();
  if(!email)return;if(button.disabled)return;button.disabled=true;button.textContent="Enviando solicitud…";message.textContent="";
  try{
   const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"create_request",email}});
   if(error||!data?.success)throw new Error(data?.error||error?.message||"No se pudo registrar la solicitud.");
   form.innerHTML='<div class="recovery-request-success"><span>✓</span><h3>Solicitud recibida</h3><p>Si los datos corresponden a una cuenta, administración podrá revisar la solicitud. No recibirás un enlace automático por correo.</p><p>Para proteger tu cuenta, la revisión puede requerir una verificación adicional.</p><button class="btn btn-primary" type="button" id="recoveryRequestDone">Entendido</button></div>';
   $("#recoveryRequestDone")?.addEventListener("click",()=>authModal("login"));
  }catch(err){console.error("Password recovery request:",err);message.textContent=err.message||"No se pudo enviar la solicitud.";button.disabled=false;button.textContent="Reintentar";}
 });
}
function authModal(mode="login"){
 const isRegister=mode==="registro";
 modal(isRegister?"Crear cuenta CercaSV":"Ingresar a CercaSV",'<form id="authForm" class="form-grid"><p class="auth-account-note">Usa una sola cuenta para comprar, vender, repartir o administrar. Después de ingresar, CercaSV mostrará únicamente los espacios autorizados para ti.</p><label>Correo electrónico<input name="email" type="email" required autocomplete="email" placeholder="tu@correo.com"></label><label>Contraseña<input name="password" type="password" minlength="6" required autocomplete="'+(isRegister?"new-password":"current-password")+'" placeholder="Tu contraseña"></label>'+(isRegister?'<label>Nombre completo<input name="nombre" required autocomplete="name"></label>':'')+'<button class="btn btn-primary" type="submit">'+(isRegister?"Crear cuenta":"Ingresar")+'</button><button class="btn btn-outline" type="button" id="switchAuth">'+(isRegister?"Ya tengo cuenta":"Crear cuenta")+'</button>'+(isRegister?"":'<button class="btn btn-outline" type="button" id="forgotPassword">¿Olvidaste tu contraseña? Solicitar recuperación</button>')+'</form>');
 $("#switchAuth")?.addEventListener("click",()=>authModal(isRegister?"login":"registro"));
 if(!isRegister)$("#forgotPassword")?.addEventListener("click",passwordRecoveryRequestModal);
 $("#authForm").onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');if(button.disabled)return;
  const fd=new FormData(form),email=String(fd.get("email")||"").trim().toLowerCase(),password=String(fd.get("password")||"");
  button.disabled=true;button.textContent=isRegister?"Creando cuenta…":"Ingresando…";
  try{
   let result;if(isRegister)result=await db.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+window.location.pathname,data:{nombre_completo:String(fd.get("nombre")||"").trim(),rol:"comprador"}}});else result=await db.auth.signInWithPassword({email,password});
   if(result.error){const code=result.error.code||"",message=result.error.message||"";if(code==="over_email_send_rate_limit"||message.toLowerCase().includes("email rate limit"))notify("Se alcanzó el límite de correos de confirmación. Espera antes de volver a intentarlo o configura SMTP.");else if(code==="invalid_credentials"||message.toLowerCase().includes("invalid login credentials"))notify("Correo o contraseña incorrectos. Revisa los datos o contacta con administración para recuperar el acceso.");else notify(message);return}
   if(isRegister&&result.data.user&&Array.isArray(result.data.user.identities)&&result.data.user.identities.length===0){notify("Ese correo ya está registrado. Inicia sesión.");return}
   if(isRegister&&!result.data.session){$("#modal").remove();confirmationModal(email);return}
   if(!isRegister&&result.data.user&&!result.data.user.email_confirmed_at){await db.auth.signOut();user=null;profile=null;updateNav();$("#modal").remove();confirmationModal(email);notify("Confirma tu correo antes de iniciar sesión.");return}
   $("#modal").remove();await refreshAuth();notify(isRegister?"Cuenta creada.":"Sesión iniciada.");
   if(!passwordGateActive){if(isRegister)showPage("account");else workspaceSelector();}
  }catch(error){console.error("Authentication:",error);notify("No se pudo completar la operación. Comprueba tu conexión e inténtalo más tarde.");}
  finally{if(button.isConnected){button.disabled=false;button.textContent=isRegister?"Crear cuenta":"Ingresar";}}
 };
}
function confirmationModal(email,audience="cliente"){
modal("Confirma tu correo",'<p>Te enviamos un enlace de confirmación a <b>'+esc(email)+'</b>. Abre ese enlace para activar tu cuenta.</p><button class="btn btn-primary" id="resendConfirmation">Reenviar correo</button><button class="btn btn-outline" id="backToLogin">Volver a ingresar</button>');
if($("#resendConfirmation"))$("#resendConfirmation").onclick=async()=>{const {error}=await db.auth.resend({type:"signup",email,options:{emailRedirectTo:window.location.origin+window.location.pathname}});if(error)notify(error.message);else notify("Si el correo puede reenviarse, recibirás un nuevo enlace.");};
if($("#backToLogin"))$("#backToLogin").onclick=()=>authModal("login",audience);
}
async function handlePasswordRecovery(){
 const params=new URLSearchParams(window.location.search);
 const hash=new URLSearchParams(window.location.hash.slice(1));
 const tokenHash=params.get("token_hash");
 const isTokenHashRecovery=params.get("type")==="recovery"&&!!tokenHash;
 const isLegacyRecovery=hash.get("type")==="recovery";
 const cleanRecoveryUrl=()=>history.replaceState(null,"",window.location.pathname);
 const showRetry=message=>{
  modal("Enlace de recuperación",'<p>'+esc(message)+'</p><button class="btn btn-primary" id="retryRecovery">Solicitar otro enlace</button>');
  $("#retryRecovery")?.addEventListener("click",()=>{cleanRecoveryUrl();authModal("login")});
 };
 const showPasswordForm=()=>{
  modal("Crear nueva contraseña",'<form id="newPasswordForm" class="form-grid"><label>Nueva contraseña<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><button class="btn btn-primary" type="submit">Guardar contraseña</button></form>');
  $("#newPasswordForm")?.addEventListener("submit",async e=>{
   e.preventDefault();
   const form=e.currentTarget,button=form.querySelector("button"),password=String(new FormData(form).get("password")||"");
   if(button.disabled)return;
   button.disabled=true;button.textContent="Actualizando…";
   const {error}=await db.auth.updateUser({password});
   if(error){notify(error.message||"No se pudo actualizar la contraseña.");button.disabled=false;button.textContent="Guardar contraseña";return}
   const {error:signOutError}=await db.auth.signOut();
   if(signOutError)console.error("Recovery sign out:",signOutError);
   user=null;profile=null;updateNav();cleanRecoveryUrl();$("#modal")?.remove();
   notify("Contraseña actualizada. Ya puedes ingresar con tu nueva contraseña.");
  });
 };
 if(params.has("error")||hash.has("error")){
  const message=params.get("error_description")||hash.get("error_description")||"El enlace no es válido o expiró.";
  showRetry(message.replace(/\+/g," "));
  return;
 }
 if(isTokenHashRecovery){
  modal("Verificar recuperación",'<p>Por seguridad, el enlace todavía no se ha utilizado. Pulsa el botón para verificarlo y continuar con el cambio de contraseña.</p><button class="btn btn-primary" id="confirmRecovery">Continuar con la recuperación</button>');
  $("#confirmRecovery")?.addEventListener("click",async()=>{
   const button=$("#confirmRecovery");if(!button||button.disabled)return;
   button.disabled=true;button.textContent="Verificando enlace…";
   const {data,error}=await db.auth.verifyOtp({token_hash:tokenHash,type:"recovery"});
   if(error||!data?.session){
    console.error("Recovery verification:",error);
    showRetry(error?.message||"No se pudo verificar el enlace. Solicita uno nuevo.");
    return;
   }
   cleanRecoveryUrl();
   showPasswordForm();
  });
  return;
 }
 if(isLegacyRecovery){
  const {data,error}=await db.auth.getSession();
  if(error||!data.session){showRetry("La sesión de recuperación no está activa. Solicita un enlace nuevo e inténtalo otra vez.");return}
  showPasswordForm();
 }
}
function accountMenu(){showPage("account")}
async function adminSetShop(shopId,nextStatus){
 if(!user||!hasRole("admin")){notify("Acceso exclusivo de administrador.");return}
 if(!["aprobado","rechazado"].includes(nextStatus)){notify("Estado de negocio no válido.");return}
 const action=nextStatus==="aprobado"?"aprobar":"rechazar";
 if(!confirm("¿Confirmas "+action+" esta solicitud?"))return;
 const {data,error}=await db.from("negocios").update({estado:nextStatus}).eq("id",shopId).eq("estado","pendiente").select("id").maybeSingle();
 if(error){console.error("Admin business review:",error);notify("No se pudo "+action+" el negocio: "+error.message);return}
 if(!data){notify("La solicitud ya no está pendiente. Actualizando el panel.");await adminPanel();return}
 notify(nextStatus==="aprobado"?"Negocio aprobado correctamente.":"Solicitud de negocio rechazada.");
 await adminPanel();
}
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
 if(failure){notify("No se pudo cargar el panel: "+failure.error.message);return}
 const {data:recoveryData,error:recoveryLoadError}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"list_requests"}});
 if(recoveryLoadError)console.error("Password recovery requests:",recoveryLoadError);
 const recoveryRequests=recoveryData?.requests||[];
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
 const orderStatusGroups=[["recibido","Nuevos"],["aceptado","Aceptados"],["preparando","Preparando"],["en_camino","En camino"],["listo_recoger","Listos para recoger"],["costo_acordado","Costo acordado"],["despachado","Despachados"],["entregado","Entregados"],["recogido","Recogidos"],["recibido_comprador","Recibidos por comprador"],["cancelado","Cancelados"]];
 const orderStatusHtml=orderStatusGroups.map(([key,label])=>({key,label,count:orders.filter(o=>o.estado===key).length})).filter(x=>x.count>0).map(x=>'<div class="admin-status-item"><b>'+x.count+'</b><span>'+x.label+'</span></div>').join("");
 const activeProducts=items.filter(p=>p.activo),outOfStock=activeProducts.filter(p=>Number(p.stock)<=0),pendingShops=shops.filter(x=>x.estado==="pendiente"),approvedShops=shops.filter(x=>x.estado==="aprobado");
 const operationalSummary='<section class="admin-operations-summary"><div class="admin-operations-heading"><div><h3>Pulso operativo</h3><p>Lectura de los últimos '+orders.length+' pedidos cargados y del catálogo actual.</p></div></div><div class="admin-operations-metrics"><article><b>'+pendingShops.length+'</b><span>Negocios por revisar</span></article><article><b>'+approvedShops.length+'</b><span>Negocios aprobados</span></article><article><b>'+activeProducts.length+'</b><span>Productos activos</span></article><article><b>'+outOfStock.length+'</b><span>Activos sin existencias</span></article></div><div class="admin-status-breakdown"><h4>Pedidos por estado</h4>'+(orderStatusHtml||'<p>No hay pedidos en los últimos registros cargados.</p>')+'</div><small>El resumen de pedidos está limitado a los últimos 100 registros consultados; no representa el histórico completo.</small></section>';
 const content='<div class="admin-dashboard">'+operationalSummary+'<div class="business-metrics business-metrics-enhanced admin-metrics"><div><strong>'+users.length+'</strong><small>Usuarios</small></div><div><strong>'+shops.filter(x=>x.estado==="pendiente").length+'</strong><small>Solicitudes pendientes</small></div><div><strong>'+items.length+'</strong><small>Productos</small></div><div><strong>'+orders.length+'</strong><small>Pedidos recientes</small></div></div><div class="admin-tabs" role="tablist"><button type="button" class="active" data-admin-tab="shops">Negocios ('+shops.length+')</button><button type="button" data-admin-tab="users">Usuarios ('+users.length+')</button><button type="button" data-admin-tab="products">Productos ('+items.length+')</button><button type="button" data-admin-tab="orders">Pedidos ('+orders.length+')</button><button type="button" data-admin-tab="qa">Entorno QA</button><button type="button" data-admin-tab="accounts">Cuentas ('+accounts.length+')</button><button type="button" data-admin-tab="recovery">Recuperaciones ('+recoveryRequests.filter(x=>x.status==="pending").length+')</button></div><div id="adminTabContent"><section data-admin-panel="shops"><h3>Solicitudes y negocios</h3>'+(shopHtml||'<p>No hay negocios registrados.</p>')+'</section><section data-admin-panel="users" hidden><h3>Usuarios registrados</h3><input id="adminUserSearch" type="search" placeholder="Buscar por nombre, correo o rol"><div id="adminUsersList">'+(userHtml||'<p>No hay usuarios.</p>')+'</div></section><section data-admin-panel="products" hidden><h3>Catálogo completo</h3>'+(productHtml||'<p>No hay productos.</p>')+'</section><section data-admin-panel="orders" hidden><h3>Pedidos recientes</h3><p>Se muestran los últimos '+orders.length+' pedidos.</p>'+(orderHtml||'<p>Aún no hay pedidos.</p>')+'</section><section data-admin-panel="accounts" hidden><h3>Control de inactividad</h3><p>Política definida: suspender a los 30 días y programar eliminación a los 45 días. Las cuentas de administrador quedan excluidas.</p><p>El procesamiento automático todavía está pendiente de activar; aquí puedes revisar actividad y reactivar cuentas suspendidas.</p>'+(accountHtml||'<p>No hay cuentas registradas para seguimiento.</p>')+'</section><section data-admin-panel="recovery" hidden><h3>Solicitudes de recuperación</h3><p>Verifica la identidad con el teléfono que ya consta en la cuenta o mediante verificación presencial. Nunca uses un número proporcionado en la propia solicitud.</p><div id="adminRecoveryList"></div></section><section data-admin-panel="qa" hidden><h3>Cuentas temporales de prueba</h3><p>Genera las ocho identidades QA. Se crean con correo confirmado y contraseña aleatoria porque example.com no recibe mensajes.</p><p><strong>Importante:</strong> guarda las contraseñas que aparezcan. No se podrán recuperar por email.</p><button type="button" class="btn btn-primary" id="provisionQaUsers">Crear cuentas QA</button><div id="qaProvisionResult" aria-live="polite"></div></section></div></div>';
 const root=$("#modal .modal-content");if(!root)return;root.innerHTML=content;
 const recoveryHost=$("#adminRecoveryList");if(recoveryHost)recoveryHost.innerHTML=recoveryHtml||"<p>No hay solicitudes de recuperación.</p>";
 root.querySelectorAll("[data-admin-tab]").forEach(btn=>btn.onclick=()=>{root.querySelectorAll("[data-admin-tab]").forEach(x=>x.classList.toggle("active",x===btn));root.querySelectorAll("[data-admin-panel]").forEach(x=>x.hidden=x.dataset.adminPanel!==btn.dataset.adminTab)});
 if(initialTab!=="shops")root.querySelector('[data-admin-tab="'+initialTab+'"]')?.click();
 $("#adminUserSearch")?.addEventListener("input",e=>{const q=e.target.value.trim().toLowerCase();root.querySelectorAll("[data-user-search]").forEach(row=>row.hidden=!row.dataset.userSearch.includes(q))});
 root.querySelectorAll("[data-reset-user]").forEach(button=>button.onclick=async()=>{
  if(!user||!hasRole("admin")){notify("Acceso exclusivo de administrador.");return}
  const target=users.find(p=>String(p.id)===String(button.dataset.resetUser));
  if(!target?.correo){notify("Esta cuenta no tiene un correo disponible.");return}
  if(!confirm("Generar una contraseña temporal para "+target.correo+"? La contraseña actual dejará de funcionar."))return;
  button.disabled=true;button.textContent="Generando…";
  const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"reset_password",user_id:target.id}});
  if(error||!data?.success){
   notify("No se pudo restablecer la contraseña: "+(data?.error||error?.message||"Error desconocido"));
   button.disabled=false;button.textContent="Reintentar";return;
  }
  const output=document.createElement("div");
  output.className="admin-reset-result";
  const title=document.createElement("strong");title.textContent="Contraseña temporal generada";
  const note=document.createElement("p");note.textContent="Entrégala al usuario por un canal privado. Esta contraseña se muestra una sola vez.";
  const value=document.createElement("code");value.textContent=data.temporary_password;
  const copy=document.createElement("button");copy.type="button";copy.className="btn btn-primary";copy.textContent="Copiar contraseña";
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(data.temporary_password);copy.textContent="Copiada";}catch{notify("No se pudo copiar automáticamente. Selecciona la contraseña.");}};
  output.append(title,note,value,copy);
  button.closest(".admin-user-row")?.append(output);
  button.textContent="Contraseña generada";notify("Contraseña restablecida. Entrégala al usuario de forma privada.");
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
 root.querySelectorAll("[data-recovery-reject]").forEach(button=>button.onclick=async()=>{
  if(!confirm("¿Rechazar esta solicitud de recuperación?"))return;button.disabled=true;
  const {data,error}=await db.functions.invoke("cercasv-admin-password-reset",{body:{action:"reject_request",request_id:button.closest(".recovery-request-row")?.dataset.requestId||button.getAttribute("data-recovery-reject")}});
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
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(data.temporary_password);copy.textContent="Copiada";}catch{notify("No se pudo copiar automáticamente. Selecciona la contraseña.");}};
  output.append(title,note,value,copy);row?.append(output);button.remove();notify("Contraseña temporal generada. Entrégala por un canal privado.");
 });
 root.querySelectorAll("[data-approve]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.approve,"aprobado"));
 root.querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>adminSetShop(b.dataset.reject,"rechazado"));
 root.querySelectorAll("[data-reactivate-account]").forEach(b=>b.onclick=async()=>{if(!confirm("¿Reactivar esta cuenta y reiniciar su periodo de inactividad?"))return;const {error}=await db.from("cuentas_estado").update({estado:"activa",ultima_actividad:new Date().toISOString(),suspendida_en:null,eliminacion_programada_en:null,actualizada_en:new Date().toISOString()}).eq("usuario_id",b.dataset.reactivateAccount);if(error){notify("No se pudo reactivar: "+error.message);return}notify("Cuenta reactivada.");adminPanel()});
}
function hasRoleForProfile(p,role){const target=String(role||'').trim().toLowerCase();return String(p?.rol||'').trim().toLowerCase()===target||(Array.isArray(p?.roles)&&p.roles.some(value=>String(value||'').trim().toLowerCase()===target))}

function changePasswordModal(){
 if(!user?.email){notify("Inicia sesión para cambiar tu contraseña.");return}
 modal("Cambiar contraseña",'<form id="changePasswordForm" class="form-grid"><p>Confirma tu contraseña actual y define una nueva clave para tu cuenta.</p><label>Contraseña actual<input name="current" type="password" autocomplete="current-password" required></label><label>Nueva contraseña<input name="password" type="password" minlength="10" pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{10,}" autocomplete="new-password" required></label><small>Usa al menos 10 caracteres, una mayúscula, una minúscula y un número.</small><label>Confirmar nueva contraseña<input name="confirm" type="password" minlength="10" autocomplete="new-password" required></label><p id="changePasswordError" role="alert"></p><button class="btn btn-primary" type="submit">Actualizar contraseña</button></form>');
 $("#changePasswordForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),values=new FormData(form);
  const current=String(values.get("current")||""),password=String(values.get("password")||""),confirmPassword=String(values.get("confirm")||""),errorBox=$("#changePasswordError");
  if(password!==confirmPassword){errorBox.textContent="Las nuevas contraseñas no coinciden.";return}
  if(!/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{10,}$/.test(password)){errorBox.textContent="La nueva contraseña no cumple los requisitos.";return}
  if(button.disabled)return;button.disabled=true;button.textContent="Verificando…";errorBox.textContent="";
  try{
   const {data:verified,error:verifyError}=await db.auth.signInWithPassword({email:user.email,password:current});
   if(verifyError||verified.user?.id!==user.id)throw new Error("La contraseña actual no es correcta.");
   const {data:updated,error:updateError}=await db.auth.updateUser({password});
   if(updateError||!updated.user)throw updateError||new Error("No se pudo actualizar la contraseña.");
   const {error:refreshError}=await db.auth.refreshSession();if(refreshError)throw refreshError;
   await refreshAuth();$("#modal")?.remove();document.body.classList.remove("modal-open");notify("Tu contraseña se actualizó correctamente.");
  }catch(err){console.error("Change password:",err);errorBox.textContent=err.message||"No se pudo cambiar la contraseña.";button.disabled=false;button.textContent="Actualizar contraseña";}
 });
}
function profilePanel(){if(!user){authModal();return}const name=profile?.nombre_completo||user.user_metadata?.nombre_completo||"",phone=user.user_metadata?.telefono||"";modal("Mis datos personales",'<form id="profileForm" class="form-grid"><div class="profile-form-intro"><b>Información personal</b><small>Mantén tus datos actualizados para facilitar tus compras y entregas.</small></div><label>Nombre completo<input name="nombre" value="'+esc(name)+'" required maxlength="100" autocomplete="name"></label><label>Teléfono de contacto<input name="telefono" type="tel" value="'+esc(phone)+'" maxlength="25" autocomplete="tel" placeholder="Ej. 7000 0000"></label><label>Correo electrónico<input value="'+esc(user.email||"")+'" type="email" disabled></label><p>El correo se mantiene protegido. Para cambiarlo se necesita un proceso de confirmación por correo.</p><button type="button" class="btn btn-outline" id="changePasswordBtn">Cambiar contraseña</button><button class="btn btn-primary" id="saveProfileBtn">Guardar cambios</button></form>');$("#changePasswordBtn")?.addEventListener("click",changePasswordModal);$("#profileForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),nombre=String(f.get("nombre")||"").trim(),telefono=String(f.get("telefono")||"").trim(),btn=$("#saveProfileBtn");if(!nombre){notify("Escribe tu nombre completo.");return}btn.disabled=true;btn.textContent="Guardando…";const {data,error}=await db.from("perfiles").update({nombre_completo:nombre}).eq("id",user.id).select("id").maybeSingle();if(error||!data){notify("No se pudo guardar el nombre"+(error?": "+error.message:". No se encontró tu perfil."));btn.disabled=false;btn.textContent="Guardar cambios";return}const authUpdate=await db.auth.updateUser({data:{nombre_completo:nombre,telefono}});if(authUpdate.error){notify("El nombre se guardó, pero no se pudo guardar el teléfono: "+authUpdate.error.message);btn.disabled=false;btn.textContent="Guardar cambios";return}profile={...(profile||{}),nombre_completo:nombre};user=authUpdate.data.user||user;updateNav();showPage("account");notify("Datos personales actualizados.")}}
function unitLabel(unit){return unit==="libra"?"lb":"unidad"}function unitStep(p){return (p?.unidad_medida||"unidad")==="libra"?0.5:1}function formatQuantity(q,unit){const value=Number(q)||0;return new Intl.NumberFormat("es-SV",{maximumFractionDigits:3}).format(value)+(unit==="libra"?" lb":value===1?" unidad":" unidades")}function addCart(id){const p=findCachedProduct(id);if(!p)return;let row=cart.find(x=>x.id===id);const step=unitStep(p);if(row)row.qty=Math.min(Number((row.qty+step).toFixed(3)),p.stock);else cart.push({id,qty:step,name:p.nombre,price:p.precio,stock:p.stock,business:p.negocios?.nombre,unit:p.unidad_medida||"unidad"});saveCart();notify("Producto agregado al carrito")}
function cartModal(){if(!cart.length){modal("Tu carrito",'<p>Tu carrito está vacío. Explora el catálogo y agrega productos.</p>');return}modal("Tu carrito",'<div id="cartRows">'+cart.map(x=>'<div class="cart-row"><div><b>'+esc(x.name)+'</b><small>'+money(x.price)+' · '+esc(x.business)+'</small></div><div><button data-minus="'+x.id+'">−</button> '+formatQuantity(x.qty,x.unit)+' <button data-plus="'+x.id+'">+</button> <button data-remove="'+x.id+'">×</button></div></div>').join("")+'</div><p class="total">Total productos: <b>'+money(cart.reduce((n,x)=>n+x.price*x.qty,0))+'</b></p><button class="btn btn-primary" id="checkout">Continuar compra</button>');$("#cartRows").querySelectorAll("[data-minus]").forEach(b=>b.onclick=()=>qty(b.dataset.minus,-1));$("#cartRows").querySelectorAll("[data-plus]").forEach(b=>b.onclick=()=>qty(b.dataset.plus,1));$("#cartRows").querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{cart=cart.filter(x=>x.id!==b.dataset.remove);saveCart();cartModal()});if($("#checkout"))$("#checkout").onclick=()=>user?checkout():authModal()}
function qty(id,d){let p=cart.find(x=>x.id===id);if(!p)return;const step=p.unit==="libra"?0.5:1;p.qty=Number((p.qty+d*step).toFixed(3));if(p.qty<=0)cart=cart.filter(x=>x.id!==id);else p.qty=Math.min(p.qty,p.stock);saveCart();cartModal()}
async function addressPanel(){if(!user){authModal();return}const {data,error}=await db.from("direcciones_entrega").select("*").eq("usuario_id",user.id).order("predeterminada",{ascending:false});if(error){notify("No se pudieron cargar direcciones: "+error.message);return}modal("Mis direcciones",'<div id="addresses">'+(data||[]).map(a=>'<article class="address-card"><b>'+esc(a.etiqueta)+'</b> '+(a.predeterminada?'· Predeterminada':'')+'<p>'+esc(a.departamento)+', '+esc(a.municipio)+' · '+esc(a.colonia||"")+'</p><p>'+esc(a.direccion)+'</p><button data-edit="'+a.id+'">Editar</button> <button data-del="'+a.id+'">Eliminar</button></article>').join("")+'</div><button class="btn btn-primary" id="newAddress">＋ Agregar dirección</button>');if($("#newAddress"))$("#newAddress").onclick=()=>addressForm();$("#addresses").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>addressForm((data||[]).find(a=>a.id===b.dataset.edit)));$("#addresses").querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{const {error}=await db.from("direcciones_entrega").delete().eq("id",b.dataset.del).eq("usuario_id",user.id);if(error)notify(error.message);else addressPanel()})}
function addressForm(a={}){modal(a.id?"Editar dirección":"Nueva dirección",'<form id="addressForm" class="form-grid"><label>Etiqueta<input name="etiqueta" value="'+esc(a.etiqueta||"Casa")+'" required></label><label>Departamento<input name="departamento" value="'+esc(a.departamento||"Cabañas")+'" required></label><label>Municipio<input name="municipio" value="'+esc(a.municipio||"Ilobasco")+'" required></label><label>Colonia<input name="colonia" value="'+esc(a.colonia||"")+'"></label><label>Dirección<input name="direccion" value="'+esc(a.direccion||"")+'" required></label><label>Referencias<textarea name="referencias">'+esc(a.referencias||"")+'</textarea></label><div id="map" class="map-box"></div><p>Selecciona el punto en el mapa o usa tu ubicación. Se guardan coordenadas solo si las eliges.</p><button type="button" id="locate" class="btn btn-outline">Usar mi ubicación</button><label><input type="checkbox" name="predeterminada" '+(a.predeterminada?"checked":"")+'> Dirección predeterminada</label><button class="btn btn-primary">Guardar dirección</button></form>');
let lat=a.latitud||13.8417,lng=a.longitud||-89.36,marker;const map=L.map("map").setView([lat,lng],13);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(map);function place(x,y){lat=x;lng=y;if(marker)marker.setLatLng([x,y]);else marker=L.marker([x,y]).addTo(map)}if(a.latitud&&a.longitud)place(lat,lng);map.on("click",e=>place(e.latlng.lat,e.latlng.lng));if($("#locate"))$("#locate").onclick=()=>navigator.geolocation?.getCurrentPosition(pos=>{lat=pos.coords.latitude;lng=pos.coords.longitude;map.setView([lat,lng],16);place(lat,lng)},()=>notify("No se pudo obtener ubicación. Revisa el permiso del navegador."));$("#addressForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),payload={usuario_id:user.id,etiqueta:f.get("etiqueta"),departamento:f.get("departamento"),municipio:f.get("municipio"),colonia:f.get("colonia"),direccion:f.get("direccion"),referencias:f.get("referencias"),predeterminada:f.has("predeterminada"),latitud:marker?lat:null,longitud:marker?lng:null};if(payload.predeterminada)await db.from("direcciones_entrega").update({predeterminada:false}).eq("usuario_id",user.id);let res=a.id?await db.from("direcciones_entrega").update(payload).eq("id",a.id).eq("usuario_id",user.id):await db.from("direcciones_entrega").insert(payload);if(res.error){notify(res.error.message);return}$("#modal").remove();notify("Dirección guardada")}}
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
 const cards=shopOptions.map(shop=>{const first=shop.methods.includes("delivery")?"delivery":shop.methods[0];return '<article class="checkout-shop-method"><b>'+esc(shop.nombre)+'</b><label>Método<select data-shop-method="'+esc(shop.id)+'">'+shop.methods.map(m=>'<option value="'+esc(m)+'" '+(m===first?'selected':'')+'>'+esc(labels[m]||m)+'</option>').join("")+'</select></label><small data-method-note="'+esc(shop.id)+'">'+(first==="recogida"?"Sin costo; recoge directamente en la tienda.":first==="encomienda"?"El vendedor indicará empresa y costo después.":"Tarifa por carretera: $1.00 + $0.50 por kilómetro.")+'</small></article>'}).join("");
 modal("Confirmar compra",'<div class="checkout-summary"><div class="checkout-hero"><span class="checkout-hero-icon">⌂</span><div><strong>Tu compra, a tu manera</strong><p>Elige cómo recibir cada pedido. Cada tienda prepara su propio envío.</p></div></div><div class="checkout-items">'+cart.map(x=>'<div><span>'+esc(x.name)+' × '+formatQuantity(x.qty,x.unit)+'</span><b>'+money(Number(x.price)*Number(x.qty))+'</b></div>').join("")+'</div><div class="checkout-subtotal"><span>Subtotal de productos</span><b>'+money(subtotal)+'</b></div><div class="checkout-section-heading"><span>01</span><div><b>Cómo recibirás tu compra</b><small>Selecciona una opción para cada tienda</small></div></div><div class="checkout-shop-methods">'+cards+'</div><div class="checkout-section-heading"><span>02</span><div><b>Dirección de referencia</b><small>Necesaria para delivery y encomienda</small></div></div><label class="checkout-address-label">Dirección<select id="checkoutAddress">'+addressOptions+'</select></label><div id="checkoutAddressInfo" class="checkout-address-info"></div><label>Indicaciones (opcional)<textarea id="checkoutNotes" maxlength="500" placeholder="Ej. llamar al llegar…"></textarea></label><div class="checkout-payment"><span class="checkout-payment-icon">$</span><div><b>Pago contraentrega</b><span>Pagarás directamente al recibir tu compra.</span></div></div><p class="checkout-shipping-note">El costo de delivery se calcula por carretera. La encomienda se cotiza después y necesitará tu confirmación.</p><div class="checkout-processing" id="checkoutProgress" hidden><span class="checkout-spinner"></span><div><b id="checkoutProgressTitle">Preparando tu compra</b><small id="checkoutProgressText">Estamos validando los datos de tus pedidos.</small></div></div><button class="btn btn-primary checkout-confirm-button" id="placeOrder"><span>Confirmar compra</span><span aria-hidden="true">→</span></button></div>');
 const addressSelect=$("#checkoutAddress"),addressInfo=$("#checkoutAddressInfo"),place=$("#placeOrder");
 const selectedAddress=()=>addresses.find(a=>String(a.id)===String(addressSelect?.value));
 const selectedMethods=()=>shopOptions.map(shop=>({negocio_id:shop.id,metodo:$("#modal [data-shop-method='"+shop.id+"']")?.value}));
 const updateAddress=()=>{const a=selectedAddress(),needs=selectedMethods().some(x=>x.metodo!=="recogida"),point=!!(a?.latitud!=null&&a?.longitud!=null);if(addressInfo)addressInfo.innerHTML=a?'<span>'+esc([a.departamento,a.municipio,a.colonia].filter(Boolean).join(" · "))+'</span><small>'+(needs?(point?"Ubicación en mapa guardada":"Marca la ubicación en el mapa para delivery o encomienda."):"La recogida no necesita dirección ni ubicación.")+'</small>':(!needs?'<small>Recogida en local: no necesitas guardar una dirección.</small>':addressError?'<small>No se pudieron cargar tus direcciones. Intenta nuevamente.</small>':'<small>Selecciona una dirección para delivery o encomienda.</small>');if(place){place.disabled=needs&&(!a||!point);place.textContent=place.disabled?"Dirección o ubicación pendiente":"Confirmar compra"}};
 $("#modal").querySelectorAll("[data-shop-method]").forEach(sel=>sel.onchange=()=>{const note=$("#modal [data-method-note='"+sel.dataset.shopMethod+"']");if(note)note.textContent=sel.value==="recogida"?"Sin costo; recoge directamente en la tienda.":sel.value==="encomienda"?"El vendedor indicará empresa y costo después.":"Tarifa por carretera: $1.00 + $0.50 por kilómetro.";updateAddress()});
 addressSelect?.addEventListener("change",updateAddress);updateAddress();
 place.onclick=async()=>{const addr=selectedAddress(),methods=selectedMethods(),needsAddress=methods.some(x=>x.metodo!=="recogida");if(needsAddress&&addressError){notify("No se pudieron cargar tus direcciones: "+addressError.message);return}if(needsAddress&&!addr){notify("Selecciona una dirección para delivery o encomienda.");return}if(needsAddress&&(addr.latitud==null||addr.longitud==null)){notify("Marca la ubicación de tu dirección.");return}place.disabled=true;const progress=$("#checkoutProgress"),progressTitle=$("#checkoutProgressTitle"),progressText=$("#checkoutProgressText");if(progress){progress.hidden=false;progress.classList.remove("checkout-processing-error")}const hasDelivery=methods.some(x=>x.metodo==="delivery");if(progressTitle)progressTitle.textContent=hasDelivery?"Calculando rutas y preparando pedidos":"Registrando tus pedidos";if(progressText)progressText.textContent="No cierres esta ventana. Estamos validando la compra.";place.innerHTML="<span class=\"checkout-spinner\"></span><span>Procesando compra…</span>";const {data,error}=await db.functions.invoke("crear-compra-cercasv",{body:{addressId:addr?.id||null,items:valid,methods,notes:$("#checkoutNotes").value.trim()||null}}).catch(error=>({data:null,error}));if(error||data?.error){const message=data?.error||error?.message||"No se pudo registrar la compra.";if(progress){progress.classList.add("checkout-processing-error");progressTitle.textContent="No se pudo completar";progressText.textContent=message}notify(message);place.disabled=false;place.innerHTML="<span>Intentar nuevamente</span><span aria-hidden=\"true\">↻</span>";return}const created=data?.orders||[];if(!created.length){const message="No recibimos confirmación del servidor. Revisa Mis pedidos antes de volver a intentarlo.";if(progress){progress.classList.add("checkout-processing-error");progressTitle.textContent="No recibimos confirmación";progressText.textContent=message}notify(message);place.disabled=false;place.innerHTML="<span>Revisar compra</span><span aria-hidden=\"true\">↻</span>";return}cart=[];saveCart();modal("Compra confirmada",'<div class="checkout-success"><div class="checkout-success-icon">✓</div><h3>¡Tu compra fue registrada!</h3><p>Se generó un pedido por tienda. El pago es contraentrega.</p><div class="checkout-created-orders">'+created.map((o,i)=>'<article><b>Pedido '+(i+1)+' · '+esc(String(o.pedido_id).slice(0,8))+'</b><div><span>Entrega</span><span>'+esc(labels[o.metodo_entrega])+'</span></div><div><span>Envío</span><span>'+(o.metodo_entrega==="encomienda"?"Pendiente de cotización":money(o.costo_envio))+'</span></div><div class="checkout-order-total"><b>Total inicial</b><b>'+money(o.total)+(o.metodo_entrega==="encomienda"?" + encomienda pendiente":"")+'</b></div></article>').join("")+'</div><button class="btn btn-primary" id="viewCreatedOrders">Ver mis pedidos</button></div>');$("#viewCreatedOrders")?.addEventListener("click",ordersModal)};
}
 async function ordersModal(){
 if(!user)return authModal();
 const {data,error}=await db.from("pedidos").select("*,negocios(nombre),detalle_pedido(*)").eq("comprador_id",user.id).order("creado_en",{ascending:false});
 if(error){notify("No se pudieron cargar tus pedidos: "+error.message);return}
 const orders=data||[];
 const deliveryOrderIds=orders.filter(o=>o.metodo_entrega==="delivery"&&o.estado==="entregado").map(o=>o.id);
 const {data:deliveryAssignments}=deliveryOrderIds.length?await db.from("delivery_assignments").select("id,order_id,courier_id,status").in("order_id",deliveryOrderIds).eq("status","delivered"):({data:[]});
 const assignmentByOrder=new Map((deliveryAssignments||[]).map(x=>[String(x.order_id),x]));
 const deliveryAssignmentIds=(deliveryAssignments||[]).map(x=>x.id);
 const {data:deliveryReviews}=deliveryAssignmentIds.length?await db.from("delivery_reviews").select("assignment_id,rating").in("assignment_id",deliveryAssignmentIds):({data:[]});
 const reviewByAssignment=new Map((deliveryReviews||[]).map(x=>[String(x.assignment_id),x]));
 const methods={
  delivery:{title:"Delivery",steps:["recibido","aceptado","preparando","en_camino","entregado"],labels:{recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado"}},
  recogida:{title:"Recogida en local",steps:["recibido","aceptado","preparando","listo_recoger","recogido"],labels:{recibido:"Recibido",aceptado:"Aceptado",preparando:"Preparando",listo_recoger:"Listo para recoger",recogido:"Recogido"}},
  encomienda:{title:"Encomienda",steps:["recibido","aceptado","costo_acordado","despachado","recibido_comprador"],labels:{recibido:"Recibido",aceptado:"Aceptado",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por ti"}}
 };
 const commonLabels={cancelado:"Cancelado"};
 const renderOrder=o=>{
  const method=methods[o.metodo_entrega]||methods.delivery,status=String(o.estado||"recibido"),idx=method.steps.indexOf(status);
  const category=status==="cancelado"?"cancelados":["entregado","recogido","recibido_comprador"].includes(status)?"completados":["en_camino","listo_recoger","despachado"].includes(status)?"en-ruta":["preparando","costo_acordado"].includes(status)?"preparacion":"pendientes";
  const statusLabel=method.labels[status]||commonLabels[status]||status;
  const progress=status==="cancelado"?'<div class="order-progress cancelled"><span>Pedido cancelado</span></div>':'<div class="order-progress"><ol>'+method.steps.map((step,i)=>'<li class="'+(i<idx?"done":i===idx?"current":"")+'"><span>'+(i<idx?"✓":i+1)+'</span><small>'+method.labels[step]+'</small></li>').join("")+'</ol></div>';
  const parcelInfo=o.metodo_entrega==="encomienda"?'<p>'+(o.estado_envio==="pendiente_cotizacion"?"La tienda está preparando la propuesta de empresa y costo.":o.estado_envio==="pendiente_confirmacion"?"La tienda propuso "+money(o.costo_envio)+" con "+esc(o.empresa_encomienda||"la empresa indicada")+". Revisa la propuesta y confirma para continuar.":'Empresa: '+esc(o.empresa_encomienda||"Por confirmar")+' · Envío: '+money(o.costo_envio))+'</p>'+(o.estado_envio==="pendiente_confirmacion"?'<button class="btn btn-primary" data-confirm-parcel="'+esc(o.id)+'">Aceptar costo de encomienda</button>':""):"";
  const destinationInfo=o.metodo_entrega!=="recogida"?(()=>{
   const lines=[o.nombre_receptor&&("Recibe: "+o.nombre_receptor),[o.direccion_texto,o.colonia].filter(Boolean).join(" · "),[o.municipio,o.departamento].filter(Boolean).join(", "),o.referencias&&("Referencia: "+o.referencias)].filter(Boolean);
   return lines.length?'<div class="buyer-destination-info"><b>Destino del pedido</b>'+lines.map(line=>'<span>'+esc(line)+'</span>').join("")+'</div>':"";
  })():"";
  const confirmReceipt=(o.metodo_entrega==="recogida"&&status==="listo_recoger")||(o.metodo_entrega==="encomienda"&&status==="despachado");
  const receiptLabel=o.metodo_entrega==="recogida"?"Confirmar que recogí mi pedido":"Confirmar que recibí mi encomienda";
  const details=(o.detalle_pedido||[]).map(d=>'<span>'+esc(d.nombre_producto)+' × '+formatQuantity(d.cantidad,d.unidad_medida)+'</span>').join("");
  const deliveryAssignment=o.metodo_entrega==="delivery"&&status==="entregado"?assignmentByOrder.get(String(o.id)):null;
  const deliveryReview=deliveryAssignment?reviewByAssignment.get(String(deliveryAssignment.id)):null;
  const courierRatingBlock=deliveryAssignment?(deliveryReview?'<div class="buyer-courier-rating"><span>Tu valoración del repartidor</span><b>'+("★".repeat(Number(deliveryReview.rating))+"☆".repeat(5-Number(deliveryReview.rating)))+'</b></div>':'<button type="button" class="btn btn-outline buyer-rate-courier" data-rate-courier="'+esc(deliveryAssignment.id)+'">Calificar repartidor</button>'):"";
  const shippingSummary=o.metodo_entrega==="encomienda"?(o.estado_envio==="pendiente_cotizacion"?" · Envío pendiente de cotización":o.estado_envio==="pendiente_confirmacion"?" · Envío propuesto: "+money(o.costo_envio):" · Envío acordado: "+money(o.costo_envio)):" · Envío "+money(o.costo_envio);
  return '<article class="order-card buyer-order" data-order-category="'+category+'"><div class="buyer-order-head"><b>Pedido '+esc(String(o.id).slice(0,8))+'</b><span class="status">'+esc(statusLabel)+'</span></div><p><b>'+esc(o.negocios?.nombre||"Tienda")+'</b> · '+money(o.total)+shippingSummary+'</p><div class="buyer-shipping-info"><b>'+method.title+'</b>'+parcelInfo+'</div>'+destinationInfo+progress+'<div class="buyer-order-products"><b>Productos</b>'+details+'</div>'+courierRatingBlock+'<small>'+new Date(o.creado_en).toLocaleString("es-SV")+'</small>'+(confirmReceipt?'<button class="btn btn-primary" data-confirm-receipt="'+esc(o.id)+'">'+receiptLabel+'</button>':"")+(status==="recibido"?'<button class="btn btn-outline" data-cancel="'+esc(o.id)+'">Cancelar pedido</button>':"")+'</article>';
 };
 const filters=[["todos","Todos"],["pendientes","Pendientes"],["preparacion","En preparación"],["en-ruta","Pendientes de entrega"],["completados","Completados"],["cancelados","Cancelados"]];
 modal("Mis pedidos",'<div class="orders-toolbar"><span id="buyerOrdersCount">'+orders.length+' pedido(s)</span><button class="btn btn-outline" id="refreshBuyerOrders">Actualizar</button></div>'+(orders.length?'<nav class="buyer-order-filters" aria-label="Filtrar pedidos">'+filters.map(([key,label],i)=>'<button type="button" class="buyer-order-filter '+(i===0?'active':'')+'" data-order-filter="'+key+'" aria-pressed="'+(i===0?'true':'false')+'">'+label+'</button>').join("")+'</nav><div id="buyerOrdersList">'+orders.map(renderOrder).join("")+'</div><p id="buyerOrdersEmpty" class="buyer-orders-empty" hidden>No hay pedidos en esta categoría.</p>':'<div class="buyer-orders-first"><div class="big">🛍️</div><h3>Todavía no has realizado compras</h3><p>Cuando hagas un pedido, aquí podrás revisar su estado, los productos, la entrega y las actualizaciones de la tienda.</p><button type="button" class="btn btn-primary" id="buyerExploreCatalog">Explorar catálogo</button></div>'));
 $("#refreshBuyerOrders")?.addEventListener("click",()=>ordersModal());
 $("#buyerExploreCatalog")?.addEventListener("click",()=>{$("#modal")?.remove();document.body.classList.remove("modal-open");showPage("home")});
 $("#modal").querySelectorAll("[data-order-filter]").forEach(button=>button.addEventListener("click",()=>{
  const selected=button.dataset.orderFilter;
  $("#modal").querySelectorAll("[data-order-filter]").forEach(item=>{const active=item===button;item.classList.toggle("active",active);item.setAttribute("aria-pressed",String(active))});
  let visible=0;
  $("#modal").querySelectorAll(".buyer-order").forEach(card=>{const show=selected==="todos"||card.dataset.orderCategory===selected;card.hidden=!show;if(show)visible++});
  $("#buyerOrdersCount").textContent=visible+" de "+orders.length+" pedido(s)";
  $("#buyerOrdersEmpty").hidden=visible!==0;
 }));
 $("#modal").querySelectorAll("[data-rate-courier]").forEach(button=>button.addEventListener("click",()=>{
  const assignmentId=button.dataset.rateCourier;
  modal("Calificar repartidor",'<form id="courierRatingForm" class="form-grid"><p>Tu opinión ayuda a mejorar la confianza en CercaSV.</p><label>Calificación<select name="rating" required><option value="5">5 · Excelente</option><option value="4">4 · Muy bueno</option><option value="3">3 · Bueno</option><option value="2">2 · Regular</option><option value="1">1 · Malo</option></select></label><label>Comentario (opcional)<textarea name="comment" rows="3" maxlength="600" placeholder="Cuéntanos cómo fue la entrega."></textarea></label><button class="btn btn-primary" type="submit">Enviar valoración</button></form>');
  $("#courierRatingForm")?.addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,submit=form.querySelector("button"),fd=new FormData(form);submit.disabled=true;submit.textContent="Enviando…";const {error}=await db.rpc("cercasv_rate_delivery_courier",{p_assignment_id:assignmentId,p_rating:Number(fd.get("rating")),p_comment:String(fd.get("comment")||"").trim()||null});if(error){notify(error.message||"No se pudo guardar la valoración.");submit.disabled=false;submit.textContent="Enviar valoración";return}notify("Gracias. Tu valoración quedó registrada.");ordersModal()});
 }));
 $("#modal").querySelectorAll("[data-cancel]").forEach(b=>b.onclick=async()=>{if(!confirm("¿Cancelar este pedido y devolver el stock?"))return;b.disabled=true;const {error}=await db.rpc("cancelar_pedido_comprador",{p_pedido_id:b.dataset.cancel});if(error){notify(error.message);b.disabled=false}else{notify("Pedido cancelado");ordersModal()}});
 $("#modal").querySelectorAll("[data-confirm-parcel]").forEach(b=>b.onclick=async()=>{b.disabled=true;b.textContent="Confirmando costo…";const {error}=await db.rpc("confirmar_costo_encomienda",{p_pedido_id:b.dataset.confirmParcel});if(error){notify(error.message||"No se pudo confirmar el costo.");b.disabled=false;b.textContent="Aceptar costo de encomienda"}else{notify("Costo de encomienda acordado.");ordersModal()}});
 $("#modal").querySelectorAll("[data-confirm-receipt]").forEach(b=>b.onclick=async()=>{if(!confirm("¿Confirmas que recibiste tu pedido?"))return;b.disabled=true;b.textContent="Registrando recepción…";const {error}=await db.rpc("confirmar_recepcion_pedido",{p_pedido_id:b.dataset.confirmReceipt});if(error){notify(error.message||"No se pudo registrar la recepción.");b.disabled=false;b.textContent="Confirmar recepción"}else{notify("Recepción registrada correctamente.");ordersModal()}});
}
async function getAccessibleBusinesses(){
 if(!user)return [];
 const {data:memberships,error:membershipError}=await db.from("business_memberships").select("business_id,role,active").eq("user_id",user.id).eq("active",true);
 if(membershipError)throw membershipError;
 const ids=[...new Set((memberships||[]).map(x=>x.business_id).filter(Boolean))];
 const {data:owned,error:ownedError}=await db.from("negocios").select("id").eq("propietario_id",user.id);
 if(ownedError)throw ownedError;
 const allIds=[...new Set([...ids,...(owned||[]).map(x=>x.id)])];
 if(!allIds.length)return [];
 const {data:shops,error}=await db.from("negocios").select("*").in("id",allIds).order("creado_en",{ascending:false});
 if(error)throw error;
 const roleByBusiness=new Map((memberships||[]).map(x=>[String(x.business_id),x.role]));
 return (shops||[]).map(shop=>({...shop,_membershipRole:roleByBusiness.get(String(shop.id))||(String(shop.propietario_id)===String(user.id)?"owner":"unknown")}));
}
function selectedBusinessId(shops){
 const saved=localStorage.getItem("cercasv_active_business");
 return shops.some(x=>String(x.id)===String(saved))?String(saved):String(shops[0]?.id||"");
}
async function sellerPanel(){if(!user){authModal();return}let shops;try{shops=await getAccessibleBusinesses()}catch(error){notify("No se pudieron cargar tus negocios: "+error.message);return}const activeId=selectedBusinessId(shops);const shop=shops.find(x=>String(x.id)===activeId);if(!shop){
const deps=["Ahuachapán","Santa Ana","Sonsonate","Chalatenango","La Libertad","San Salvador","Cuscatlán","La Paz","Cabañas","San Vicente","Usulután","San Miguel","Morazán","La Unión"];
const towns=["Ilobasco","Sensuntepeque","Tejutepeque","Dolores","Guacotecti","Cinquera","Jutiapa","San Isidro","Victoria"];
modal("Solicitar tienda",'<form id="shopForm" class="form-grid"><label>Nombre del negocio<input name="nombre" required maxlength="100"></label><label>Descripción<textarea name="descripcion" maxlength="600"></textarea></label><label>Categoría<select name="categoria" required><option value="">Selecciona categoría</option>'+["Tecnología","Ropa y calzado","Hogar","Comida","Belleza","Artesanías","Hobbies y más","Otros"].map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>Departamento<select name="departamento" required>'+deps.map(x=>'<option '+(x==="Cabañas"?"selected":"disabled")+'>'+x+'</option>').join("")+'</select><small>Prueba piloto: Cabañas está habilitado por ahora.</small></label><label>Municipio<select name="municipio" required>'+towns.map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>Teléfono de contacto<input name="telefono" type="tel" required></label><label>Dirección escrita del local<input name="direccion_texto" maxlength="300" placeholder="Calle, avenida, local o punto de referencia" required></label><label>Horario de atención<textarea name="horario_atencion" maxlength="500" required placeholder="Ej. Lunes a sábado, 7:00 a. m. a 5:00 p. m."></textarea></label><fieldset class="delivery-method-choices"><legend>Métodos de entrega disponibles</legend><label><input type="checkbox" name="metodos" value="recogida" checked> Recogida en local</label><label><input type="checkbox" name="metodos" value="delivery" checked> Delivery</label><label><input type="checkbox" name="metodos" value="encomienda"> Envío por encomienda</label><small>El costo de encomienda lo indicarás al preparar cada pedido.</small></fieldset><label>Ubicación del negocio</label><div id="shopMap" style="height:240px;border-radius:12px;overflow:hidden"></div><small>Arrastra el marcador hasta el local. La ubicación se guarda automáticamente.</small><button class="btn btn-primary">Enviar solicitud</button></form>');
let map=null,marker=null,lat=13.8417,lng=-88.936;
if(window.L){map=L.map("shopMap").setView([lat,lng],13);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap"}).addTo(map);marker=L.marker([lat,lng],{draggable:true}).addTo(map);setTimeout(()=>map.invalidateSize(),200)}
$("#shopForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);if(!f.getAll("metodos").length){notify("Selecciona al menos un método de entrega.");return}const point=marker?marker.getLatLng():{lat:lat,lng:lng};const payload={propietario_id:user.id,nombre:f.get("nombre"),descripcion:f.get("descripcion"),categoria:f.get("categoria"),departamento:f.get("departamento"),municipio:f.get("municipio"),latitud:point.lat,longitud:point.lng,telefono:f.get("telefono"),direccion_texto:f.get("direccion_texto").trim(),horario_atencion:f.get("horario_atencion").trim(),modalidad_atencion:(f.getAll("metodos").includes("delivery")&&f.getAll("metodos").includes("recogida")?"ambas":f.getAll("metodos").includes("delivery")?"delivery":"recogida"),metodos_entrega:f.getAll("metodos"),estado:"pendiente"};const {error}=await db.from("negocios").insert(payload);if(error){notify("No se pudo enviar: "+error.message);return}notify("Solicitud enviada para revisión");$("#modal").remove()};
return}if(shop.estado!=="aprobado"){modal("Tu tienda",'<p>Estado: <b>'+esc(shop.estado)+'</b></p><p>Cuando la tienda sea aprobada podrás publicar productos.</p>');return}showPage("business");return}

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
 const form=$("#productForm"),input=$("#productImageFiles"),preview=$("#productGalleryPreview");let keep=[...existing],files=[],previewUrls=[];const unitSelect=form.elements.namedItem("unidad_medida"),stockField=form.elements.namedItem("stock");unitSelect?.addEventListener("change",()=>{if(stockField)stockField.step=unitSelect.value==="libra"?"0.5":"1"});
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
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveProductBtn");btn.disabled=true;btn.textContent="Guardando…";const fd=new FormData(form),unit=inventoryOnly?(p.unidad_medida||"unidad"):String(fd.get("unidad_medida")||"unidad"),stock=Number(fd.get("stock"));if(!Number.isFinite(stock)||stock<0||(unit==="unidad"&&!Number.isInteger(stock))||(unit==="libra"&&Math.abs(stock*2-Math.round(stock*2))>1e-8)){notify(unit==="libra"?"Las existencias deben avanzar en medias libras.":"Las existencias deben ser un número entero.");btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}const payload={negocio_id:shop.id,nombre:inventoryOnly?p.nombre:String(fd.get("nombre")).trim(),descripcion:inventoryOnly?(p.descripcion||""):(fd.get("descripcion")||""),precio:inventoryOnly?Number(p.precio):Number(fd.get("precio")),stock,unidad_medida:unit,categoria_id:inventoryOnly?(p.categoria_id||null):(fd.get("categoria_id")||null),activo:inventoryOnly?Boolean(p.activo):fd.has("activo")};
 const productId=p.id||crypto.randomUUID(),oldImages=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];let urls=[...keep],uploadedPaths=[];
 for(let i=0;i<files.length;i++){const file=files[i],ext=file.type.split("/")[1].replace("jpeg","jpg"),path=shop.id+"/"+productId+"/"+Date.now()+"-"+i+"."+ext;const {data:uploaded,error}=await db.storage.from("productos").upload(path,file,{contentType:file.type,cacheControl:"31536000",upsert:false});if(error){if(uploadedPaths.length)await db.storage.from("productos").remove(uploadedPaths);notify("No se pudo subir una fotografía: "+error.message);btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}uploadedPaths.push(uploaded.path);urls.push(db.storage.from("productos").getPublicUrl(uploaded.path).data.publicUrl)}
 payload.imagenes=urls.slice(0,5);payload.imagen_url=payload.imagenes[0]||null;
 const res=p.id?await db.from("productos").update(payload).eq("id",p.id).eq("negocio_id",shop.id):await db.from("productos").insert({...payload,id:productId});
 if(res.error){if(uploadedPaths.length)await db.storage.from("productos").remove(uploadedPaths);notify("No se pudo guardar el producto: "+res.error.message);btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}
 const removedImages=oldImages.filter(url=>!payload.imagenes.includes(url));if(removedImages.length){const cleanup=await cleanupUnreferencedProductImages(removedImages,p.id||null,shop.id);if(cleanup.skipped)console.info("CercaSV: algunas imágenes antiguas se conservaron porque no fue posible verificar que estuvieran libres.");}
 previewUrls.forEach(URL.revokeObjectURL);storeCache.clear();$("#modal")?.remove();document.body.classList.remove("modal-open");notify("Producto guardado con "+urls.length+" fotografía(s)");await load();if($("#bottomBusiness")?.classList.contains("active"))await renderBusinessPage($("#pageScreen"))
 };
}
async function sellerAnalytics(shop,days=30){
 modal("Estadísticas de tu tienda",'<div class="seller-analytics-loading">Calculando el rendimiento de tu tienda…</div>',{fullScreen:true});
 const since=new Date();since.setDate(since.getDate()-days);since.setHours(0,0,0,0);
 const {data,error}=await db.from("pedidos").select("id,estado,subtotal,total,creado_en,detalle_pedido(nombre_producto,cantidad,total_linea,unidad_medida)").eq("negocio_id",shop.id).gte("creado_en",since.toISOString()).order("creado_en",{ascending:false}).limit(1000);
 if(error){notify("No se pudieron cargar las estadísticas: "+error.message);return}
 const orders=data||[],valid=orders.filter(o=>o.estado!=="cancelado"),completed=orders.filter(o=>["entregado","recogido","recibido_comprador"].includes(o.estado)),pending=orders.filter(o=>["recibido","aceptado","preparando","en_camino","listo_recoger","costo_acordado","despachado"].includes(o.estado)),revenue=completed.reduce((n,o)=>n+Number(o.subtotal||0),0),average=completed.length?revenue/completed.length:0;
 const products={};orders.forEach(o=>{if(o.estado==="cancelado")return;(o.detalle_pedido||[]).forEach(d=>{const key=d.nombre_producto||"Producto",unit=d.unidad_medida||"unidad";if(!products[key])products[key]={qty:0,total:0,unit};products[key].qty+=Number(d.cantidad||0);products[key].total+=Number(d.total_linea||0)})});
 const top=Object.entries(products).sort((a,b)=>b[1].qty-a[1].qty).slice(0,5),daysMap={};
 for(let i=days-1;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const key=d.toLocaleDateString("en-CA");daysMap[key]=0}
 completed.forEach(o=>{const key=new Date(o.creado_en).toLocaleDateString("en-CA");if(key in daysMap)daysMap[key]+=Number(o.subtotal||0)});
 const peak=Math.max(1,...Object.values(daysMap));
 const chart=Object.entries(daysMap).map(([key,value],i)=>'<div class="seller-chart-col" title="'+esc(new Date(key+"T12:00:00").toLocaleDateString("es-SV"))+' · '+money(value)+'"><div class="seller-chart-bar" style="height:'+Math.max(value?4:0,Math.round(value/peak*100))+'%"></div><small>'+((days<=7||i%Math.ceil(days/7)===0)?esc(new Date(key+"T12:00:00").toLocaleDateString("es-SV",{day:"2-digit",month:"short"})):"")+'</small></div>').join("");
 const label=days+" días";
 const body='<div class="seller-analytics"><div class="seller-analytics-head"><div><b>'+esc(shop.nombre)+'</b><p>Resumen de los últimos '+label+'</p></div><select id="sellerStatsRange" aria-label="Periodo de estadísticas"><option value="7" '+(days===7?"selected":"")+'>7 días</option><option value="30" '+(days===30?"selected":"")+'>30 días</option><option value="90" '+(days===90?"selected":"")+'>90 días</option></select></div><div class="seller-stats-grid"><article><small>Ventas completadas</small><strong>'+money(revenue)+'</strong><span>Sin incluir el costo de envío</span></article><article><small>Pedidos recibidos</small><strong>'+orders.length+'</strong><span>'+valid.length+' no cancelados</span></article><article><small>Por atender</small><strong>'+pending.length+'</strong><span>En proceso o nuevos</span></article><article><small>Ticket promedio</small><strong>'+money(average)+'</strong><span>Por pedido entregado</span></article></div><section class="seller-stats-section"><h3>Ventas por día</h3><p>Ingresos de productos en pedidos entregados, sin incluir envío</p><div class="seller-chart">'+chart+'</div></section><section class="seller-stats-section"><h3>Productos más vendidos</h3>'+(top.length?'<div class="seller-top-products">'+top.map(([name,v],i)=>'<div><span class="seller-rank">'+(i+1)+'</span><b>'+esc(name)+'</b><strong>'+formatQuantity(v.qty,v.unit)+'</strong><small>'+money(v.total)+'</small></div>').join("")+'</div>':'<div class="empty-products"><p>Aún no hay ventas registradas en este periodo.</p></div>')+'</section><p class="seller-stats-foot">Las cifras se calculan con los pedidos de tu tienda. Los pedidos cancelados no cuentan como ventas.</p><button class="btn btn-outline" id="backSellerPanel">Volver al panel de tienda</button></div>';
 modal("Estadísticas de tu tienda",body,{fullScreen:true});
 $("#sellerStatsRange")?.addEventListener("change",e=>sellerAnalytics(shop,Number(e.target.value)));
 $("#backSellerPanel")?.addEventListener("click",()=>sellerPanel());
}
async function sellerOrders(shop,options={}){
 const readOnly=options.readOnly===true;
 const {data,error}=await db.from("pedidos").select("*,detalle_pedido(*)").eq("negocio_id",shop.id).order("creado_en",{ascending:false});
 if(error){notify("No se pudieron cargar los pedidos: "+error.message);return}
 const labels={recibido:"Nuevo pedido",aceptado:"Aceptado",preparando:"Preparando",en_camino:"En camino",entregado:"Entregado",listo_recoger:"Listo para recoger",recogido:"Recogido",costo_acordado:"Costo acordado",despachado:"Despachado",recibido_comprador:"Recibido por comprador",cancelado:"Cancelado"};
 const orders=data||[];
 const {data:offerRows}=!readOnly&&orders.length?await db.from("delivery_offers").select("id,order_id,status,created_at").in("order_id",orders.map(o=>o.id)).order("created_at",{ascending:false}):({data:[]});
 const offerByOrder=new Map();(offerRows||[]).forEach(x=>{if(!offerByOrder.has(String(x.order_id)))offerByOrder.set(String(x.order_id),x)});
 const {data:assignmentRows}=!readOnly&&orders.length?await db.from("delivery_assignments").select("order_id,status,courier_id,assigned_at,notes").in("order_id",orders.map(o=>o.id)).order("assigned_at",{ascending:true}):({data:[]});
 const assignmentByOrder=new Map((assignmentRows||[]).filter(x=>["assigned","accepted","picked_up"].includes(x.status)).map(x=>[String(x.order_id),x]));
 const latestAssignmentByOrder=new Map((assignmentRows||[]).map(x=>[String(x.order_id),x]));
 const courierIds=[...new Set((assignmentRows||[]).map(x=>x.courier_id).filter(Boolean))];
 const {data:courierProfiles}=courierIds.length?await db.from("perfiles").select("id,nombre_completo,correo").in("id",courierIds):({data:[]});
 const courierById=new Map((courierProfiles||[]).map(x=>[String(x.id),x]));
 const nextByMethod={
  delivery:{recibido:["aceptado","cancelado"],aceptado:["preparando","cancelado"],preparando:[],en_camino:["entregado"]},
  recogida:{recibido:["aceptado","cancelado"],aceptado:["preparando","cancelado"],preparando:["listo_recoger"]},
  encomienda:{recibido:["aceptado","cancelado"],costo_acordado:["despachado"]}
 };
 const dispatchMode=shop.delivery_dispatch_mode||"open";
 const canManageDispatch=!readOnly&&(["owner","admin"].includes(shop._membershipRole)||hasRole("admin"));
 const dispatchLabels={team:"Equipo propio",open:"Red abierta",mixed:"Equipo primero · red después"};
 const dispatchControl=canManageDispatch?'<label class="seller-dispatch-mode-control"><span>Reparto del negocio</span><select id="deliveryDispatchMode"><option value="team" '+(dispatchMode==="team"?"selected":"")+' >Solo mi equipo</option><option value="open" '+(dispatchMode==="open"?"selected":"")+' >Red abierta</option><option value="mixed" '+(dispatchMode==="mixed"?"selected":"")+' >Equipo primero, red después</option></select><small>En modo mixto, la red general recibe la solicitud si el equipo no la acepta en 5 minutos.</small></label>':'<span class="seller-dispatch-mode-readonly">Reparto: '+esc(dispatchLabels[dispatchMode]||dispatchLabels.open)+'</span>';
 modal("Pedidos recibidos",'<div class="seller-orders-toolbar"><b>'+orders.length+' pedido(s)</b><button class="btn btn-outline" id="refreshSellerOrders">Actualizar</button></div><div class="seller-dispatch-settings">'+dispatchControl+'</div>'+(orders.length?orders.map(o=>{
  const method=o.metodo_entrega||"delivery",next=(nextByMethod[method]||nextByMethod.delivery)[o.estado]||[];
  const quoteAvailable=!readOnly&&method==="encomienda"&&o.estado==="aceptado"&&o.estado_envio!=="confirmado";
  const quoteBlock=method==="encomienda"?'<div class="seller-order-section"><b>Encomienda</b><span>Empresa: '+esc(o.empresa_encomienda||"Pendiente")+' · Costo: '+(o.estado_envio==="pendiente_cotizacion"?"Por cotizar":money(o.costo_envio))+'</span>'+(quoteAvailable?'<form class="parcel-quote-form" data-parcel-quote="'+esc(o.id)+'"><label>Empresa de encomienda<input name="empresa" required maxlength="100" value="'+esc(o.empresa_encomienda||"")+'" placeholder="Ej. Cargo Expreso"></label><label>Costo de envío ($)<input name="costo" type="number" min="0" max="500" step="0.01" required value="'+(o.estado_envio==="pendiente_confirmacion"?Number(o.costo_envio).toFixed(2):"")+'"></label><button class="btn btn-primary" type="submit">'+(o.estado_envio==="pendiente_confirmacion"?"Actualizar cotización":"Enviar propuesta de costo")+'</button></form>':o.estado_envio==="pendiente_confirmacion"?'<small>Esperando que el comprador acepte el costo propuesto.</small>':o.estado_envio==="confirmado"?'<small class="parcel-confirmed">Costo acordado con el comprador. Ya puedes despachar.</small>':"")+'</div>':"";
  const methodName=({recogida:"Recogida en local",delivery:"Delivery",encomienda:"Encomienda"})[method]||method;
  const activeAssignment=assignmentByOrder.get(String(o.id));
  const latestAssignment=latestAssignmentByOrder.get(String(o.id));
  const currentCourier=activeAssignment?courierById.get(String(activeAssignment.courier_id)):null;
  const choices=readOnly?[o.estado]:[o.estado,...next.filter(st=>!(method==="delivery"&&o.estado==="en_camino"&&st==="entregado"&&activeAssignment))];
  const assignmentLabels={assigned:"Asignado",accepted:"Aceptado por repartidor",picked_up:"Pedido recogido",incident:"Incidencia reportada",cancelled:"Asignación cancelada"};
  const currentOffer=offerByOrder.get(String(o.id));
  const assignmentBlock=!readOnly&&method==="delivery"?(
   activeAssignment
    ?'<div class="seller-order-section seller-dispatch-panel"><div class="seller-dispatch-heading"><b>Repartidor asignado</b><span class="seller-dispatch-state is-assigned">'+esc(assignmentLabels[activeAssignment.status]||activeAssignment.status)+'</span></div><span>'+esc(currentCourier?.nombre_completo||"Nombre no disponible")+(currentCourier?.correo?" · "+esc(currentCourier.correo):"")+'</span><span>Asignado '+esc(new Date(activeAssignment.assigned_at).toLocaleString("es-SV"))+'</span>'+(activeAssignment.status==="picked_up"?'<small class="courier-data-warning">El repartidor ya recogió el pedido. No se permite reasignarlo desde aquí.</small>':'<details class="seller-manual-dispatch"><summary>Reasignar manualmente</summary><form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'" data-reassign="true"><label>Correo de la cuenta del repartidor<input name="courier_email" type="email" required maxlength="254" placeholder="repartidor@correo.com"></label><button type="submit" class="btn btn-outline">Reasignar entrega</button></form></details>')+(o.estado==="en_camino"?'<small>El repartidor controla la confirmación de entrega desde su panel.</small>':"")+'</div>'
    :'<div class="seller-order-section seller-dispatch-panel"><div class="seller-dispatch-heading"><b>Centro de despacho</b><span class="seller-dispatch-state '+(currentOffer?.status==="open"?"is-searching":"")+'">'+(currentOffer?.status==="open"?"Buscando repartidor":currentOffer?.status==="cancelled"?"Solicitud cancelada":"Sin repartidor")+'</span></div>'+(currentOffer?.status==="open"?'<p>La solicitud está visible para los repartidores elegibles y disponibles.</p><button type="button" class="btn btn-outline seller-cancel-offer" data-cancel-offer="'+esc(currentOffer.id)+'">Cancelar búsqueda</button>':o.estado==="preparando"?'<p>Publica este pedido para que los repartidores disponibles puedan aceptarlo.</p><button type="button" class="seller-publish-offer" data-publish-delivery="'+esc(o.id)+'"><span>⌁</span> Buscar repartidor</button>':'<p>El pedido ya está en ruta o requiere revisión administrativa.</p>')+'<details class="seller-manual-dispatch"><summary>Asignación manual de respaldo</summary><form class="parcel-quote-form" data-assign-courier="'+esc(o.id)+'"><label>Correo de la cuenta del repartidor<input name="courier_email" type="email" required maxlength="254" placeholder="repartidor@correo.com"></label><button type="submit" class="btn btn-outline">Asignar manualmente</button></form></details></div>'
  ):"";
  return '<article class="order-card seller-order-card"><div class="seller-order-top"><b>Pedido '+esc(o.id.slice(0,8))+'</b><span class="status">'+esc(labels[o.estado]||o.estado)+'</span></div><p class="seller-order-total">'+money(o.total)+' <small>· Productos '+money(o.subtotal)+' + envío '+money(o.costo_envio)+'</small></p><div class="seller-order-section"><b>Entrega · '+methodName+'</b><span>'+esc(o.nombre_receptor||"Cliente")+' · '+esc(o.municipio||"")+', '+esc(o.departamento||"")+'</span><span>'+esc(o.direccion_texto||"")+'</span>'+(o.colonia?'<span>Colonia: '+esc(o.colonia)+'</span>':"")+(o.referencias?'<span>Referencia: '+esc(o.referencias)+'</span>':"")+'</div><div class="seller-order-section"><b>Productos</b>'+o.detalle_pedido.map(d=>'<span>'+esc(d.nombre_producto)+' × '+esc(d.cantidad)+' · '+money(d.total_linea)+'</span>').join("")+'</div>'+quoteBlock+(o.notas_comprador?'<div class="seller-order-note"><b>Indicaciones del comprador</b><p>'+esc(o.notas_comprador)+'</p></div>':"")+assignmentBlock+'<small class="seller-order-date">'+esc(new Date(o.creado_en).toLocaleString("es-SV"))+'</small>'+(choices.length>1?'<label class="seller-order-status-label">Actualizar estado<select data-status="'+esc(o.id)+'">'+choices.map(st=>'<option value="'+esc(st)+'" '+(st===o.estado?"selected":"")+'>'+esc(labels[st]||st)+'</option>').join("")+'</select></label>':method==="encomienda"&&o.estado==="aceptado"?'<small>Envía la propuesta de encomienda para que el comprador confirme el costo.</small>':"")+'</article>';
 }).join(""):'<div class="empty-products"><h3>Aún no tienes pedidos</h3><p>Cuando un cliente compre en tu tienda, aparecerá aquí.</p></div>'));
 $("#refreshSellerOrders")?.addEventListener("click",()=>sellerOrders(shop,options));
 $("#deliveryDispatchMode")?.addEventListener("change",async e=>{const value=e.target.value;if(!["team","open","mixed"].includes(value))return;e.target.disabled=true;const {error:updateError}=await db.from("negocios").update({delivery_dispatch_mode:value}).eq("id",shop.id);if(updateError){notify("No se pudo cambiar la modalidad: "+updateError.message);e.target.disabled=false;e.target.value=dispatchMode;return}shop.delivery_dispatch_mode=value;notify("Modalidad de reparto actualizada.");sellerOrders(shop,options)});
 $("#modal").querySelectorAll("[data-parcel-quote]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector("button"),fd=new FormData(form);btn.disabled=true;btn.textContent="Enviando…";const {error}=await db.rpc("cotizar_encomienda",{p_pedido_id:form.dataset.parcelQuote,p_empresa:String(fd.get("empresa")).trim(),p_costo:Number(fd.get("costo"))});if(error){notify(error.message||"No se pudo guardar la cotización.");btn.disabled=false;btn.textContent="Enviar propuesta de costo"}else{notify("Propuesta enviada al comprador.");sellerOrders(shop)}});
 $("#modal").querySelectorAll("[data-publish-delivery]").forEach(button=>button.addEventListener("click",async()=>{
  button.disabled=true;button.textContent="Publicando solicitud…";
  const {error}=await db.rpc("cercasv_publish_delivery_offer",{p_order_id:button.dataset.publishDelivery,p_estimated_distance_km:null});
  if(error){notify(error.message||"No se pudo publicar la solicitud.");button.disabled=false;button.innerHTML="<span>⌁</span> Buscar repartidor";return}
  notify("Solicitud publicada según la modalidad de reparto del negocio.");sellerOrders(shop,options);
 }));
 $("#modal").querySelectorAll("[data-cancel-offer]").forEach(button=>button.addEventListener("click",async()=>{
  if(!confirm("¿Cancelar la búsqueda de repartidor para este pedido?"))return;
  button.disabled=true;button.textContent="Cancelando…";
  const {error}=await db.rpc("cercasv_cancel_delivery_offer",{p_offer_id:button.dataset.cancelOffer});
  if(error){notify(error.message||"No se pudo cancelar la solicitud.");button.disabled=false;button.textContent="Cancelar búsqueda";return}
  notify("Búsqueda de repartidor cancelada.");sellerOrders(shop,options);
 }));
 $("#modal").querySelectorAll("[data-assign-courier]").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button"),email=String(new FormData(form).get("courier_email")||"").trim(),reassign=form.dataset.reassign==="true";button.disabled=true;button.textContent=reassign?"Reasignando…":"Asignando…";const {error}=await db.rpc(reassign?"cercasv_reassign_delivery":"cercasv_assign_delivery",reassign?{p_order_id:form.dataset.assignCourier,p_courier_email:email,p_notes:"Reasignación solicitada desde el panel del negocio."}:{p_order_id:form.dataset.assignCourier,p_courier_email:email});if(error){notify(error.message||"No se pudo "+(reassign?"reasignar":"asignar")+" el repartidor.");button.disabled=false;button.textContent=reassign?"Reasignar entrega":"Asignar repartidor";return}notify(reassign?"Repartidor reasignado correctamente.":"Repartidor asignado correctamente.");sellerOrders(shop,options)});
 $("#modal").querySelectorAll("[data-status]").forEach(select=>select.onchange=async()=>{const currentOrder=orders.find(o=>o.id===select.dataset.status),oldStatus=currentOrder?.estado;select.disabled=true;const {error}=await db.rpc("actualizar_estado_pedido",{p_pedido_id:select.dataset.status,p_nuevo_estado:select.value});if(error){notify(error.message||"No se pudo actualizar el pedido.");select.disabled=false;select.value=oldStatus||select.value}else{notify("Estado del pedido actualizado.");sellerOrders(shop)}});
 if(!readOnly){if(sellerDispatchChannel)db.removeChannel(sellerDispatchChannel);sellerDispatchChannel=db.channel("cercasv-seller-dispatch-"+shop.id).on("postgres_changes",{event:"*",schema:"public",table:"delivery_offers",filter:"business_id=eq."+shop.id},()=>sellerOrders(shop,options)).on("postgres_changes",{event:"*",schema:"public",table:"delivery_assignments",filter:"business_id=eq."+shop.id},()=>sellerOrders(shop,options)).subscribe(status=>{if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.warn("Seller dispatch realtime status:",status)})}
}
const searchInput=$("#searchInput");if(searchInput)searchInput.addEventListener("input",scheduleCatalogFilter);const catalogSortSelect=$("#catalogSort");if(catalogSortSelect)catalogSortSelect.addEventListener("change",()=>{catalogSort=catalogSortSelect.value;filter()});$("#catalogFilterBtn")?.addEventListener("click",openCatalogFilters);$("#catalogClearBtn")?.addEventListener("click",clearCatalogFilters);document.querySelectorAll(".chip").forEach(chip=>chip.onclick=e=>{e.preventDefault();document.querySelectorAll(".chip").forEach(x=>x.classList.remove("active"));chip.classList.add("active");activeCategory=chip.textContent.trim();filter()});
$("#cartBtn")?.addEventListener("click",cartModal);$("#sellerBtn")?.addEventListener("click",()=>user?sellerPanel():authModal("registro"));$("#loginBtn")?.addEventListener("click",()=>user?accountMenu():authModal());$("#sellerHeroBtn")?.addEventListener("click",()=>user?sellerPanel():authModal());$("#sellerInfoBtn")?.addEventListener("click",()=>user?sellerPanel():authModal());$("#quickSell")?.addEventListener("click",()=>user?sellerPanel():authModal("registro"));$("#locationBtn")?.addEventListener("click",locationModal);$("#notificationBtn")?.addEventListener("click",notificationModal);saveCart();handlePasswordRecovery().catch(error=>{console.error("Password recovery initialization:",error);notify("No se pudo verificar el enlace de recuperación.")});db.auth.onAuthStateChange((_event,session)=>{const nextUser=session?.user||null;user=nextUser;profile=null;profileLoaded=!nextUser;authRefreshVersion++;updateNav();const expectedUserId=nextUser?.id||null;setTimeout(()=>{if((user?.id||null)!==expectedUserId)return;if(expectedUserId)refreshAuth().catch(error=>console.error('Deferred auth refresh:',error));else watchNotifications()},0)});Promise.all([refreshAuth(),load()]).catch(error=>{console.error("App initialization:",error);notify("No se pudo iniciar CercaSV. Recarga e intenta nuevamente.")});

async function favoritesModal(){
 const ids=readStoredArray("cercasv_favorites").map(String);
 const renderEmpty=()=>modal("Mis favoritos",'<div class="empty-products"><div class="big">♡</div><h3>Aún no tienes favoritos</h3><p>Guarda productos desde el catálogo y aparecerán aquí.</p><button class="btn btn-primary" id="favGoHome">Explorar productos</button></div>');
 if(!ids.length){renderEmpty();$("#favGoHome")?.addEventListener("click",()=>{$("#modal")?.remove();document.body.classList.remove("modal-open");showPage("home")});return}
 modal("Mis favoritos",'<div class="admin-loading">Cargando tus productos guardados…</div>');
 const {data,error}=await db.from("productos").select("id,negocio_id,nombre,descripcion,precio,stock,unidad_medida,imagen_url,imagenes,categoria_id,creado_en,activo,negocios(id,nombre,municipio,departamento),categorias(nombre)").in("id",ids);
 if(error){modal("Mis favoritos",'<div class="empty-products"><h3>No pudimos cargar tus favoritos</h3><p>'+esc(error.message)+'</p><button type="button" class="btn btn-primary" id="retryFavorites">Reintentar</button></div>');$("#retryFavorites")?.addEventListener("click",favoritesModal);return}
 const list=data||[],found=new Set(list.map(p=>String(p.id))),missing=ids.filter(id=>!found.has(id));
 list.forEach(p=>{const key=String(p.negocio_id||p.negocios?.id||"");if(!key)return;const cached=storeCache.get(key)||{shop:p.negocios||null,items:[],time:Date.now()};cached.items=[...(cached.items||[]).filter(x=>String(x.id)!==String(p.id)),p];cached.time=Date.now();storeCache.set(key,cached)});
 const cards=list.map(p=>'<article class="favorites-modal-item"><div class="favorites-modal-image">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async">':'♡')+'</div><div class="favorites-modal-info"><b>'+esc(p.nombre)+'</b><small>'+esc(p.negocios?.nombre||"Negocio local")+'</small><strong>'+money(p.precio)+' / '+unitLabel(p.unidad_medida)+'</strong><small>'+(p.activo===false?"Producto pausado":Number(p.stock)>0?"Disponible":"Agotado")+'</small><div class="favorites-actions"><button type="button" class="btn btn-outline" data-open-favorite="'+esc(p.id)+'">Ver producto</button><button type="button" class="btn btn-primary" data-add-favorite="'+esc(p.id)+'" '+(p.activo===false||Number(p.stock)<=0?"disabled":"")+'>'+(p.activo===false||Number(p.stock)<=0?"No disponible":"Agregar")+'</button><button type="button" class="btn btn-outline" data-removefav="'+esc(p.id)+'">Quitar</button></div></div></article>').join("");
 const missingCards=missing.map(id=>'<article class="favorites-modal-item favorites-unavailable"><div class="favorites-modal-image">♡</div><div class="favorites-modal-info"><b>Producto no disponible</b><small>Este producto ya no aparece en el catálogo.</small><button type="button" class="btn btn-outline" data-removefav="'+esc(id)+'">Quitar de favoritos</button></div></article>').join("");
 modal("Mis favoritos",'<div class="favorites-modal-list">'+cards+missingCards+'</div>'+(missing.length?'<p class="favorites-unavailable-note">'+missing.length+' producto(s) ya no están disponibles. Puedes quitarlos de tu lista.</p>':""));
 const root=$("#modal");if(!root)return;
 root.querySelectorAll("[data-removefav]").forEach(b=>b.onclick=()=>{const next=readStoredArray("cercasv_favorites").filter(x=>String(x)!==String(b.dataset.removefav));saveStoredJSON("cercasv_favorites",next);favoritesModal()});
 root.querySelectorAll("[data-open-favorite]").forEach(b=>b.onclick=()=>{const p=list.find(x=>String(x.id)===String(b.dataset.openFavorite));if(p)productDetail(p)});
 root.querySelectorAll("[data-add-favorite]").forEach(b=>b.onclick=()=>addCart(b.dataset.addFavorite));
}
function locationModal(){const deps=["Ahuachapán","Santa Ana","Sonsonate","Chalatenango","La Libertad","San Salvador","Cuscatlán","La Paz","San Vicente","Usulután","San Miguel","Morazán","La Unión","Cabañas"];const saved=JSON.parse(localStorage.getItem("cercasv_location")||'{"departamento":"Cabañas","municipio":"Ilobasco"}');modal("Ubicación de compra",'<form id="locationForm" class="form-grid"><label>Departamento<select name="departamento" required><option value="Cabañas" selected>Cabañas · Piloto activo</option>'+deps.filter(d=>d!=="Cabañas").map(d=>'<option value="'+esc(d)+'" disabled>'+esc(d)+' · Próximamente</option>').join("")+'</select></label><label>Municipio (opcional)<input name="municipio" value="'+esc(saved.municipio||"")+'" placeholder="Ej. Ilobasco"></label><p>Actualmente la prueba piloto está habilitada en Cabañas. Puedes dejar el municipio vacío para ver todo el departamento.</p><button class="btn btn-primary" type="submit">Aplicar ubicación</button></form>');const form=$("#locationForm");if(form)form.onsubmit=e=>{e.preventDefault();const f=new FormData(form),departamento="Cabañas",municipio=String(f.get("municipio")||"").trim();saveStoredJSON("cercasv_location",{departamento,municipio});const label=$("#locationLabel");if(label)label.textContent=departamento+(municipio?" · "+municipio:"");$("#modal")?.remove();filter();notify("Ubicación actualizada")}}
const DEFAULT_NOTIFICATION_PREFERENCES={pedidos:true,promociones:false,novedades:true};
function getNotificationPreferences(){const saved=user?.user_metadata?.preferencias_notificaciones||{};return{pedidos:typeof saved.pedidos==="boolean"?saved.pedidos:DEFAULT_NOTIFICATION_PREFERENCES.pedidos,promociones:typeof saved.promociones==="boolean"?saved.promociones:DEFAULT_NOTIFICATION_PREFERENCES.promociones,novedades:typeof saved.novedades==="boolean"?saved.novedades:DEFAULT_NOTIFICATION_PREFERENCES.novedades}}
function notificationCategory(type){const value=String(type||"").toLowerCase();if(["nuevo_pedido","aceptado","preparando","en_camino","entregado","cancelado","listo_recoger","recogido","costo_acordado","despachado","recibido_comprador","pedido_actualizado"].includes(value)||value.includes("pedido")||value.includes("envio")||value.includes("envío"))return"pedidos";if(value.includes("promo")||value.includes("oferta")||value.includes("descuento")||value.includes("cupon"))return"promociones";return"novedades"}
function notificationPreferencesModal(){if(!user){authModal();return}const prefs=getNotificationPreferences();modal("Preferencias de notificaciones",'<form id="notificationPreferencesForm" class="notification-preferences-form"><p>Elige qué avisos quieres recibir en CercaSV. Tus notificaciones anteriores seguirán guardadas en el historial.</p><label class="notification-preference-option"><span><b>Actualizaciones de pedidos</b><small>Avisos cuando una tienda acepta, prepara, envía o completa tu pedido.</small></span><input type="checkbox" name="pedidos" '+(prefs.pedidos?"checked":"")+'></label><label class="notification-preference-option"><span><b>Promociones y descuentos</b><small>Ofertas, promociones y cupones disponibles.</small></span><input type="checkbox" name="promociones" '+(prefs.promociones?"checked":"")+'></label><label class="notification-preference-option"><span><b>Novedades de CercaSV</b><small>Información general y nuevas funciones de la plataforma.</small></span><input type="checkbox" name="novedades" '+(prefs.novedades?"checked":"")+'></label><small class="notification-preferences-note">Estas opciones controlan los avisos emergentes dentro de CercaSV. No eliminan el historial ni cambian el estado de tus pedidos.</small><button class="btn btn-primary" id="saveNotificationPreferences" type="submit">Guardar preferencias</button></form>');const form=$("#notificationPreferencesForm");if(!form)return;form.onsubmit=async e=>{e.preventDefault();const button=$("#saveNotificationPreferences"),next={pedidos:form.elements.pedidos.checked,promociones:form.elements.promociones.checked,novedades:form.elements.novedades.checked};button.disabled=true;button.textContent="Guardando…";const {data,error}=await db.auth.updateUser({data:{preferencias_notificaciones:next}});if(error){notify("No se pudieron guardar las preferencias: "+error.message);button.disabled=false;button.textContent="Guardar preferencias";return}user=data.user||user;$("#modal")?.remove();notify("Preferencias de notificaciones guardadas.")}}
async function notificationModal(){
 if(!user){authModal();return}
 const draw=async()=>{
  const {data,error}=await db.from("notificaciones").select("id,pedido_id,tipo,titulo,mensaje,leida,creado_en").eq("usuario_id",user.id).order("creado_en",{ascending:false}).limit(100);
  if(error){notify("No se pudieron cargar las notificaciones: "+error.message);return}
  const items=data||[],unread=items.filter(n=>!n.leida).length;notificationUnread=unread;updateNotificationBadge();
  const rows=items.map(n=>'<article class="notification-item '+(n.leida?"read":"unread")+'"><span class="notification-dot"></span><div><b>'+esc(n.titulo)+'</b><p>'+esc(n.mensaje)+'</p><small>'+esc(new Date(n.creado_en).toLocaleString("es-SV"))+'</small></div><button class="notification-read" data-read="'+esc(n.id)+'" aria-label="Marcar leído">'+(n.leida?"✓":"○")+'</button></article>').join("");
  modal("Notificaciones",'<div class="notification-head"><p>'+items.length+' avisos · '+unread+' sin leer</p>'+(unread?'<button class="btn btn-outline" id="readAllNotifications">Marcar todo leído</button>':"")+'</div>'+(rows||'<div class="empty-products"><h3>Aún no tienes notificaciones</h3><p>Recibirás avisos cuando la tienda acepte, prepare, envíe o entregue tus pedidos.</p></div>'));
  const all=$("#readAllNotifications");if(all)all.onclick=async()=>{all.disabled=true;const {error}=await db.from("notificaciones").update({leida:true}).eq("usuario_id",user.id).eq("leida",false);if(error){notify("No se pudieron marcar: "+error.message);return}refreshNotificationCount();draw()};
  $("#modal")?.querySelectorAll("[data-read]").forEach(b=>b.onclick=async()=>{b.disabled=true;const {error}=await db.from("notificaciones").update({leida:true}).eq("id",b.dataset.read).eq("usuario_id",user.id);if(error){notify("No se pudo marcar: "+error.message);b.disabled=false;return}refreshNotificationCount();draw()});
 };
 await draw();
}

function showPage(page){const main=$("main.wrap");if(!main)return;let screen=$("#pageScreen");if(!screen){screen=document.createElement("section");screen.id="pageScreen";screen.className="page-screen";main.appendChild(screen)}const home=[...main.children].filter(x=>x!==screen);home.forEach(x=>x.hidden=page!=="home");screen.hidden=page==="home";const profileMode=page==="account"||page==="business";document.body.classList.toggle("profile-mode",profileMode);[".search",".quick-links"].forEach(sel=>document.querySelector(sel)?.toggleAttribute("hidden",profileMode));document.querySelectorAll(".bottom-tab").forEach(x=>x.classList.remove("active"));$("#bottomNav [data-workspace-tab=\""+activeWorkspaceTab+"\"]")?.classList.add("active");if(page==="home")return;if(page==="account"){const name=profile?.nombre_completo||user?.user_metadata?.nombre_completo||"Cliente CercaSV",verified=user?.email_confirmed_at||user?.confirmed_at;screen.innerHTML='<section class="profile-hero"><div class="profile-hero-title"><span>Mi cuenta</span><small>Compra, administra y descubre</small></div><div class="profile-card"><div class="profile-avatar" id="profileAvatar">'+(user?.user_metadata?.avatar_url?'<img src="'+esc(user.user_metadata.avatar_url)+'" alt="Foto de perfil">':esc((name.trim()[0]||"C").toUpperCase()))+'<button id="profileCamera" aria-label="Cambiar foto"><svg class="cs-icon"><use href="#cs-user"/></svg></button></div> <input id="profilePhotoInput" type="file" accept="image/*" hidden><div class="profile-main"><strong>'+esc(name)+'</strong><span>'+esc(user?.email||"")+'</span><small class="profile-verification">'+(verified?'✓ Cuenta verificada':'● Cuenta activa')+'</small><small class="profile-phone">'+(user?.user_metadata?.telefono?'Tel. '+esc(user.user_metadata.telefono):"Agrega tu teléfono de contacto")+'</small></div><button class="btn btn-outline profile-edit" id="pageEditProfile">✎ Editar perfil</button></div></section><div class="profile-shortcuts"><button id="pageOrders"><span class="shortcut-icon blue"><svg class="cs-icon"><use href="#cs-package"/></svg></span><b>Mis pedidos</b><small>Ver historial</small><i>›</i></button><button id="pageFavs"><span class="shortcut-icon pink"><svg class="cs-icon"><use href="#cs-heart"/></svg></span><b>Favoritos</b><small>Productos guardados</small><i>›</i></button><button id="pageCoupons"><span class="shortcut-icon orange"><svg class="cs-icon"><use href="#cs-bag"/></svg></span><b>Cupones</b><small>Mis descuentos</small><i>›</i></button></div><section class="profile-section"><h2><span>♙</span> Mi cuenta</h2><div class="profile-settings"><button id="pagePersonal"><span><svg class="cs-icon"><use href="#cs-user"/></svg></span><div><b>Mis datos personales</b><small>Nombre, correo y teléfono</small></div><i>›</i></button><button id="pageAddresses"><span>⌖</span><div><b>Mis direcciones</b><small>Gestiona tus direcciones de entrega</small></div><i>›</i></button><button id="pagePayments"><span>▤</span><div><b>Métodos de pago</b><small>Tarjetas y otras formas de pago</small></div><i>›</i></button><button id="pageNotifs"><span>♧</span><div><b>Notificaciones</b><small>Consulta avisos y cambios de tus pedidos</small></div><i>›</i></button><button id="pageNotificationPrefs"><span>⚙</span><div><b>Preferencias de notificaciones</b><small>Elige qué avisos deseas recibir</small></div><i>›</i></button><button id="pageSecurity"><span>✓</span><div><b>Seguridad</b><small>Contraseña y verificación de cuenta</small></div><i>›</i></button><button id="pageSupport"><span>?</span><div><b>Ayuda y soporte</b><small>Preguntas frecuentes y contacto</small></div><i>›</i></button></div></section><section class="profile-seller-banner"><div class="seller-store-icon">▤</div><div><b>¿Quieres vender<br>en CercaSV?</b><small>Crea tu tienda y publica tus productos para llegar a más clientes en El Salvador.</small></div><button id="profileSell">Comenzar a vender →</button></section><button class="btn btn-outline profile-logout" id="pageSignOut">⇥ Cerrar sesión</button>';const completion=document.createElement("section");completion.className="profile-completion";completion.innerHTML='<div class="profile-completion-head"><div><b>Completa tu perfil</b><small>Así podremos facilitar tus compras y entregas.</small></div><strong id="profileCompletionPercent">…</strong></div><div class="profile-completion-track"><span id="profileCompletionBar"></span></div><div class="profile-completion-items" id="profileCompletionItems"><span>Comprobando tus datos…</span></div>';screen.querySelector(".profile-hero")?.append(completion);(async()=>{const hasName=!!(profile?.nombre_completo||user?.user_metadata?.nombre_completo),hasPhone=!!String(user?.user_metadata?.telefono||"").trim(),hasPhoto=!!user?.user_metadata?.avatar_url;let hasAddress=false;const addressResult=await db.from("direcciones_entrega").select("id").eq("usuario_id",user.id).eq("predeterminada",true).limit(1);if(!addressResult.error)hasAddress=!!addressResult.data?.length;const checks=[{key:"photo",label:"Foto de perfil",done:hasPhoto,action:()=>$("#profilePhotoInput")?.click()},{key:"name",label:"Nombre completo",done:hasName,action:profilePanel},{key:"phone",label:"Teléfono de contacto",done:hasPhone,action:profilePanel},{key:"address",label:"Dirección predeterminada",done:hasAddress,action:addressPanel}];const done=checks.filter(x=>x.done).length,percent=Math.round(done/checks.length*100),pct=$("#profileCompletionPercent"),bar=$("#profileCompletionBar"),items=$("#profileCompletionItems");if(!pct||!bar||!items)return;pct.textContent=percent+"%";bar.style.width=percent+"%";items.innerHTML=checks.map(x=>'<button type="button" data-profile-check="'+x.key+'" class="'+(x.done?"is-complete":"")+'"><span>'+(x.done?"✓":"＋")+'</span>'+esc(x.label)+'</button>').join("");items.querySelectorAll("[data-profile-check]").forEach((el,index)=>{if(!checks[index].done)el.onclick=checks[index].action});if(addressResult.error)items.insertAdjacentHTML("afterend",'<small class="profile-completion-note">No pudimos verificar tu dirección en este momento.</small>');if(done===4){const title=completion.querySelector(".profile-completion-head b");if(title)title.textContent="Tu perfil está completo";}})();const bind=(id,fn)=>{const el=$("#"+id);if(el)el.onclick=fn};bind("pageEditProfile",profilePanel);bind("pagePersonal",profilePanel);bind("pageOrders",ordersModal);bind("pageFavs",favoritesModal);bind("pageNotifs",notificationModal);bind("pageNotificationPrefs",notificationPreferencesModal);bind("pageAddresses",addressPanel);bind("pageSecurity",()=>{modal("Seguridad",'<p>Solicita un enlace seguro para cambiar tu contraseña.</p><button class="btn btn-primary" id="securityRecover">Enviar enlace de recuperación</button>');if($("#securityRecover"))$("#securityRecover").onclick=async()=>{const {error}=await db.auth.resetPasswordForEmail(user.email,{redirectTo:AUTH_REDIRECT_URL+"/?flow=recovery"});if(error)notify(error.message);else{ $("#modal")?.remove();notify("Si tu correo está registrado, recibirás el enlace de recuperación.")}}});bind("pagePayments",()=>modal("Formas de pago",'<div class="account-info-panel"><b>Compra con pago directo al negocio</b><p>CercaSV todavía no procesa pagos con tarjeta dentro de la aplicación.</p><div class="account-info-row"><strong>Contra entrega</strong><span>Acuerda el pago al recibir tu pedido, si la tienda ofrece esta modalidad.</span></div><div class="account-info-row"><strong>Transferencia</strong><span>Coordina directamente con el negocio y confirma sus datos antes de transferir.</span></div><small>Por seguridad, no compartas contraseñas, códigos ni datos completos de tus tarjetas en el chat.</small></div>'));bind("pageCoupons",()=>modal("Mis cupones",'<div class="empty-products"><div class="big">%</div><h3>No tienes cupones disponibles</h3><p>Cuando CercaSV habilite promociones o una tienda publique descuentos, podrás consultar aquí los cupones que tengas disponibles.</p></div>'));bind("pageSupport",()=>modal("Centro de ayuda",'<div class="support-center"><p>Resuelve dudas frecuentes sobre tus compras y tu cuenta.</p><details><summary>¿Cómo puedo seguir mi pedido?</summary><p>Entra en Mis pedidos para consultar el estado, el método de entrega y las actualizaciones de cada tienda.</p></details><details><summary>¿Cómo cambio mi dirección?</summary><p>Abre Mis direcciones, selecciona la dirección que deseas editar o agrega una nueva. Puedes establecer una como predeterminada.</p></details><details><summary>¿Cómo se realiza el pago?</summary><p>El pago se coordina directamente con cada negocio. CercaSV no almacena tarjetas ni procesa pagos integrados.</p></details><details><summary>¿Cómo cambio mi contraseña?</summary><p>Entra en Seguridad y solicita un enlace de recuperación al correo asociado a tu cuenta.</p></details><div class="support-options"><button class="btn btn-primary" id="supportOrders">Consultar mis pedidos</button><button class="btn btn-outline" id="supportAccount">Actualizar mis datos</button></div></div>'));bind("supportOrders",ordersModal);bind("supportAccount",profilePanel);bind("profileCamera",()=>$("#profilePhotoInput")?.click());const photoInput=$("#profilePhotoInput");if(photoInput)photoInput.onchange=async()=>{const file=photoInput.files?.[0];if(!file)return;if(!["image/jpeg","image/png","image/webp"].includes(file.type))return notify("Usa una imagen JPG, PNG o WebP.");if(file.size>2*1024*1024)return notify("La imagen debe pesar máximo 2 MB.");const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg",path=user.id+"/"+Date.now()+"."+ext,button=$("#profileCamera");if(button){button.disabled=true;button.textContent="…"}const {error:uploadError}=await db.storage.from("avatars").upload(path,file,{cacheControl:"3600",upsert:false,contentType:file.type});if(uploadError){notify("No se pudo subir la foto: "+uploadError.message);if(button){button.disabled=false;button.innerHTML='<svg class="cs-icon"><use href="#cs-user"/></svg>'}return}const {data}=db.storage.from("avatars").getPublicUrl(path);const oldPath=user.user_metadata?.avatar_path;const update=await db.auth.updateUser({data:{avatar_url:data.publicUrl,avatar_path:path}});if(update.error){await db.storage.from("avatars").remove([path]);notify("No se pudo guardar la foto: "+update.error.message);if(button){button.disabled=false;button.innerHTML='<svg class="cs-icon"><use href="#cs-user"/></svg>'}return}user=update.data.user||user;const avatar=$("#profileAvatar");if(avatar){avatar.querySelector("img")?.remove();const img=document.createElement("img");img.src=data.publicUrl;img.alt="Foto de perfil";avatar.insertBefore(img,avatar.firstChild)}if(oldPath&&oldPath!==path)await db.storage.from("avatars").remove([oldPath]);if(button){button.disabled=false;button.innerHTML='<svg class="cs-icon"><use href="#cs-user"/></svg>'}notify("Foto de perfil actualizada.");showPage("account");};bind("profileSell",()=>user?sellerPanel():authModal("registro"));bind("pageSignOut",async()=>{const {error}=await db.auth.signOut();if(error)return notify(error.message);user=null;profile=null;updateNav();showPage("home");notify("Sesión cerrada")});return}if(page==="favorites"){const ids=readStoredArray("cercasv_favorites").map(String),list=products.filter(p=>ids.includes(String(p.id)));screen.innerHTML='<div class="page-heading"><div class="page-icon">♡</div><div><h1>Favoritos</h1><p>Productos que guardaste</p></div></div>'+(list.length?'<div class="product-grid">'+list.map(p=>'<article class="product-card"><div class="product-symbol">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="'+esc(p.nombre)+'" loading="lazy" decoding="async" fetchpriority="low" width="640" height="640">':'🛍️')+'</div><small>'+esc(p.negocios?.nombre||"Tienda local")+'</small><h3>'+esc(p.nombre)+'</h3><strong>'+money(p.precio)+'</strong><button class="btn btn-outline" data-removefav="'+p.id+'">Quitar</button></article>').join("")+'</div>':'<div class="empty-products"><div class="big">♡</div><h3>Aún no tienes favoritos</h3><p>Guarda productos desde Inicio y aparecerán aquí.</p><button class="btn btn-primary" id="favGoHome">Explorar productos</button></div>');screen.querySelectorAll("[data-removefav]").forEach(b=>b.onclick=()=>{const next=ids.filter(x=>x!==String(b.dataset.removefav));saveStoredJSON("cercasv_favorites",next);showPage("favorites")});$("#favGoHome")?.addEventListener("click",()=>showPage("home"));return}if(page==="business"){screen.innerHTML='<div class="page-heading"><div class="page-icon">▣</div><div><h1>Mi negocio</h1><p>Panel de vendedor</p></div></div><div id="businessContent" class="business-dashboard"><p>Consultando tu negocio…</p></div>';return renderBusinessPage(screen)}}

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
  const roles={owner:"Propietario",admin:"Administrador",operator:"Operaciones",inventory:"Inventario",orders:"Pedidos",finance:"Finanzas",courier:"Repartidor"};
  host.innerHTML=members.map(m=>{
   const owner=m.role==="owner";
   const name=m.profile?.nombre_completo||"Usuario";
   const email=m.profile?.correo||("Cuenta "+String(m.user_id).slice(0,8));
   return '<article class="business-member-row" data-member="'+esc(m.id)+'"><div class="business-member-identity"><b>'+esc(name)+'</b><small>'+esc(email)+'</small></div><div class="business-member-controls">'+(owner?'<span class="business-member-owner">Propietario</span>':'<label class="business-member-role"><span>Permiso</span><select data-member-role="'+esc(m.id)+'">'+["admin","operator","inventory","orders","finance","courier"].map(r=>'<option value="'+r+'" '+(m.role===r?"selected":"")+'>'+roles[r]+'</option>').join("")+'</select></label>')+'<label class="business-member-active"><input type="checkbox" data-member-active="'+esc(m.id)+'" '+(m.active?"checked":"")+(owner?" disabled":"")+'> Activo</label>'+(!owner?'<button type="button" class="btn btn-outline" data-member-remove="'+esc(m.id)+'">Quitar</button>':'')+'</div></article>';
  }).join("")||'<p class="admin-empty">Todavía no hay colaboradores en este negocio.</p>';
  host.querySelectorAll("[data-member-role]").forEach(el=>el.addEventListener("change",async()=>{
   const member=members.find(x=>String(x.id)===String(el.dataset.memberRole));const {error}=el.value==="courier"?await db.rpc("cercasv_add_business_member",{p_business_id:shop.id,p_email:member?.profile?.correo||"",p_role:"courier"}):await db.from("business_memberships").update({role:el.value}).eq("id",el.dataset.memberRole).eq("business_id",shop.id);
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
 modal("Colaboradores · "+shop.nombre,'<div class="business-members-manager"><p>Invita cuentas registradas y asigna solo los permisos que necesitan.</p><form id="businessMemberInvite" class="form-grid"><label>Correo de la cuenta<input name="email" type="email" required placeholder="persona@correo.com"></label><label>Permiso inicial<select name="role" required><option value="operator">Operaciones</option><option value="inventory">Inventario</option><option value="orders">Pedidos</option><option value="finance">Finanzas</option><option value="courier">Repartidor</option><option value="admin">Administrador</option></select></label><button class="btn btn-primary" type="submit">＋ Agregar colaborador</button></form><div class="business-section-heading"><div><h3>Equipo del negocio</h3><p>Los cambios se aplican inmediatamente.</p></div></div><div id="businessMembersList"></div><p class="business-member-note">El propietario no puede ser eliminado ni reemplazado desde este panel. Los permisos se validan también en la base de datos.</p></div>');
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
 const options=products.map(p=>'<option value="'+esc(p.id)+'" data-unit="'+esc(p.unidad_medida||"unidad")+'">'+esc(p.nombre)+' · '+("por "+unitLabel(p.unidad_medida))+'</option>').join("");
 const line=()=>'<div class="purchase-line"><label>Producto<select data-purchase-product required>'+options+'</select></label><div class="purchase-line-grid"><label>Cantidad comprada<input data-purchase-qty type="number" min="0.001" step="0.001" value="1" required></label><label>Unidad de compra<input data-purchase-unit maxlength="40" placeholder="Saco, java, caja..." required></label></div><div class="purchase-line-grid"><label>Conversión a unidades de venta<input data-purchase-factor type="number" min="0.001" step="0.001" value="1" required><small>Cuántas unidades o libras contiene cada empaque.</small></label><label>Costo total ($)<input data-purchase-cost type="number" min="0" step="0.01" value="0.00" required></label></div><small class="purchase-line-preview">Equivalencia: 1 unidad de compra</small><button type="button" class="btn btn-outline purchase-line-remove" data-remove-purchase-line>Quitar producto</button></div>';
 modal("Registrar compra a proveedor",'<form id="supplierPurchaseForm" class="form-grid supplier-purchase-form"><p class="purchase-intro">Registra lo que compraste y cuánto inventario real representa. Ejemplo: 1 saco × 50 lb = 50 lb para un producto vendido por libra.</p><label>Proveedor<input name="supplier_name" maxlength="120" required placeholder="Nombre del proveedor"></label><label>Teléfono del proveedor<input name="supplier_phone" maxlength="40" placeholder="Opcional"></label><label>Factura o referencia<input name="reference" maxlength="100" placeholder="Número de factura, recibo o nota"></label><div class="purchase-lines-heading"><b>Productos comprados</b><button type="button" class="btn btn-outline" id="purchaseAddLine">＋ Agregar producto</button></div><div id="purchaseLines">'+line()+'</div><label>Notas<textarea name="notes" maxlength="500" placeholder="Calidad, precio negociado, condiciones..."></textarea></label><div class="purchase-total">Total de la compra: <b id="purchaseGrandTotal">$0.00</b></div><button class="btn btn-primary" id="saveSupplierPurchase">Guardar compra y actualizar existencias</button></form>');
 const form=$("#supplierPurchaseForm"),lines=$("#purchaseLines");
 const refresh=()=>{let total=0;lines.querySelectorAll(".purchase-line").forEach(row=>{const q=Number(row.querySelector("[data-purchase-qty]").value)||0,f=Number(row.querySelector("[data-purchase-factor]").value)||0,c=Number(row.querySelector("[data-purchase-cost]").value)||0,unit=row.querySelector("[data-purchase-product]").selectedOptions[0]?.dataset.unit||"unidad",added=q*f;total+=c;row.querySelector(".purchase-line-preview").textContent="Entrada calculada: "+formatQuantity(added,unit)+" · Costo por "+(unit==="libra"?"libra":"unidad")+": "+money(added>0?c/added:0)});$("#purchaseGrandTotal").textContent=money(total)};
 lines.addEventListener("input",refresh);lines.addEventListener("change",refresh);
 $("#purchaseAddLine").onclick=()=>{lines.insertAdjacentHTML("beforeend",line());refresh()};
 lines.addEventListener("click",e=>{const b=e.target.closest("[data-remove-purchase-line]");if(!b)return;if(lines.querySelectorAll(".purchase-line").length===1){notify("La compra debe incluir al menos un producto.");return}b.closest(".purchase-line").remove();refresh()});
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveSupplierPurchase"),fd=new FormData(form),items=[];let invalid=false;
  lines.querySelectorAll(".purchase-line").forEach(row=>{const productId=row.querySelector("[data-purchase-product]").value,qty=Number(row.querySelector("[data-purchase-qty]").value),unit=row.querySelector("[data-purchase-unit]").value.trim(),factor=Number(row.querySelector("[data-purchase-factor]").value),cost=Number(row.querySelector("[data-purchase-cost]").value),product=products.find(p=>String(p.id)===String(productId)),added=qty*factor,salesUnit=product?.unidad_medida||"unidad";
   if(!product||!Number.isFinite(qty)||qty<=0||!unit||!Number.isFinite(factor)||factor<=0||!Number.isFinite(cost)||cost<0||(salesUnit==="unidad"&&!Number.isInteger(added))||(salesUnit==="libra"&&Math.abs(added*2-Math.round(added*2))>1e-7)){invalid=true;return}
   items.push({product_id:productId,purchase_quantity:qty,purchase_unit:unit,conversion_factor:factor,total_cost:cost});
  });
  if(invalid||!items.length){notify("Revisa cantidades y conversiones. Las libras deben quedar en medias libras y las unidades en enteros.");return}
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
 const sync=()=>{const unit=product.selectedOptions[0]?.dataset.unit||"unidad";qty.step=unit==="libra"?"0.5":"1";qty.min=unit==="libra"?"0.5":"1";$("#manualInventoryUnitHint").textContent=unit==="libra"?"Producto vendido por libra: usa incrementos de 0.5 lb.":"Producto vendido por unidad: usa cantidades enteras.";$("#manualInventoryDirectionWrap").hidden=type.value!=="adjustment"};
 type.addEventListener("change",sync);product.addEventListener("change",sync);sync();
 form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveManualInventory"),fd=new FormData(form),quantity=Number(fd.get("quantity")),movement=String(fd.get("movement_type")),unit=product.selectedOptions[0]?.dataset.unit||"unidad";if(!Number.isFinite(quantity)||quantity<=0||(unit==="unidad"&&!Number.isInteger(quantity))||(unit==="libra"&&Math.abs(quantity*2-Math.round(quantity*2))>1e-8)){notify(unit==="libra"?"Usa incrementos de media libra.":"La cantidad debe ser un número entero.");return}
 const signed=movement==="adjustment"&&direction.value==="subtract"?-quantity:quantity;btn.disabled=true;btn.textContent="Guardando…";
 const {error}=await db.rpc("cercasv_record_inventory_movement",{p_business_id:shop.id,p_product_id:String(fd.get("product_id")),p_movement_type:movement,p_quantity:signed,p_notes:String(fd.get("notes")||"").trim()});
 if(error){notify("No se pudo registrar el movimiento: "+error.message);btn.disabled=false;btn.textContent="Guardar movimiento";return}
 notify("Movimiento registrado y existencias actualizadas.");$("#modal")?.remove();await load();await renderBusinessPage(screen);
 };
}
async function inventoryHistoryModal(shop){
 const [movesResult,purchasesResult]=await Promise.all([
  db.from("inventory_movements").select("id,product_name,sales_unit,movement_type,quantity_change,stock_before,stock_after,reference_type,notes,created_at").eq("business_id",shop.id).order("created_at",{ascending:false}).limit(100),
  db.from("supplier_purchases").select("id,supplier_name,reference,total_cost,created_at").eq("business_id",shop.id).order("created_at",{ascending:false}).limit(30)
 ]);
 if(movesResult.error||purchasesResult.error){notify("No se pudo cargar el historial: "+(movesResult.error||purchasesResult.error).message);return}
 const labels={initial:"Existencia inicial",purchase:"Compra",sale:"Venta",cancellation:"Cancelación",adjustment:"Ajuste manual",waste:"Merma",return:"Devolución"};
 const rows=(movesResult.data||[]).map(m=>'<article class="inventory-movement-row"><div><b>'+esc(m.product_name)+'</b><small>'+esc(labels[m.movement_type]||m.movement_type)+' · '+new Date(m.created_at).toLocaleString("es-SV")+'</small>'+(m.notes?'<small>'+esc(m.notes)+'</small>':'')+'</div><div class="inventory-movement-values"><strong class="'+(Number(m.quantity_change)>0?"is-in":"is-out")+'">'+(Number(m.quantity_change)>0?"+":"")+formatQuantity(m.quantity_change,m.sales_unit)+'</strong><small>'+formatQuantity(m.stock_before,m.sales_unit)+' → '+formatQuantity(m.stock_after,m.sales_unit)+'</small></div></article>').join("");
 const purchases=(purchasesResult.data||[]).map(p=>'<article class="inventory-purchase-row"><div><b>'+esc(p.supplier_name)+'</b><small>'+esc(p.reference||"Sin referencia")+' · '+new Date(p.created_at).toLocaleDateString("es-SV")+'</small></div><strong>'+money(p.total_cost)+'</strong></article>').join("");
 modal("Historial de inventario",'<div class="inventory-history"><section><h3>Compras a proveedores</h3>'+(purchases||'<p class="inventory-empty">Todavía no hay compras registradas.</p>')+'</section><section><h3>Movimientos recientes</h3>'+(rows||'<p class="inventory-empty">Todavía no hay movimientos.</p>')+'</section><p class="inventory-history-note">Se muestran hasta 30 compras y 100 movimientos recientes. Los movimientos de venta, cancelación, compra y ajuste se generan desde las operaciones del sistema.</p></div>');
}

async function renderBusinessPage(screen){
 const root=$("#businessContent");if(!root)return;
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
 const [{data:items,error:itemsError},{data:orders}] = await Promise.all([
  canManageProducts?db.from("productos").select("*").eq("negocio_id",shop.id).order("creado_en",{ascending:false}):Promise.resolve({data:[],error:null}),
  canViewOrders?db.from("pedidos").select("id,estado,total,subtotal,metodo_entrega,creado_en").eq("negocio_id",shop.id).order("creado_en",{ascending:false}):Promise.resolve({data:[],error:null})
 ]);
 if(itemsError){console.error(itemsError);root.innerHTML='<div class="business-welcome"><h2>'+esc(shop.nombre)+'</h2><p>No pudimos cargar tus productos.</p><button class="btn btn-outline" id="businessProductsRetry">Reintentar</button></div>';$("#businessProductsRetry").onclick=()=>renderBusinessPage(screen);notify("Error al cargar productos: "+itemsError.message);return}
 const list=items||[],sales=orders||[],pending=sales.filter(o=>["recibido","aceptado","preparando","costo_acordado","despachado"].includes(o.estado)).length,completed=sales.filter(o=>["entregado","recogido","recibido_comprador"].includes(o.estado)),completedOrderValue=completed.reduce((sum,o)=>sum+Number(o.total||0),0);
 const logo=shop.logo_url||"",cover=shop.portada_url||"",loc=[shop.municipio,shop.departamento].filter(Boolean).join(", ");
 root.innerHTML=businessSelector+'<section class="business-store-hero"><div class="business-store-cover" '+(cover?'style="background-image:linear-gradient(90deg,rgba(8,43,101,.68),rgba(8,43,101,.12)),url(&quot;'+esc(cover)+'&quot;)"':'')+'><span>MI TIENDA · CERCASV</span><button type="button" id="businessEditBrand" class="business-cover-edit">✎ Personalizar</button></div><div class="business-store-identity"><div class="business-store-avatar">'+(logo?'<img src="'+esc(logo)+'" alt="Logotipo de '+esc(shop.nombre)+'">':'<span>'+esc((shop.nombre||"T").charAt(0).toUpperCase())+'</span>')+'</div><div class="business-store-name"><h2>'+esc(shop.nombre)+'</h2><p>'+esc(shop.categoria||"Negocio local")+' · '+esc(loc)+'</p><span class="business-approved">● Tienda aprobada</span></div></div><p class="business-store-description">'+esc(shop.descripcion||"Agrega una descripción para presentar tu negocio a los compradores.")+'</p><div class="business-store-actions"><button class="btn btn-primary" id="businessEditBrandMain">✎ Editar apariencia y datos</button><button class="btn btn-outline" id="businessPreview">Ver tienda pública ↗</button></div></section><div class="business-section-heading"><div><h2>Resumen</h2><p>Así marcha tu negocio en CercaSV</p></div></div><div class="business-metrics business-metrics-enhanced"><div><strong>'+list.length+'</strong><small>Productos</small></div><div><strong>'+list.filter(p=>p.activo).length+'</strong><small>Publicados</small></div><div><strong>'+pending+'</strong><small>Pedidos por atender</small></div><div><strong>'+list.filter(p=>Number(p.stock)<=0).length+'</strong><small>Sin existencias</small></div></div><section class="business-performance-summary"><div><span>Actividad comercial</span><small>Acumulado de todos los pedidos registrados</small></div><article><strong>'+completed.length+'</strong><small>Pedidos completados</small></article><article><strong>'+money(completedOrderValue)+'</strong><small>Valor de pedidos completados</small></article><article><strong>'+pending+'</strong><small>Pedidos pendientes de atención</small></article></section><div class="business-section-heading"><div><h2>Administrar</h2><p>Herramientas para manejar tu tienda</p></div></div><div class="business-shortcuts business-shortcuts-enhanced"><button class="business-shortcut" id="businessOrders"><span>▣</span><b>Pedidos recibidos</b><small>'+sales.length+' pedido(s) · '+pending+' por atender</small></button><button class="business-shortcut" id="businessAddProduct"><span>＋</span><b>Agregar producto</b><small>Publica algo nuevo en tu tienda</small></button><button class="business-shortcut" id="businessEditBrandCard"><span>✎</span><b>Personalizar tienda</b><small>Logotipo, portada e información</small></button><button class="business-shortcut" id="businessPreviewCard"><span>◉</span><b>Ver como comprador</b><small>Revisa tu tienda pública</small></button>'+ (canManageInventory?'<button class="business-shortcut" id="businessInventoryManual"><span>↕</span><b>Registrar merma o ajuste</b><small>Desperdicios, devoluciones y correcciones</small></button><button class="business-shortcut" id="businessInventoryPurchase"><span>＋</span><b>Registrar compra</b><small>Compra a proveedor y suma existencias</small></button>':"")+(canViewInventory?'<button class="business-shortcut" id="businessInventoryHistory"><span>▤</span><b>Movimientos de inventario</b><small>Entradas, ventas, cancelaciones y ajustes</small></button>':"")+(["owner","admin"].includes(shop._membershipRole)?'<button class="business-shortcut" id="businessMembers"><span>♙</span><b>Colaboradores</b><small>Invita personas y administra permisos</small></button>':"")+'</div><div class="business-section-heading business-products-heading"><div><h2>Mis productos</h2><p>Controla tu catálogo y existencias</p></div><button class="btn btn-primary" id="businessAddProductTop">＋ Agregar</button></div><div class="business-product-list">'+(list.length?list.map(p=>'<article class="business-product-row"><div class="business-product-main">'+(p.imagen_url?'<img src="'+esc(p.imagen_url)+'" alt="" loading="lazy" decoding="async" width="160" height="160">':'<span class="business-product-placeholder">▧</span>')+'<div><b>'+esc(p.nombre)+'</b><small>'+money(p.precio)+' / '+unitLabel(p.unidad_medida)+' · Stock '+formatQuantity(p.stock,p.unidad_medida||"unidad")+' · '+(p.activo?"Publicado":"Borrador")+'</small></div></div>'+(canCreateProducts?'<div class="business-product-quick-edit"><label>Precio ($)<input type="number" min="0.01" step="0.01" inputmode="decimal" data-quick-price="'+esc(p.id)+'" value="'+Number(p.precio).toFixed(2)+'" '+(!canCreateProducts?'disabled':'')+'></label><label>Existencias<input type="number" min="0" step="'+(p.unidad_medida==="libra"?"0.5":"1")+'" inputmode="decimal" data-quick-stock="'+esc(p.id)+'" value="'+Number(p.stock||0)+'" readonly aria-label="Usa Registrar merma o ajuste para cambiar existencias"></label><button type="button" class="btn btn-primary" data-quick-save="'+esc(p.id)+'">Guardar</button></div>':'')+'<div class="business-product-actions"><button class="btn btn-outline" data-edit-business="'+esc(p.id)+'">Editar ficha</button><button class="btn btn-outline" data-toggle-business="'+esc(p.id)+'" data-active="'+(p.activo?"true":"false")+'">'+(p.activo?"Pausar":"Publicar")+'</button><button class="btn btn-outline" data-delete-business="'+esc(p.id)+'">Eliminar</button></div></article>').join(""):'<div class="empty-products"><h3>Aún no tienes productos</h3><p>Agrega tu primer producto para comenzar.</p></div>')+'</div>';
 
 if(!canManageProducts){root.querySelectorAll("#businessAddProduct,#businessAddProductTop,.business-products-heading,.business-product-list").forEach(el=>el.remove())}
 else if(!canCreateProducts){root.querySelectorAll("#businessAddProduct,#businessAddProductTop,[data-toggle-business],[data-delete-business]").forEach(el=>el.remove())}
 if(!canManageStore){root.querySelectorAll("#businessEditBrand,#businessEditBrandMain,#businessEditBrandCard").forEach(el=>el.remove())}
 if(!canViewOrders){root.querySelector("#businessOrders")?.remove()}
 if(!canViewStats){root.querySelector("#businessStats")?.remove()}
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