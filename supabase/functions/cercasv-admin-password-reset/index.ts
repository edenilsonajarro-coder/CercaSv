import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const ALLOWED_ORIGINS = new Set([
  "https://cercasv.pages.dev",
  "https://redesign-cercasv-identidad-2.cercasv.pages.dev",
  "https://cercasv.netlify.app",
]);
const headers = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
function reply(body: unknown, status: number, origin: string | null) {
  const h = new Headers({ ...headers, "Content-Type": "application/json" });
  if (origin && ALLOWED_ORIGINS.has(origin)) h.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers: h });
}
function makePassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@$%*-";
  const max = Math.floor(256 / alphabet.length) * alphabet.length;
  let password = "";
  while (password.length < 20) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    for (const byte of bytes) {
      if (byte >= max) continue;
      password += alphabet[byte % alphabet.length];
      if (password.length === 20) break;
    }
  }
  return password;
}
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origen no autorizado" }, 403, origin);
  if (req.method === "OPTIONS") {
    const h = new Headers(headers);
    if (origin && ALLOWED_ORIGINS.has(origin)) h.set("Access-Control-Allow-Origin", origin);
    return new Response("ok", { headers: h });
  }
  if (req.method !== "POST") return reply({ error: "Método no permitido" }, 405, origin);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY) return reply({ error: "Configuración del servidor incompleta" }, 500, origin);
  let body: { action?: string; email?: string; request_id?: string; user_id?: string; password?: string; verification_confirmed?: boolean; verification_method?: string };
  try { body = await req.json(); } catch { return reply({ error: "Solicitud JSON no válida" }, 400, origin); }
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const authClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const bearer = req.headers.get("Authorization") || "";
  const token = bearer.startsWith("Bearer ") ? bearer.slice(7) : "";
  let actor: { id: string; email?: string } | null = null;
  if (token) {
    const { data, error } = await authClient.auth.getUser(token);
    if (!error && data.user) actor = { id: data.user.id, email: data.user.email };
  }

  // Public intake: same response for existing and unknown emails to prevent account enumeration.
  if (body.action === "create_request") {
    const forwardedFor = req.headers.get("x-forwarded-for") || "";
    const clientIp = (req.headers.get("cf-connecting-ip") || forwardedFor.split(",")[0] || "unknown").trim();
    const ipDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SERVICE_ROLE_KEY + ":" + clientIp));
    const ipHash = Array.from(new Uint8Array(ipDigest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
    const ipSince = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: ipCount, error: ipCountError } = await admin.from("cercasv_password_recovery_requests")
      .select("id", { count: "exact", head: true }).eq("request_ip_hash", ipHash).gte("created_at", ipSince);
    if (ipCountError) return reply({ error: "No se pudo registrar la solicitud." }, 500, origin);
    if ((ipCount || 0) >= 10) return reply({ success: true, message: "Si los datos corresponden a una cuenta, administración podrá revisar la solicitud." }, 200, origin);
    const email = String(body.email || "").trim().toLowerCase();
    if (email.length > 254 || !emailPattern.test(email)) return reply({ error: "Escribe un correo electrónico válido." }, 400, origin);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error: countError } = await admin.from("cercasv_password_recovery_requests")
      .select("id", { count: "exact", head: true }).eq("request_email", email).gte("created_at", since);
    if (countError) return reply({ error: "No se pudo registrar la solicitud." }, 500, origin);
    if ((count || 0) < 3) {
      const { data: profile, error: profileError } = await admin.from("perfiles").select("id").ilike("correo", email).maybeSingle();
      if (profileError) return reply({ error: "No se pudo registrar la solicitud." }, 500, origin);
      const { data: pending, error: pendingError } = await admin.from("cercasv_password_recovery_requests")
        .select("id").eq("request_email", email).eq("status", "pending").maybeSingle();
      if (pendingError) return reply({ error: "No se pudo registrar la solicitud." }, 500, origin);
      if (!pending) {
        const { error } = await admin.from("cercasv_password_recovery_requests").insert({
          request_email: email, user_id: profile?.id || null, request_ip_hash: ipHash, status: "pending",
        });
        if (error) console.error("Recovery request insert failed", error.message);
      }
    }
    return reply({ success: true, message: "Si los datos corresponden a una cuenta, administración podrá revisar la solicitud." }, 200, origin);
  }

  if (!actor) return reply({ error: "Sesión no válida o expirada." }, 401, origin);

  if (body.action === "complete_password_change") {
    const password = String(body.password || "");
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{10,}$/.test(password)) return reply({ error: "La nueva contraseña debe tener al menos 10 caracteres, una mayúscula, una minúscula y un número." }, 400, origin);
    if (!actor.email) return reply({ error: "La cuenta no tiene correo para validar la contraseña." }, 400, origin);
    const { data: verified, error: verifyError } = await authClient.auth.signInWithPassword({ email: actor.email, password });
    if (verifyError || verified.user?.id !== actor.id) return reply({ error: "No se pudo validar la nueva contraseña." }, 400, origin);
    const { data: current, error: currentError } = await admin.auth.admin.getUserById(actor.id);
    if (currentError || !current.user) return reply({ error: "No se pudo validar la cuenta." }, 404, origin);
    const requestId = current.user.app_metadata?.cercasv_password_recovery_request_id;
    if (current.user.app_metadata?.cercasv_password_change_required !== true) return reply({ success: true, already_completed: true }, 200, origin);
    const { error: clearError } = await admin.auth.admin.updateUserById(actor.id, {
      app_metadata: { ...current.user.app_metadata, cercasv_password_change_required: false, cercasv_password_recovery_request_id: null },
    });
    if (clearError) return reply({ error: "No se pudo completar el cambio obligatorio." }, 500, origin);
    if (requestId) {
      await admin.from("cercasv_password_recovery_requests").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", requestId).eq("user_id", actor.id);
    }
    await admin.from("audit_logs").insert({ actor_id: actor.id, action: "password_recovery_completed", entity_type: "password_recovery_request", entity_id: requestId || actor.id, details: { method: "temporary_password" } });
    return reply({ success: true }, 200, origin);
  }

  const { data: permission, error: permissionError } = await admin.from("platform_admins").select("user_id").eq("user_id", actor.id).maybeSingle();
  if (permissionError || !permission) return reply({ error: "Acceso exclusivo de superadministrador." }, 403, origin);

  if (body.action === "list_requests") {
    const { data: requests, error } = await admin.from("cercasv_password_recovery_requests")
      .select("id,request_email,user_id,status,created_at,reviewed_at,verification_method").order("created_at", { ascending: false }).limit(100);
    if (error) return reply({ error: "No se pudieron cargar las solicitudes." }, 500, origin);
    const enriched = await Promise.all((requests || []).map(async (request) => {
      if (!request.user_id) return { ...request, email: request.request_email, nombre: null, phone: null };
      const [{ data: profile }, { data: auth }] = await Promise.all([
        admin.from("perfiles").select("nombre_completo,correo").eq("id", request.user_id).maybeSingle(),
        admin.auth.admin.getUserById(request.user_id),
      ]);
      return { ...request, email: request.request_email, nombre: profile?.nombre_completo || null, phone: auth?.user?.user_metadata?.telefono || null };
    }));
    return reply({ success: true, requests: enriched }, 200, origin);
  }

  if (body.action === "reject_request") {
    const requestId = String(body.request_id || "");
    const { data: updated, error } = await admin.from("cercasv_password_recovery_requests")
      .update({ status: "rejected", reviewed_by: actor.id, reviewed_at: new Date().toISOString() })
      .eq("id", requestId).eq("status", "pending").select("id").maybeSingle();
    if (error || !updated) return reply({ error: "La solicitud no existe o ya fue procesada." }, 409, origin);
    await admin.from("audit_logs").insert({ actor_id: actor.id, action: "password_recovery_rejected", entity_type: "password_recovery_request", entity_id: requestId, details: {} });
    return reply({ success: true }, 200, origin);
  }

  if (body.action === "reset_request") {
    const requestId = String(body.request_id || "");
    const method = String(body.verification_method || "");
    if (body.verification_confirmed !== true || !["phone_call", "in_person"].includes(method)) return reply({ error: "Debes confirmar una verificación de identidad válida." }, 400, origin);
    const { data: request, error: requestError } = await admin.from("cercasv_password_recovery_requests")
      .select("id,request_email,user_id,status").eq("id", requestId).eq("status", "pending").maybeSingle();
    if (requestError || !request) return reply({ error: "La solicitud no existe o ya fue procesada." }, 404, origin);
    if (!request.user_id) return reply({ error: "No se encontró una cuenta asociada a ese correo." }, 404, origin);
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(request.user_id);
    if (targetError || !target.user || target.user.email?.toLowerCase() !== request.request_email) return reply({ error: "No se pudo validar la cuenta asociada." }, 404, origin);
    const registeredPhone = String(target.user.user_metadata?.telefono || "").trim();
    if (method === "phone_call" && !registeredPhone) return reply({ error: "La cuenta no tiene un teléfono registrado. Usa verificación presencial." }, 400, origin);
    const temporaryPassword = makePassword();
    const { error: updateError } = await admin.auth.admin.updateUserById(request.user_id, {
      password: temporaryPassword,
      app_metadata: { ...target.user.app_metadata, cercasv_password_change_required: true, cercasv_password_recovery_request_id: requestId },
    });
    if (updateError) return reply({ error: "Supabase no pudo actualizar la contraseña." }, 500, origin);
    const { error: markError } = await admin.from("cercasv_password_recovery_requests").update({
      status: "reset_issued", reviewed_by: actor.id, reviewed_at: new Date().toISOString(), verification_method: method,
    }).eq("id", requestId).eq("status", "pending");
    if (markError) return reply({ error: "La contraseña cambió, pero no se pudo actualizar el estado. Contacta al soporte." }, 500, origin);
    await admin.from("audit_logs").insert({ actor_id: actor.id, action: "password_recovery_reset_issued", entity_type: "password_recovery_request", entity_id: requestId, details: { verification_method: method, target_user_id: request.user_id } });
    return reply({ success: true, temporary_password: temporaryPassword }, 200, origin);
  }

  if (body.action === "reset_password") {
    const targetId = String(body.user_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId) || targetId === actor.id) return reply({ error: "Identificador de usuario no válido." }, 400, origin);
    const { data: target, error } = await admin.auth.admin.getUserById(targetId);
    if (error || !target.user) return reply({ error: "No se encontró la cuenta indicada." }, 404, origin);
    const temporaryPassword = makePassword();
    const { error: updateError } = await admin.auth.admin.updateUserById(targetId, {
      password: temporaryPassword,
      app_metadata: { ...target.user.app_metadata, cercasv_password_change_required: true, cercasv_password_recovery_request_id: null },
    });
    if (updateError) return reply({ error: "Supabase no pudo actualizar la contraseña." }, 500, origin);
    await admin.from("audit_logs").insert({ actor_id: actor.id, action: "admin_password_reset", entity_type: "auth_user", entity_id: targetId, details: {} });
    return reply({ success: true, temporary_password: temporaryPassword }, 200, origin);
  }
  return reply({ error: "Acción no válida." }, 400, origin);
});
