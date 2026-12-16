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
 global.CercaSvSellerCatalog=Object.freeze({compressProductImage,productStoragePath,cleanupUnreferencedProductImages});
})(window);
