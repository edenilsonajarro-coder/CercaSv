import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const orsKey = Deno.env.get("ORS_API_KEY");
  const authorization = req.headers.get("Authorization") || "";
  if (!url || !anon) return json({ error: "Servicio de seguimiento no configurado." }, 503);
  if (!authorization.startsWith("Bearer ")) return json({ error: "Inicia sesión para continuar." }, 401);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Tu sesión venció. Inicia sesión nuevamente." }, 401);

  try {
    const body = await req.json();
    const orderId = typeof body.order_id === "string" ? body.order_id : "";
    const trackingType = body.tracking_type;
    if (!/^[0-9a-f-]{36}$/i.test(orderId) || !["delivery", "pickup"].includes(trackingType)) {
      return json({ error: "Pedido o tipo de seguimiento no válido." }, 400);
    }

    const { data: order, error: orderError } = await userClient
      .from("pedidos")
      .select("id,metodo_entrega,estado,latitud,longitud,negocios(latitud,longitud)")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError || !order) return json({ error: "No tienes acceso a este pedido." }, 404);

    const { data: tracking, error: trackingError } = await userClient
      .from("order_tracking")
      .select("tracking_type,latitude,longitude,status,expires_at,updated_at")
      .eq("order_id", orderId)
      .maybeSingle();
    if (trackingError || !tracking || tracking.tracking_type !== trackingType) {
      return json({ error: "No hay una ubicación disponible para este pedido." }, 404);
    }
    if (tracking.status !== "active" || new Date(tracking.expires_at).getTime() <= Date.now()) {
      return json({ error: "La ubicación compartida ya no está activa." }, 409);
    }

    let destination: [number, number] | null = null;
    if (trackingType === "delivery" && order.metodo_entrega === "delivery" && order.estado === "en_camino") {
      if (order.latitud == null || order.longitud == null) return json({ error: "El pedido no tiene coordenadas de entrega." }, 422);
      destination = [Number(order.longitud), Number(order.latitud)];
    } else if (trackingType === "pickup" && order.metodo_entrega === "recogida" && order.estado === "listo_recoger") {
      const shop = Array.isArray(order.negocios) ? order.negocios[0] : order.negocios;
      if (shop?.latitud == null || shop?.longitud == null) return json({ error: "La tienda todavía no configuró su ubicación." }, 422);
      destination = [Number(shop.longitud), Number(shop.latitud)];
    } else {
      return json({ error: "El pedido ya no está en una etapa de seguimiento." }, 409);
    }

    if (!orsKey) return json({ error: "Falta configurar la clave de rutas ORS_API_KEY en Supabase.", code: "route_provider_not_configured" }, 503);

    const origin: [number, number] = [Number(tracking.longitude), Number(tracking.latitude)];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let routeResponse: Response;
    try {
      routeResponse = await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-car", {
        method: "POST",
        headers: { "Authorization": orsKey, "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ coordinates: [origin, destination], instructions: false }),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return json({ error: "El cálculo de la ruta tardó demasiado. Intenta actualizar nuevamente." }, 504);
      }
      return json({ error: "No pudimos conectar con el servicio de rutas." }, 502);
    } finally {
      clearTimeout(timeout);
    }

    if (!routeResponse.ok) {
      const detail = await routeResponse.text().catch(() => "");
      console.error("ORS route error", routeResponse.status, detail.slice(0, 500));
      return json({ error: routeResponse.status === 429 ? "Se alcanzó temporalmente el límite de consultas de rutas." : "El servicio de rutas no está disponible en este momento." }, routeResponse.status === 429 ? 429 : 502);
    }

    const route = await routeResponse.json();
    const summary = route?.routes?.[0]?.summary;
    if (!Number.isFinite(summary?.distance) || !Number.isFinite(summary?.duration)) {
      return json({ error: "No encontramos una ruta válida entre los puntos." }, 422);
    }
    return json({
      distance_m: Math.round(summary.distance),
      duration_s: Math.round(summary.duration),
      duration_min: Math.max(1, Math.ceil(summary.duration / 60)),
      updated_at: tracking.updated_at,
      attribution: "© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors",
    });
  } catch (error) {
    console.error("cercasv-route-estimate", error);
    return json({ error: "No se pudo calcular la ruta. Intenta nuevamente." }, 400);
  }
});