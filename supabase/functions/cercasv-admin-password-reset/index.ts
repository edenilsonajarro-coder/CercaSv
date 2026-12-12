import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const ALLOWED_ORIGINS = new Set([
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
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origen no autorizado" }, 403, origin);
  if (req.method === "OPTIONS") {
    const h = new Headers(headers);
    if (origin) h.set("Access-Control-Allow-Origin", origin);
    return new Response("ok", { headers: h });
  }
  if (req.method !== "POST") return reply({ error: "Método no permitido" }, 405, origin);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY) return reply({ error: "Configuración del servidor incompleta" }, 500, origin);
  const bearer = req.headers.get("Authorization") || "";
  const token = bearer.startsWith("Bearer ") ? bearer.slice(7) : "";
  if (!token) return reply({ error: "Sesión requerida" }, 401, origin);
  const authClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return reply({ error: "Sesión no válida" }, 401, origin);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: { action?: string; user_id?: string };
  try { body = await req.json(); } catch { return reply({ error: "Solicitud JSON no válida" }, 400, origin); }
  if (body.action === "complete_password_change") {
    const password = String(body.password || "");
    if (password.length < 10) return reply({ error: "La nueva contraseña no cumple los requisitos" }, 400, origin);
    if (!auth.user.email) return reply({ error: "La cuenta no tiene correo para validar la contraseña" }, 400, origin);
    const { data: verified, error: verifyError } = await authClient.auth.signInWithPassword({
      email: auth.user.email,
      password,
    });
    if (verifyError || verified.user?.id !== auth.user.id) {
      return reply({ error: "La nueva contraseña todavía no está activa. Vuelve a guardarla e inténtalo otra vez." }, 400, origin);
    }
    const { data: current, error: currentError } = await admin.auth.admin.getUserById(auth.user.id);
    if (currentError || !current.user) return reply({ error: "No se pudo validar la cuenta" }, 404, origin);
    if (current.user.app_metadata?.cercasv_password_change_required !== true) {
      return reply({ success: true, already_completed: true }, 200, origin);
    }
    const { error: clearError } = await admin.auth.admin.updateUserById(auth.user.id, {
      app_metadata: { ...current.user.app_metadata, cercasv_password_change_required: false },
    });
    if (clearError) return reply({ error: "No se pudo completar el cambio obligatorio" }, 500, origin);
    return reply({ success: true }, 200, origin);
  }
  if (body.action && body.action !== "reset_password") return reply({ error: "Acción no válida" }, 400, origin);
  const { data: permission, error: permissionError } = await admin.from("platform_admins").select("user_id").eq("user_id", auth.user.id).maybeSingle();
  if (permissionError || !permission) return reply({ error: "Acceso exclusivo de superadministrador" }, 403, origin);
  const targetId = String(body.user_id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)) return reply({ error: "Identificador de usuario no válido" }, 400, origin);
  if (targetId === auth.user.id) return reply({ error: "No puedes restablecer tu propia contraseña desde esta herramienta" }, 400, origin);
  const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetId);
  if (targetError || !target.user) return reply({ error: "No se encontró la cuenta indicada" }, 404, origin);
  const temporaryPassword = makePassword();
  const { error: updateError } = await admin.auth.admin.updateUserById(targetId, {
    password: temporaryPassword,
    app_metadata: { ...target.user.app_metadata, cercasv_password_change_required: true },
  });
  if (updateError) return reply({ error: "Supabase no pudo actualizar la contraseña" }, 500, origin);
  console.info("Admin password reset", { admin_user_id: auth.user.id, target_user_id: targetId, at: new Date().toISOString() });
  return reply({ success: true, temporary_password: temporaryPassword }, 200, origin);
});
