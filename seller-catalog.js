(function(global){
 "use strict";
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
   const fileName=file.name||"producto",dot=fileName.lastIndexOf("."),baseName=dot>0?fileName.slice(0,dot):fileName;
   return new File([blob],baseName+".webp",{type:"image/webp",lastModified:Date.now()});
  }catch(error){console.warn("CercaSV: no se pudo optimizar esta imagen; se usará el original.",error);return file}
  finally{if(bitmap)bitmap.close()}
 }
 function productStoragePath(url){
  try{
   const parsed=new URL(url),marker="/storage/v1/object/public/productos/",index=parsed.pathname.indexOf(marker);
   if(index<0)return null;
   let path=decodeURIComponent(parsed.pathname.slice(index+marker.length));
   while(path.startsWith("/"))path=path.slice(1);
   while(path.endsWith("/"))path=path.slice(0,-1);
   return path;
  }catch{return null}
 }
 async function cleanupUnreferencedProductImages(db,urls,excludeProductId=null,businessId=null){
  const candidates=[...new Set((urls||[]).filter(Boolean))].map(url=>({url,path:productStoragePath(url)})).filter(x=>x.path&&businessId&&x.path.startsWith(String(businessId)+"/"));
  if(!candidates.length)return {removed:0,skipped:0};
  const {data:rows,error}=await db.from("productos").select("id,imagen_url,imagenes");
  if(error||!Array.isArray(rows))return {removed:0,skipped:candidates.length};
  const referenced=new Set();
  rows.filter(row=>String(row.id)!==String(excludeProductId||"")).forEach(row=>[row.imagen_url,...(Array.isArray(row.imagenes)?row.imagenes:[])].filter(Boolean).forEach(url=>referenced.add(url)));
  const safe=candidates.filter(x=>!referenced.has(x.url)).map(x=>x.path);
  if(!safe.length)return {removed:0,skipped:candidates.length};
  const {error:removeError}=await db.storage.from("productos").remove(safe);
  return removeError?{removed:0,skipped:candidates.length}:{removed:safe.length,skipped:candidates.length-safe.length};
 }

 function createProductForm(deps){
  const {db,esc,modal, $,saleUnitOptions,unitStep,formatQuantity,notify,compressProductImage,cleanupUnreferencedProductImages,storeCache,load,activeWorkspace,renderBusinessPage}=deps;
  return async function productForm(shop,p={}){
    const inventoryOnly=shop._membershipRole==="inventory";
    const {data:cats}=await db.from("categorias").select("id,nombre").eq("activa",true);
    const existing=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];
    modal(p.id?"Editar producto":"Agregar producto",'<form id="productForm" class="form-grid product-editor"><label>Nombre<input name="nombre" value="'+esc(p.nombre||"")+'" required maxlength="120"></label><label>Descripción<textarea name="descripcion" maxlength="2000">'+esc(p.descripcion||"")+'</textarea></label><label>Unidad de venta<select name="unidad_medida" '+(inventoryOnly?'disabled':'')+'><option value="unidad" '+((p.unidad_medida||"unidad")==="unidad"?"selected":"")+'>Por unidad</option><option value="libra" '+(p.unidad_medida==="libra"?"selected":"")+'>Por libra (permite medias libras)</option></select></label><div class="product-editor-grid"><label>Precio USD<input name="precio" type="number" min="0.01" step="0.01" value="'+(p.precio||"")+'" required></label>'+(p.id?'<div class="product-stock-readonly"><span>Existencias actuales</span><strong>'+esc(formatQuantity(p.stock,p.unidad_medida||"unidad"))+'</strong><small>Las entradas y salidas se gestionan desde Inventario.</small></div>':'<label>Existencias iniciales<input name="stock" type="number" min="0" step="'+(p.unidad_medida==="libra"?"0.5":"1")+'" value="'+(p.stock??0)+'" required></label>')+'</div><label>Categoría<select name="categoria_id"><option value="">Sin categoría</option>'+(cats||[]).map(c=>'<option value="'+c.id+'" '+(p.categoria_id===c.id?"selected":"")+'>'+esc(c.nombre)+'</option>').join("")+'</select></label><div class="product-image-field"><label for="productImageFiles">Fotografías del producto</label><input id="productImageFiles" type="file" accept="image/jpeg,image/png,image/webp" multiple><small>Agrega hasta 5 imágenes JPG, PNG o WebP. Máximo 5 MB cada una. La primera será la principal.</small><div id="productGalleryPreview" class="product-gallery-preview">'+(existing.length?existing.map((url,i)=>'<div class="product-gallery-thumb"><img src="'+esc(url)+'" alt="Foto '+(i+1)+'" loading="lazy" decoding="async" width="160" height="160"><button type="button" data-remove-gallery="'+i+'">×</button>'+(i===0?'<small>Principal</small>':'')+'</div>').join(""):'<span>Las fotos aparecerán aquí</span>')+'</div></div><label class="product-publish"><input name="activo" type="checkbox" '+(p.activo?"checked":"")+'> Publicar producto</label><button class="btn btn-primary product-save" id="saveProductBtn">Guardar producto</button></form>');
    const form=$("#productForm"),input=$("#productImageFiles"),preview=$("#productGalleryPreview");let keep=[...existing],files=[],previewUrls=[];const unitSelect=form.elements.namedItem("unidad_medida"),stockField=form.elements.namedItem("stock");if(unitSelect){unitSelect.innerHTML=saleUnitOptions(p.unidad_medida||"unidad");unitSelect.value=p.unidad_medida||"unidad";unitSelect.disabled=inventoryOnly}if(stockField){const step=unitStep({unidad_medida:unitSelect?.value||p.unidad_medida||"unidad"});stockField.step=String(step);stockField.min="0"}unitSelect?.addEventListener("change",()=>{if(stockField){const step=unitStep({unidad_medida:unitSelect.value});stockField.step=String(step);stockField.min="0"}});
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
    form.onsubmit=async e=>{e.preventDefault();const btn=$("#saveProductBtn");btn.disabled=true;btn.textContent="Guardando…";const fd=new FormData(form),unit=inventoryOnly?(p.unidad_medida||"unidad"):String(fd.get("unidad_medida")||"unidad"),stock=p.id?Number(p.stock):Number(fd.get("stock")||0);const step=unitStep({unidad_medida:unit});if(!Number.isFinite(stock)||stock<0||Math.abs(stock/step-Math.round(stock/step))>1e-8){notify(step===0.5?"Las existencias deben avanzar en medias unidades.":"Las existencias deben ser un número entero.");btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}const payload={negocio_id:shop.id,nombre:inventoryOnly?p.nombre:String(fd.get("nombre")).trim(),descripcion:inventoryOnly?(p.descripcion||""):(fd.get("descripcion")||""),precio:inventoryOnly?Number(p.precio):Number(fd.get("precio")),stock,unidad_medida:unit,categoria_id:inventoryOnly?(p.categoria_id||null):(fd.get("categoria_id")||null),activo:inventoryOnly?Boolean(p.activo):fd.has("activo")};
    const productId=p.id||crypto.randomUUID(),oldImages=[...new Set([...(p.imagenes||[]),...(p.imagen_url?[p.imagen_url]:[])])];let urls=[...keep],uploadedPaths=[];
    for(let i=0;i<files.length;i++){const file=files[i],ext=file.type.split("/")[1].replace("jpeg","jpg"),path=shop.id+"/"+productId+"/"+Date.now()+"-"+i+"."+ext;const {data:uploaded,error}=await db.storage.from("productos").upload(path,file,{contentType:file.type,cacheControl:"31536000",upsert:false});if(error){if(uploadedPaths.length)await db.storage.from("productos").remove(uploadedPaths);notify("No se pudo subir una fotografía: "+error.message);btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}uploadedPaths.push(uploaded.path);urls.push(db.storage.from("productos").getPublicUrl(uploaded.path).data.publicUrl)}
    payload.imagenes=urls.slice(0,5);payload.imagen_url=payload.imagenes[0]||null;
    const res=p.id?await db.from("productos").update(payload).eq("id",p.id).eq("negocio_id",shop.id):await db.from("productos").insert({...payload,id:productId}).select("*").single();
    if(res.error){if(uploadedPaths.length)await db.storage.from("productos").remove(uploadedPaths);notify("No se pudo guardar el producto: "+res.error.message);btn.disabled=false;btn.textContent=inventoryOnly?"Guardar existencias":"Guardar producto";return}
    const removedImages=oldImages.filter(url=>!payload.imagenes.includes(url));if(removedImages.length){const cleanup=await cleanupUnreferencedProductImages(removedImages,p.id||null,shop.id);if(cleanup.skipped)console.info("CercaSV: algunas imágenes antiguas se conservaron porque no fue posible verificar que estuvieran libres.");}
    previewUrls.forEach(URL.revokeObjectURL);storeCache.clear();$("#modal")?.remove();document.body.classList.remove("modal-open");notify("Producto guardado con "+urls.length+" fotografía(s)");await load();if(activeWorkspace==="vendedor")await renderBusinessPage($("#pageScreen"));if(!p.id&&typeof p.onSaved==="function"){try{await p.onSaved(res.data||{...payload,id:productId})}catch(callbackError){console.error("CercaSV: no se pudo reanudar la compra después de crear el producto.",callbackError);notify("El producto se guardó, pero no se pudo reabrir la compra.")}}
    };
   
  };
 }

 function bindProductActions(deps){
  const {root,list,shop,canCreateProducts,screen,db,notify,load,renderBusinessPage,cleanupUnreferencedProductImages}=deps;
  root.querySelectorAll("[data-quick-save]").forEach(b=>b.onclick=async()=>{
   const id=b.dataset.quickSave,product=list.find(p=>String(p.id)===String(id)),priceInput=root.querySelector('[data-quick-price="'+id+'"]');
   if(!product||!priceInput)return;
   const price=Number(priceInput.value);
   if(!canCreateProducts||!Number.isFinite(price)||price<=0){notify(!canCreateProducts?"Tu rol no puede cambiar precios desde esta pantalla.":"El precio debe ser mayor que cero.");return}
   const payload={precio:price};b.disabled=true;b.textContent="Guardando…";
   const {error}=await db.from("productos").update(payload).eq("id",id).eq("negocio_id",shop.id);
   if(error){notify("No se pudieron guardar los cambios: "+error.message);b.disabled=false;b.textContent="Guardar";return}
   notify("Precio actualizado. Los cambios de stock se registran desde el control de inventario.");
   await load();await renderBusinessPage(screen);
  });
  root.querySelectorAll("[data-toggle-business]").forEach(b=>b.onclick=async()=>{
   const next=b.dataset.active!=="true";
   const {error}=await db.from("productos").update({activo:next}).eq("id",b.dataset.toggleBusiness).eq("negocio_id",shop.id);
   if(error){notify("No se pudo "+(next?"publicar":"pausar")+": "+error.message);return}
   notify(next?"Producto publicado":"Producto pausado");await load();renderBusinessPage(screen);
  });
  root.querySelectorAll("[data-delete-business]").forEach(b=>b.onclick=async()=>{
   if(!confirm("¿Eliminar este producto?"))return;
   const product=list.find(p=>String(p.id)===String(b.dataset.deleteBusiness));
   const oldImages=[...new Set([...(product?.imagenes||[]),...(product?.imagen_url?[product.imagen_url]:[])])];
   const {error}=await db.from("productos").delete().eq("id",b.dataset.deleteBusiness).eq("negocio_id",shop.id);
   if(error){notify("No se pudo eliminar: "+error.message);return}
   if(oldImages.length){const cleanup=await cleanupUnreferencedProductImages(oldImages,b.dataset.deleteBusiness,shop.id);if(cleanup.skipped)console.info("CercaSV: se conservaron imágenes sin verificación completa de referencias.")}
   notify("Producto eliminado");await load();renderBusinessPage(screen);
  });
 }
 global.CercaSvSellerCatalog=Object.freeze({compressProductImage,productStoragePath,cleanupUnreferencedProductImages,createProductForm,bindProductActions});
})(window);
