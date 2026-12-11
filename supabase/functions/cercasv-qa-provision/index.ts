import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const ALLOWED_ORIGINS = new Set(["https://cercasv.netlify.app"]);
const QA_USERS = [
  { email: "qa.owner@example.com", name: "QA Owner", purpose: "owner" },
  { email: "qa.admin@example.com", name: "QA Business Admin", purpose: "admin" },
  { email: "qa.operator@example.com", name: "QA Operator", purpose: "operator" },
  { email: "qa.inventory@example.com", name: "QA Inventory", purpose: "inventory" },
  { email: "qa.orders@example.com", name: "QA Orders", purpose: "orders" },
  { email: "qa.finance@example.com", name: "QA Finance", purpose: "finance" },
  { email: "qa.courier@example.com", name: "QA Courier", purpose: "courier" },
  { email: "qa.buyer@example.com", name: "QA Buyer", purpose: "buyer" },
];
const baseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
function response(body: unknown, status = 200, origin?: string | null) {
  const headers = new Headers({ ...baseHeaders, "Content-Type": "application/json" });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}
function makePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@$%*-";
  const limit = Math.floor(256 / chars.length) * chars.length;
  const result: string[] = [];
  while (result.length < 32) {
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    for (const byte of bytes) {
      if (byte >= limit) continue;
      result.push(chars[byte % chars.length]);
      if (result.length === 32) break;
    }
  }
  return result.join("");
}
async function getAllUsers(adminClient: ReturnType<typeof createClient>) {
  const users = [];
  const perPage = 1000;
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const batch = data.users || [];
    users.push(...batch);
    if (batch.length < perPage) return users;
  }
  throw new Error("Se alcanzó el límite de paginación al consultar usuarios.");
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return response({ error: "Origen no autorizado" }, 403);
  if (req.method === "OPTIONS") {
    const headers = new Headers(baseHeaders);
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") return response({ error: "Método no permitido" }, 405, origin);
  if (!PROJECT_URL || !SERVICE_ROLE_KEY || !ANON_KEY) {
    return response({ error: "La función no tiene configuradas todas las variables de Supabase." }, 500, origin);
  }
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return response({ error: "Sesión requerida" }, 401, origin);
  const authClient = createClient(PROJECT_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return response({ error: "Sesión no válida" }, 401, origin);
  const adminClient = createClient(PROJECT_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: adminRecord, error: adminError } = await adminClient
    .from("platform_admins").select("user_id").eq("user_id", authData.user.id).maybeSingle();
  if (adminError || !adminRecord) return response({ error: "Acceso exclusivo de superadministrador" }, 403, origin);
  let body: { action?: string };
  try { body = await req.json(); } catch { return response({ error: "Solicitud JSON no válida" }, 400, origin); }
  if (body.action !== "provision_qa_users") return response({ error: "Acción no permitida" }, 400, origin);

  let existing;
  try {
    existing = new Map((await getAllUsers(adminClient)).map(user => [user.email?.toLowerCase(), user]));
  } catch {
    return response({ error: "No se pudieron consultar todas las cuentas existentes." }, 500, origin);
  }
  const results = [];
  for (const qa of QA_USERS) {
    if (existing.has(qa.email)) {
      results.push({ email: qa.email, purpose: qa.purpose, status: "already_exists" });
      continue;
    }
    const password = makePassword();
    const { data, error } = await adminClient.auth.admin.createUser({
      email: qa.email,
      password,
      email_confirm: true,
      user_metadata: { nombre_completo: qa.name, cercasv_qa: true, cercasv_qa_purpose: qa.purpose },
    });
    if (error || !data.user) {
      results.push({ email: qa.email, purpose: qa.purpose, status: "error", message: error?.message || "No se creó la cuenta" });
    } else {
      existing.set(qa.email, data.user);
      results.push({ email: qa.email, purpose: qa.purpose, status: "created", password });
    }
  }
  return response({
    success: results.every(result => result.status !== "error"),
    warning: "Los correos example.com no reciben mensajes. Las contraseñas solo se muestran en esta respuesta; guárdalas de forma segura. Las cuentas creadas aún no tienen membresías de negocio.",
    accounts: results,
  }, 200, origin);
});
