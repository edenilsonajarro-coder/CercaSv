/* CercaSV · Seller access boundary
 * This file intentionally uses a classic-script IIFE to preserve compatibility
 * with the existing application while responsibilities are extracted gradually.
 */
(function(root){
 "use strict";
 async function getAccessibleBusinesses(db,user){
  if(!user)return [];
  const expectedUserId=user.id;
  const [membershipResult,ownedResult]=await Promise.all([
   db.from("business_memberships").select("business_id,role,active").eq("user_id",expectedUserId).eq("active",true).neq("role","courier"),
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
 root.CercaSvSellerAccess=Object.freeze({getAccessibleBusinesses,selectedBusinessId});
})(window);
