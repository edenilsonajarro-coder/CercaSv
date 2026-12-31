import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Inicia sesión para continuar" }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "Tu sesión venció. Inicia sesión nuevamente." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const body = await req.json();
    const addressId = typeof body.addressId === "string" && body.addressId ? body.addressId : null;
    const items = body.items;
    const notes = typeof body.notes === "string" ? body.notes.slice(0, 500) : null;
    const methods = body.methods;
    if (!Array.isArray(items) || !items.length || !Array.isArray(methods)) return json({ error: "Faltan datos para completar la compra." }, 400);
    if (items.some((x: any) => !Number.isFinite(Number(x.cantidad)) || Number(x.cantidad) <= 0 || Math.abs(Number(x.cantidad) * 1000 - Math.round(Number(x.cantidad) * 1000)) > 1e-7)) return json({ error: "Las cantidades deben ser positivas y tener máximo tres decimales." }, 400);
    if (items.length > 50) return json({ error: "El carrito supera el límite de productos por compra." }, 400);
    const businessIds = [...new Set(items.map((x: any) => String(x.negocio_id)))];
    if (!businessIds.length || businessIds.some(id => !/^[0-9a-f-]{36}$/i.test(id))) return json({ error: "Hay productos con una tienda no válida." }, 400);
    if (methods.length !== businessIds.length || new Set(methods.map((m: any) => String(m.negocio_id))).size !== businessIds.length) return json({ error: "Selecciona un método de entrega para cada tienda." }, 400);
    if (methods.some((m: any) => !["recogida", "delivery", "encomienda"].includes(m.metodo))) return json({ error: "Selecciona un método de entrega válido." }, 400);
    const needsAddress = methods.some((m: any) => m.metodo !== "recogida");
    let address: { id: string; latitud: number | null; longitud: number | null; departamento: string; municipio: string } | null = null;
    if (needsAddress) {
      if (!addressId) return json({ error: "Selecciona una dirección para delivery o encomienda." }, 400);
      const { data, error: addressError } = await userClient.from("direcciones_entrega")
        .select("id,usuario_id,latitud,longitud,departamento,municipio").eq("id", addressId).eq("usuario_id", userData.user.id).maybeSingle();
      if (addressError || !data) {
        console.error("checkout_address_read_failed", addressError?.code, addressError?.message);
        return json({ error: "No pudimos validar tu dirección. Actualiza tus direcciones e inténtalo otra vez." }, 400);
      }
      address = data;
    }
    // Consultas de tiendas usan la sesión del comprador para respetar RLS.
    const { data: shops, error: shopError } = await userClient.from("negocios")
      .select("id,latitud,longitud,metodos_entrega,delivery_dispatch_mode,estado").in("id", businessIds).eq("estado", "aprobado");
    if (shopError || !shops || shops.length !== businessIds.length) {
      console.error("checkout_shop_read_failed", shopError?.code, shopError?.message);
      return json({ error: "Una de las tiendas ya no está disponible. Actualiza el carrito." }, 400);
    }
    // Validación territorial autoritativa: no confiar en el checkout del navegador.
    const { data: activeTerritories, error: territoryError } = await admin.from("territorios")
      .select("id,parent_id,tipo,nombre,activo")
      .eq("activo", true)
      .in("tipo", ["departamento", "municipio"]);
    if (territoryError || !activeTerritories) {
      console.error("checkout_territory_read_failed", territoryError?.code, territoryError?.message);
      return json({ error: "No pudimos validar la cobertura territorial. Intenta nuevamente." }, 503);
    }
    const departments = activeTerritories.filter((t: any) => t.tipo === "departamento");
    const municipalities = activeTerritories.filter((t: any) => t.tipo === "municipio");
    const normalizeMunicipality = (department: string, municipality: string) => {
      const legacyCabanas: Record<string, string> = {
        Cinquera: "Cabañas Oeste", Ilobasco: "Cabañas Oeste", Jutiapa: "Cabañas Oeste",
        Tejutepeque: "Cabañas Oeste", Dolores: "Cabañas Este", Guacotecti: "Cabañas Este",
        "San Isidro": "Cabañas Este", Sensuntepeque: "Cabañas Este", Victoria: "Cabañas Este"
      };
      return department === "Cabañas" ? (legacyCabanas[municipality] || municipality) : municipality;
    };
    const resolveMunicipality = (department: string, municipality: string) => {
      const normalized = normalizeMunicipality(department, municipality);
      const dept = departments.find((t: any) => t.nombre === department);
      if (!dept) return null;
      return municipalities.find((t: any) => t.parent_id === dept.id && t.nombre === normalized) || null;
    };
    const shopTerritories = new Map<string, string>();
    for (const shop of shops as any[]) {
      const { data: shopLocation, error: shopLocationError } = await admin.from("negocios")
        .select("departamento,municipio").eq("id", shop.id).maybeSingle();
      if (shopLocationError || !shopLocation) throw new Error("No pudimos validar la ubicación de una tienda.");
      const territory = resolveMunicipality(shopLocation.departamento, shopLocation.municipio);
      if (!territory) throw new Error("Una tienda no tiene un municipio activo en el catálogo territorial.");
      shopTerritories.set(String(shop.id), territory.id);
    }
    const customerTerritory = address ? resolveMunicipality(address.departamento, address.municipio) : null;
    const { data: coverageRows, error: coverageError } = await admin.from("negocios_cobertura")
      .select("negocio_id,territorio_id,delivery_habilitado,recogida_habilitada,estado")
      .in("negocio_id", businessIds).eq("estado", "activa");
    if (coverageError || !coverageRows) {
      console.error("checkout_coverage_read_failed", coverageError?.code, coverageError?.message);
      return json({ error: "No pudimos validar la cobertura de las tiendas. Intenta nuevamente." }, 503);
    }
    const deliveries = await Promise.all(shops.map(async (shop: any) => {
      const choice = methods.find((m: any) => String(m.negocio_id) === String(shop.id));
      if (!choice || !["recogida", "delivery", "encomienda"].includes(choice.metodo) || !(shop.metodos_entrega || []).includes(choice.metodo)) throw new Error("Una tienda no ofrece el método de entrega seleccionado.");
      const shopTerritoryId = shopTerritories.get(String(shop.id));
      if (choice.metodo === "recogida") {
        const covered = coverageRows.some((c: any) => String(c.negocio_id) === String(shop.id) && c.territorio_id === shopTerritoryId && c.recogida_habilitada === true);
        if (!covered) throw new Error("Esta tienda no tiene habilitada la recogida en su municipio.");
      }
      if (choice.metodo === "delivery") {
        if (!customerTerritory) throw new Error("La dirección seleccionada no pertenece a un municipio activo.");
        const covered = coverageRows.some((c: any) => String(c.negocio_id) === String(shop.id) && c.territorio_id === customerTerritory.id && c.delivery_habilitado === true);
        if (!covered) throw new Error("Esta tienda no ofrece entrega en el municipio de la dirección seleccionada.");
      }
      if (choice.metodo === "delivery" && shop.delivery_dispatch_mode === "open") {
        const { data: deliveryAvailable, error: availabilityError } = await userClient.rpc("cercasv_delivery_available_for_checkout", { p_business_id: shop.id });
        if (availabilityError || deliveryAvailable !== true) throw new Error("Actualmente no hay repartidores de CercaSV disponibles para esta tienda. Selecciona recogida en local.");
      }
      let distanceKm: number | null = null;
      if (choice.metodo !== "recogida" && (!address || address.latitud == null || address.longitud == null)) throw new Error("La dirección necesita ubicación en el mapa.");
      if (choice.metodo === "delivery") {
        if (shop.latitud == null || shop.longitud == null) throw new Error("La tienda no configuró su ubicación");
        const coords = `${shop.longitud},${shop.latitud};${address!.longitud},${address!.latitud}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        let routeResponse: Response;
        try {
          routeResponse = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=false&alternatives=false&steps=false`, { headers: { "Accept": "application/json" }, signal: controller.signal });
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") throw new Error("El cálculo de la ruta tardó demasiado. Intenta otra vez o elige recogida/encomienda.");
          throw new Error("No pudimos conectar con el servicio de rutas. Intenta nuevamente.");
        } finally { clearTimeout(timeout); }
        if (!routeResponse.ok) throw new Error("El servicio de rutas no está disponible en este momento. Intenta nuevamente.");
        const route = await routeResponse.json();
        if (route.code !== "Ok" || !route.routes?.[0]?.distance) throw new Error("No encontramos una ruta por carretera para esta tienda y dirección.");
        distanceKm = Math.round((route.routes[0].distance / 1000) * 100) / 100;
        if (distanceKm <= 0 || distanceKm > 500) throw new Error("La distancia calculada está fuera del rango permitido.");
      }
      return { negocio_id: shop.id, metodo: choice.metodo, distancia_km: distanceKm };
    }));
    // La clave privilegiada se utiliza solamente para la RPC transaccional.
    const { data, error } = await admin.rpc("crear_compra_multi_v2", {
      p_user_id: userData.user.id, p_direccion_id: addressId, p_items: items, p_entregas: deliveries, p_notas: notes
    });
    if (error) {
      console.error("checkout_create_order_failed", error.code, error.message, error.details);
      return json({ error: error.message || "No se pudo registrar la compra. No se realizó ningún pedido." }, 400);
    }
    return json({ orders: data });
  } catch (error) {
    console.error("crear-compra-cercasv:", error);
    return json({ error: error instanceof Error ? error.message : "No se pudo procesar la compra. Intenta nuevamente." }, 400);
  }
});