(function(global){"use strict";function create(deps){const {db,esc,notify,authModal,renderProfileSubpage,getUser,L}=deps;async function addressPanel(){
 if(!getUser()){authModal();return}
 renderProfileSubpage("Mis direcciones",'<div class="profile-addresses"><p class="profile-subpage-lead">Administra los lugares donde recibes tus compras. Puedes guardar varias direcciones y elegir una como predeterminada.</p><div id="addresses" class="profile-address-list"><p class="admin-empty">Cargando direcciones…</p></div><button class="btn btn-primary" id="newAddress">＋ Agregar dirección</button></div>',screen=>{
  const host=screen.querySelector("#addresses");
  const draw=async()=>{
   host.innerHTML='<p class="admin-empty">Cargando direcciones…</p>';
   const {data,error}=await db.from("direcciones_entrega").select("*").eq("usuario_id",getUser().id).order("predeterminada",{ascending:false});
   if(error){host.innerHTML='<p class="admin-empty">No se pudieron cargar tus direcciones: '+esc(error.message)+'</p><button class="btn btn-outline" id="retryAddresses">Reintentar</button>';host.querySelector("#retryAddresses")?.addEventListener("click",draw);return}
   host.innerHTML=(data||[]).map(a=>'<article class="address-card"><div class="profile-address-card-head"><b>'+esc(a.etiqueta)+'</b>'+(a.predeterminada?'<span class="profile-default-tag">Predeterminada</span>':'')+'</div><p>'+esc(a.departamento)+', '+esc(a.municipio)+' · '+esc(a.colonia||"")+'</p><p>'+esc(a.direccion)+'</p>'+(a.referencias?'<small>'+esc(a.referencias)+'</small>':'')+'<div class="profile-address-actions"><button type="button" class="btn btn-outline" data-edit="'+esc(a.id)+'">Editar</button><button type="button" class="btn btn-outline" data-del="'+esc(a.id)+'">Eliminar</button></div></article>').join("")||'<div class="empty-products"><h3>Aún no tienes direcciones</h3><p>Agrega una dirección para facilitar tus próximas compras.</p></div>';
   host.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>addressForm((data||[]).find(a=>String(a.id)===b.dataset.edit))));
   host.querySelectorAll("[data-del]").forEach(b=>b.addEventListener("click",async()=>{const item=(data||[]).find(a=>String(a.id)===b.dataset.del);if(!item||!confirm("¿Eliminar la dirección «"+item.etiqueta+"»?"))return;b.disabled=true;const {error}=await db.from("direcciones_entrega").delete().eq("id",item.id).eq("usuario_id",getUser().id);if(error){notify("No se pudo eliminar: "+error.message);b.disabled=false;return}notify("Dirección eliminada");draw()}));
  };
  screen.querySelector("#newAddress")?.addEventListener("click",()=>addressForm());
  draw();
 });
}
async function addressForm(a={}){
 const territoryResult=await db.from("territorios").select("id,parent_id,tipo,nombre,activo,orden").eq("activo",true).order("orden").order("nombre");
 if(territoryResult.error){notify("No se pudo cargar el catálogo territorial: "+territoryResult.error.message);return}
 const territoryRows=territoryResult.data||[],departments=territoryRows.filter(t=>t.tipo==="departamento"),municipalities=territoryRows.filter(t=>t.tipo==="municipio");
 const municipalitiesByDepartment=Object.fromEntries(departments.map(d=>[d.nombre,municipalities.filter(m=>String(m.parent_id)===String(d.id)).map(m=>m.nombre)]));
 const selectedDepartment=departments.some(d=>d.nombre===a.departamento)?a.departamento:(departments[0]?.nombre||"");
 const legacyDistrictToMunicipality={"Cinquera":"Cabañas Oeste","Ilobasco":"Cabañas Oeste","Jutiapa":"Cabañas Oeste","Tejutepeque":"Cabañas Oeste","Dolores":"Cabañas Este","Guacotecti":"Cabañas Este","San Isidro":"Cabañas Este","Sensuntepeque":"Cabañas Este","Victoria":"Cabañas Este"};
 const savedMunicipality=legacyDistrictToMunicipality[a.municipio]||a.municipio;
 const selectedMunicipality=(municipalitiesByDepartment[selectedDepartment]||[]).includes(savedMunicipality)?savedMunicipality:(municipalitiesByDepartment[selectedDepartment]||[])[0]||"";
 const depOptions=departments.map(d=>'<option value="'+esc(d.nombre)+'" '+(selectedDepartment===d.nombre?"selected":"")+'>'+esc(d.nombre)+'</option>').join("");
 renderProfileSubpage(a.id?"Editar dirección":"Nueva dirección",'<form id="addressForm" class="form-grid address-location-form profile-subpage-form"><label>Etiqueta<input name="etiqueta" value="'+esc(a.etiqueta||"Casa")+'" required maxlength="50"></label><label>Departamento<select name="departamento" required>'+depOptions+'</select></label><label>Municipio<select name="municipio" required>'+(municipalitiesByDepartment[selectedDepartment]||[]).map(m=>'<option value="'+esc(m)+'" '+(selectedMunicipality===m?"selected":"")+' >'+esc(m)+'</option>').join("")+'</select></label><label>Colonia o sector<input name="colonia" value="'+esc(a.colonia||"")+'" maxlength="120"></label><label>Dirección exacta<input name="direccion" value="'+esc(a.direccion||"")+'" required maxlength="250" placeholder="Calle, pasaje, número de casa o local"></label><label>Referencias<textarea name="referencias" maxlength="500" placeholder="Punto de referencia, color del portón…">'+esc(a.referencias||"")+'</textarea></label><div class="address-map-heading"><b>Ubicación en el mapa</b><small>Marca el punto exacto para calcular la ruta por carretera desde cada tienda.</small></div><div id="map" class="map-box"></div><div class="address-coordinate-status" id="addressCoordinateStatus">'+(a.latitud!=null&&a.longitud!=null?"Punto de entrega guardado. Puedes moverlo en el mapa.":"Aún no has marcado el punto de entrega.")+'</div><button type="button" id="locate" class="btn btn-outline">⌖ Usar mi ubicación actual</button><label class="address-default-choice"><input type="checkbox" name="predeterminada" '+(a.predeterminada?"checked":"")+'> Usar como dirección predeterminada</label><button class="btn btn-primary" id="saveAddressButton">Guardar dirección</button></form>',screen=>{
  const departmentSelect=screen.querySelector('[name="departamento"]'),municipalitySelect=screen.querySelector('[name="municipio"]');
  departmentSelect?.addEventListener("change",()=>{const list=municipalitiesByDepartment[departmentSelect.value]||[];municipalitySelect.innerHTML=list.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join("");municipalitySelect.disabled=!list.length});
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
   navigator.geolocation.getCurrentPosition(pos=>{map.setView([pos.coords.latitude,pos.coords.longitude],17);place(pos.coords.latitude,pos.coords.longitude);button.disabled=false;button.textContent="⌖ Actualizar mi ubicación"},error=>{const messages={1:"El navegador bloqueó el acceso a tu ubicación. Permite la ubicación para este sitio o marca el punto manualmente en el mapa.",2:"No se pudo determinar tu ubicación. Comprueba el GPS o la conexión e inténtalo de nuevo, o marca el punto en el mapa.",3:"La solicitud de ubicación tardó demasiado. Inténtalo de nuevo o marca el punto manualmente en el mapa."};notify(messages[error?.code]||"No se pudo obtener la ubicación. Puedes marcar el punto manualmente en el mapa.");button.disabled=false;button.textContent="⌖ Usar mi ubicación actual"},{enableHighAccuracy:true,timeout:20000,maximumAge:60000});
  });
  setTimeout(()=>map.invalidateSize(),120);
  const form=screen.querySelector("#addressForm");
  form.onsubmit=async e=>{
   e.preventDefault();const f=new FormData(form),departamento=String(f.get("departamento")||"");
   if(!Object.prototype.hasOwnProperty.call(municipalitiesByDepartment,departamento)){notify("Selecciona un departamento disponible.");return}
   const municipio=String(f.get("municipio")||"").trim();
   if(!(municipalitiesByDepartment[departamento]||[]).includes(municipio)){notify("Selecciona un municipio disponible.");return}
   const payload={usuario_id:getUser().id,etiqueta:String(f.get("etiqueta")||"").trim(),departamento,municipio,colonia:String(f.get("colonia")||"").trim(),direccion:String(f.get("direccion")||"").trim(),referencias:String(f.get("referencias")||"").trim(),predeterminada:f.has("predeterminada"),latitud:lat,longitud:lng};
   const button=screen.querySelector("#saveAddressButton");button.disabled=true;button.textContent="Guardando…";
   let previousDefaults=[],defaultsCleared=false,defaultsRestored=false;
   try{
    if(payload.predeterminada){
     const snapshot=await db.from("direcciones_entrega").select("id").eq("usuario_id",getUser().id).eq("predeterminada",true);
     if(snapshot.error)throw snapshot.error;
     previousDefaults=(snapshot.data||[]).filter(row=>!a.id||String(row.id)!==String(a.id)).map(row=>row.id);
     if(previousDefaults.length){
      const cleared=await db.from("direcciones_entrega").update({predeterminada:false}).eq("usuario_id",getUser().id).in("id",previousDefaults);
      if(cleared.error)throw cleared.error;
      defaultsCleared=true;
     }
    }
    const res=a.id?await db.from("direcciones_entrega").update(payload).eq("id",a.id).eq("usuario_id",getUser().id):await db.from("direcciones_entrega").insert(payload);
    if(res.error){
     if(previousDefaults.length){
      const restored=await db.from("direcciones_entrega").update({predeterminada:true}).eq("usuario_id",getUser().id).in("id",previousDefaults);
      if(restored.error)throw new Error(res.error.message+" Además, no se pudo restaurar la dirección anterior: "+restored.error.message);
      defaultsRestored=true;
     }
     throw res.error;
    }
    notify("Dirección guardada");addressPanel();
   }catch(error){
    if(defaultsCleared&&!defaultsRestored&&previousDefaults.length){const restored=await db.from("direcciones_entrega").update({predeterminada:true}).eq("usuario_id",getUser().id).in("id",previousDefaults);if(!restored.error)defaultsRestored=true;else error=new Error((error?.message||"Error inesperado")+" Además, no se pudo restaurar la dirección anterior: "+restored.error.message)}
    notify("No se pudo guardar la dirección: "+(error?.message||"Error inesperado"));
    button.disabled=false;button.textContent="Guardar dirección";
   }
  };
 });
}
return Object.freeze({addressPanel,addressForm})}global.CercaSvBuyerAddresses=Object.freeze({create})})(window);