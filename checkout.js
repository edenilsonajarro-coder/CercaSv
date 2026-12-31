(function(global){
"use strict";
function create(deps){
 const {db,$,modal,notify,money,esc,formatQuantity,getCart,setCart,saveCart,getUser,authModal,cartModal,ordersModal}=deps;
 async function checkout(){
 let cart=getCart();
 const user=getUser();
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
  cart=nextCart;setCart(cart);saveCart();
  notify("El catálogo cambió. Revisa las cantidades y precios actualizados antes de continuar.");
  cartModal();return
 }
 const valid=cart.map(x=>({producto_id:x.id,cantidad:x.qty,negocio_id:live.get(String(x.id))?.negocio_id})).filter(x=>x.negocio_id);
 if(!valid.length){notify("No hay productos disponibles en el carrito.");cartModal();return}
 const businessIds=[...new Set(valid.map(x=>x.negocio_id))];
 const {data:shops,error:shopsError}=await db.from("negocios").select("id,nombre,departamento,municipio,metodos_entrega,delivery_dispatch_mode").in("id",businessIds).eq("estado","aprobado");
 if(shopsError||!shops||shops.length!==businessIds.length){notify("No se pudieron validar las opciones de entrega.");return}
 const labels={recogida:"Recogida en local",delivery:"Delivery",encomienda:"Envío por encomienda"};
 const legacyDistrictToMunicipality={"Cinquera":"Cabañas Oeste","Ilobasco":"Cabañas Oeste","Jutiapa":"Cabañas Oeste","Tejutepeque":"Cabañas Oeste","Dolores":"Cabañas Este","Guacotecti":"Cabañas Este","San Isidro":"Cabañas Este","Sensuntepeque":"Cabañas Este","Victoria":"Cabañas Este"};
 const normalizeMunicipality=value=>legacyDistrictToMunicipality[String(value||"")]||String(value||"");
 const {data:territories,error:territoryError}=await db.from("territorios").select("id,parent_id,tipo,nombre,activo").eq("activo",true).in("tipo",["departamento","municipio"]);
 if(territoryError){notify("No se pudo validar la cobertura territorial. Intenta nuevamente.");console.warn("Checkout territories:",territoryError);return}
 const municipalityId=(department,municipality)=>(territories||[]).find(t=>t.tipo==="municipio"&&t.nombre===normalizeMunicipality(municipality)&&String(t.parent_id)===String((territories||[]).find(d=>d.tipo==="departamento"&&d.nombre===department)?.id))?.id||null;
 const {data:coverageRows,error:coverageError}=await db.from("negocios_cobertura").select("negocio_id,territorio_id,delivery_habilitado,recogida_habilitada,estado").in("negocio_id",businessIds).eq("estado","activa");
 if(coverageError){notify("No se pudo validar la cobertura de las tiendas.");console.warn("Checkout coverage:",coverageError);return}
 const coverageFor=(shopId,territoryId,method)=>!!territoryId&&(coverageRows||[]).some(row=>String(row.negocio_id)===String(shopId)&&String(row.territorio_id)===String(territoryId)&&row[method+"_habilitado"]===true);
 const availabilityResults=await Promise.all(shops.map(async shop=>{
  const shopTerritory=municipalityId(shop.departamento,shop.municipio);
  const pickupAvailable=(shop.metodos_entrega||[]).includes("recogida")&&coverageFor(shop.id,shopTerritory,"recogida");
  const hasCoveredAddress=addresses.some(address=>coverageFor(shop.id,municipalityId(address.departamento,address.municipio),"delivery"));
  let deliveryAvailable=(shop.metodos_entrega||[]).includes("delivery")&&hasCoveredAddress;
  if(deliveryAvailable&&["team","mixed"].includes(shop.delivery_dispatch_mode))deliveryAvailable=true;
  else if(deliveryAvailable&&shop.delivery_dispatch_mode==="open"){
   const {data,error}=await db.rpc("cercasv_delivery_available_for_checkout",{p_business_id:shop.id});
   if(error){console.warn("Checkout delivery availability:",shop.id,error.message);deliveryAvailable=false}else deliveryAvailable=data===true;
  }else if(deliveryAvailable)deliveryAvailable=false;
  return {shop,deliveryAvailable,pickupAvailable};
 }));
 const shopOptions=availabilityResults.map(({shop,deliveryAvailable,pickupAvailable})=>({id:shop.id,nombre:shop.nombre,methods:(shop.metodos_entrega||[]).filter(method=>method==="delivery"?deliveryAvailable:method==="recogida"?pickupAvailable:method==="encomienda")}));
 if(shopOptions.some(shop=>!shop.methods.length)){notify("Una tienda no tiene métodos de entrega disponibles en este momento. Actualiza el carrito o contacta con el negocio.");return}
 const subtotal=cart.reduce((sum,item)=>sum+Number(item.price)*Number(item.qty),0);
 const addressOptions=addresses.map(a=>'<option value="'+esc(a.id)+'" '+(a.predeterminada?'selected':'')+'>'+esc(a.etiqueta+' · '+a.municipio+' · '+a.direccion)+'</option>').join("");
 const checkoutStoreSummaries=shopOptions.map(shop=>{const items=cart.filter(item=>String(item.negocio_id)===String(shop.id));const storeTotal=items.reduce((sum,item)=>sum+Number(item.price)*Number(item.qty),0);return '<section class="checkout-store-summary"><header><span>🏪</span><b>'+esc(shop.nombre)+'</b><strong>'+money(storeTotal)+'</strong></header>'+items.map(item=>'<div><span>'+esc(item.name)+' <small>× '+formatQuantity(item.qty,item.unit)+'</small></span><b>'+money(Number(item.price)*Number(item.qty))+'</b></div>').join("")+'</section>'}).join("");
 const cards=shopOptions.map(shop=>{const first=shop.methods.includes("delivery")?"delivery":shop.methods[0];return '<article class="checkout-shop-method"><b>'+esc(shop.nombre)+'</b><label>Método<select data-shop-method="'+esc(shop.id)+'">'+shop.methods.map(m=>'<option value="'+esc(m)+'" '+(m===first?'selected':'')+'>'+esc(labels[m]||m)+'</option>').join("")+'</select></label><small data-method-note="'+esc(shop.id)+'">'+(first==="recogida"?"Sin costo; recoge directamente en la tienda.":first==="encomienda"?"El vendedor indicará empresa y costo después.":"Tarifa por carretera: $1.00 + $0.50 por kilómetro.")+'</small></article>'}).join("");
 modal("Confirmar compra",'<div class="checkout-summary"><div class="checkout-hero"><span class="checkout-hero-icon">⌂</span><div><strong>Tu compra, a tu manera</strong><p>Elige cómo recibir cada pedido. Cada tienda prepara su propio envío.</p></div></div><div class="checkout-items">'+checkoutStoreSummaries+'</div><div class="checkout-subtotal"><span>Subtotal de productos</span><b>'+money(subtotal)+'</b></div><div class="checkout-section-heading"><span>01</span><div><b>Cómo recibirás tu compra</b><small>Selecciona una opción para cada tienda</small></div></div><div class="checkout-shop-methods">'+cards+'</div><div class="checkout-section-heading"><span>02</span><div><b>Dirección de referencia</b><small>Necesaria para delivery y encomienda</small></div></div><label class="checkout-address-label">Dirección<select id="checkoutAddress">'+addressOptions+'</select></label><div id="checkoutAddressInfo" class="checkout-address-info"></div><label>Indicaciones (opcional)<textarea id="checkoutNotes" maxlength="500" placeholder="Ej. llamar al llegar…"></textarea></label><div class="checkout-payment"><span class="checkout-payment-icon">$</span><div><b>Pago contraentrega</b><span>Pagarás directamente al recibir tu compra.</span></div></div><p class="checkout-shipping-note">El costo de delivery se calcula por carretera. La encomienda se cotiza después y necesitará tu confirmación.</p><div class="checkout-processing" id="checkoutProgress" hidden><span class="checkout-spinner"></span><div><b id="checkoutProgressTitle">Preparando tu compra</b><small id="checkoutProgressText">Estamos validando los datos de tus pedidos.</small></div></div><button class="btn btn-primary checkout-confirm-button" id="placeOrder"><span>Confirmar compra</span><span aria-hidden="true">→</span></button></div>');
 const addressSelect=$("#checkoutAddress"),addressInfo=$("#checkoutAddressInfo"),place=$("#placeOrder");
 const selectedAddress=()=>addresses.find(a=>String(a.id)===String(addressSelect?.value));
 const selectedMethods=()=>shopOptions.map(shop=>({negocio_id:shop.id,metodo:$("#modal [data-shop-method='"+shop.id+"']")?.value}));
 const updateAddress=()=>{const a=selectedAddress(),methods=selectedMethods(),needs=methods.some(x=>x.metodo!=="recogida"),point=!!(a?.latitud!=null&&a?.longitud!=null),unsupported=!!a&&methods.some(x=>x.metodo==="delivery"&&!coverageFor(x.negocio_id,municipalityId(a.departamento,a.municipio),"delivery"));if(addressInfo)addressInfo.innerHTML=a?'<span>'+esc([a.departamento,a.municipio,a.colonia].filter(Boolean).join(" · "))+'</span><small>'+(unsupported?"Una o más tiendas no entregan en este municipio. Cambia el método o selecciona otra dirección.":needs?(point?"Punto de entrega guardado. La distancia y el costo por carretera se calcularán al confirmar.":"Marca el punto de entrega en el mapa para calcular la ruta."):"La recogida no necesita dirección ni ubicación.")+'</small>':(!needs?'<small>Recogida en local: no necesitas guardar una dirección.</small>':addressError?'<small>No se pudieron cargar tus direcciones. Intenta nuevamente.</small>':'<small>Selecciona una dirección para delivery o encomienda.</small>');if(place){place.disabled=needs&&(!a||!point||unsupported);place.textContent=place.disabled?(unsupported?"Cobertura no disponible":"Dirección o ubicación pendiente"):"Confirmar compra"}};
 $("#modal").querySelectorAll("[data-shop-method]").forEach(sel=>sel.onchange=()=>{const note=$("#modal [data-method-note='"+sel.dataset.shopMethod+"']");if(note)note.textContent=sel.value==="recogida"?"Sin costo; recoge directamente en la tienda.":sel.value==="encomienda"?"El vendedor indicará empresa y costo después.":"Tarifa por carretera: $1.00 + $0.50 por kilómetro.";updateAddress()});
 addressSelect?.addEventListener("change",updateAddress);updateAddress();
 place.onclick=async()=>{const addr=selectedAddress(),methods=selectedMethods(),needsAddress=methods.some(x=>x.metodo!=="recogida");if(needsAddress&&addressError){notify("No se pudieron cargar tus direcciones: "+addressError.message);return}if(needsAddress&&!addr){notify("Selecciona una dirección para delivery o encomienda.");return}if(needsAddress){const territoryId=municipalityId(addr.departamento,addr.municipio);const unsupported=methods.filter(item=>item.metodo==="delivery"&&!coverageFor(item.negocio_id,territoryId,"delivery"));if(unsupported.length){notify("Una o más tiendas no tienen delivery habilitado en el municipio de esta dirección. Cambia el método o selecciona otra dirección.");return}}if(needsAddress&&(addr.latitud==null||addr.longitud==null)){notify("Marca la ubicación de tu dirección.");return}place.disabled=true;const progress=$("#checkoutProgress"),progressTitle=$("#checkoutProgressTitle"),progressText=$("#checkoutProgressText");if(progress){progress.hidden=false;progress.classList.remove("checkout-processing-error")}const hasDelivery=methods.some(x=>x.metodo==="delivery");if(progressTitle)progressTitle.textContent=hasDelivery?"Calculando rutas y preparando pedidos":"Registrando tus pedidos";if(progressText)progressText.textContent="No cierres esta ventana. Estamos validando la compra.";place.innerHTML="<span class=\"checkout-spinner\"></span><span>Procesando compra…</span>";const {data,error}=await db.functions.invoke("crear-compra-cercasv",{body:{addressId:addr?.id||null,items:valid,methods,notes:$("#checkoutNotes").value.trim()||null}}).catch(error=>({data:null,error}));if(error||data?.error){const message=data?.error||error?.message||"No se pudo registrar la compra.";if(progress){progress.classList.add("checkout-processing-error");progressTitle.textContent="No se pudo completar";progressText.textContent=message}notify(message);place.disabled=false;place.innerHTML="<span>Intentar nuevamente</span><span aria-hidden=\"true\">↻</span>";return}const created=data?.orders||[];if(!created.length){const message="No recibimos confirmación del servidor. Revisa Mis pedidos antes de volver a intentarlo.";if(progress){progress.classList.add("checkout-processing-error");progressTitle.textContent="No recibimos confirmación";progressText.textContent=message}notify(message);place.disabled=false;place.innerHTML="<span>Revisar compra</span><span aria-hidden=\"true\">↻</span>";return}cart=[];setCart(cart);saveCart();modal("Compra confirmada",'<div class="checkout-success"><div class="checkout-success-icon">✓</div><h3>¡Tu compra fue registrada!</h3><p>Se generó un pedido por tienda. El pago es contraentrega.</p><div class="checkout-created-orders">'+created.map((o,i)=>'<article><b>Pedido '+(i+1)+' · '+esc(String(o.pedido_id).slice(0,8))+'</b><div><span>Entrega</span><span>'+esc(labels[o.metodo_entrega])+'</span></div><div><span>Envío</span><span>'+(o.metodo_entrega==="encomienda"?"Pendiente de cotización":money(o.costo_envio))+'</span></div><div class="checkout-order-total"><b>Total inicial</b><b>'+money(o.total)+(o.metodo_entrega==="encomienda"?" + encomienda pendiente":"")+'</b></div></article>').join("")+'</div><button class="btn btn-primary" id="viewCreatedOrders">Ver mis pedidos</button></div>');$("#viewCreatedOrders")?.addEventListener("click",ordersModal)};
}
 return Object.freeze({checkout});
}
global.CercaSvCheckout=Object.freeze({create});
})(window);
