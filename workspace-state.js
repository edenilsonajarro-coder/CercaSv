/* CercaSV · Workspace state and policy helpers
 * Classic-script boundary: UI rendering stays in app.js; this module owns
 * workspace state persistence and pure workspace validation.
 */
(function(root){
 "use strict";
 const KEY="cercasv_active_workspace_v1";
 const TABS=Object.freeze({
  comprador:Object.freeze(["inicio","pedidos","cuenta"]),
  vendedor:Object.freeze(["inicio","productos","pedidos","inventario","rendimiento"]),
  repartidor:Object.freeze(["trabajo","pedidos","rendimiento","negocios","cuenta"]),
  admin:Object.freeze(["productos","negocios","pedidos","usuarios","cuentas","repartidores","recuperaciones","cobertura","cuenta"])
 });
 const WORKSPACES=Object.freeze(Object.keys(TABS));
 const BUSINESS_SECTIONS=TABS.vendedor;
 function read(){
  try{
   const raw=root.localStorage.getItem(KEY);
   if(raw===null)return {};
   const value=JSON.parse(raw);
   return value&&typeof value==="object"&&!Array.isArray(value)?value:{};
  }catch(error){
   console.warn("Workspace state read failed:",error);
   return {};
  }
 }
 function save(state){
  try{
   root.localStorage.setItem(KEY,JSON.stringify({...state,updatedAt:Date.now()}));
   return true;
  }catch(error){
   console.warn("Workspace state write failed:",error);
   return false;
  }
 }
 function normalizeWorkspace(value){return WORKSPACES.includes(value)?value:"comprador"}
 function defaultTab(workspace){
  const key=normalizeWorkspace(workspace);
  return key==="vendedor"?"inicio":key==="admin"?"negocios":key==="repartidor"?"trabajo":"inicio";
 }
 function normalizeTab(workspace,tab){
  const key=normalizeWorkspace(workspace);
  if(key==="repartidor"&&tab==="repartos")return "trabajo";
  return TABS[key].includes(tab)?tab:defaultTab(key);
 }
 function normalizeBusinessSection(section){return BUSINESS_SECTIONS.includes(section)?section:"inicio"}
 function workspaceAllowed(workspace,isAuthenticated,hasRole){
  if(!isAuthenticated)return workspace==="comprador";
  if(workspace==="comprador")return hasRole("comprador")||hasRole("admin")||hasRole("vendedor")||hasRole("repartidor");
  if(workspace==="vendedor")return hasRole("vendedor")||hasRole("admin");
  if(workspace==="repartidor")return hasRole("repartidor")||hasRole("admin");
  if(workspace==="admin")return hasRole("admin");
  return false;
 }
 function defaultWorkspace(hasRole){
  if(hasRole("admin"))return "admin";
  if(hasRole("vendedor"))return "vendedor";
  if(hasRole("repartidor"))return "repartidor";
  return "comprador";
 }
 root.CercaSvWorkspaceState=Object.freeze({
  key:KEY,tabs:TABS,read,save,normalizeWorkspace,normalizeTab,defaultTab,
  normalizeBusinessSection,workspaceAllowed,defaultWorkspace
 });
})(window);
