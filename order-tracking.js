(function(global){
"use strict";
function create(deps){
 const {db,notify,buyerOrdersPage}=deps;
 const orderTrackingWatches=new Map(),orderRouteCache=new Map();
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
 global.addEventListener("pagehide",stopAllOrderLocationWatches);
 return Object.freeze({stopOrderLocationWatch,stopAllOrderLocationWatches,startOrderLocationWatch,beginOrderLocationTracking,endOrderLocationTracking,confirmPickupArrival,renderOrderRouteEstimate,bindOrderTrackingRealtime,hasWatch:id=>orderTrackingWatches.has(String(id))});
}
global.CercaSvOrderTracking=Object.freeze({create});
})(window);
