import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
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
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function makePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@$%*-";
  const bytes = crypto.getRandomValues(new Uint8Array(28));
  return Array.from(bytes, b => chars[b % chars.length]).join("") + "a7!";
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return json({ error: "Sesión requerida" }, 401);
  const authClient = createClient(PROJECT_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Sesión no válida" }, 401);
  const adminClient = createClient(PROJECT_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: adminRecord, error: adminError } = await adminClient.from("platform_admins").select("user_id").eq("user_id", authData.user.id).maybeSingle();
  if (adminError || !adminRecord) return json({ error: "Acceso exclusivo de superadministrador" }, 403);
  let body: { action?: string };
  try { body = await req.json(); } catch { return json({ error: "Solicitud JSON no válida" }, 400); }
  if (body.action !== "provision_qa_users") return json({ error: "Acción no permitida" }, 400);
  const { data: listed, error: listError } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) return json({ error: "No se pudieron consultar las cuentas existentes" }, 500);
  const existing = new Map((listed.users || []).map(u => [u.email?.toLowerCase(), u]));
  const results = [];
  for (const qa of QA_USERS) {
    if (existing.has(qa.email)) {
      results.push({ email: qa.email, purpose: qa.purpose, status: "already_exists" });
      continue;
    }
    const password = makePassword();
    const { data, error } = await adminClient.auth.admin.createUser({
      email: qa.email, password, email_confirm: true,
      user_metadata: { nombre_completo: qa.name, cercasv_qa: true, cercasv_qa_purpose: qa.purpose },
    });
    if (error || !data.user) {
      results.push({ email: qa.email, purpose: qa.purpose, status: "error", message: error?.message || "No se creó la cuenta" });
    } else {
      results.push({ email: qa.email, purpose: qa.purpose, status: "created", password });
    }
  }
  return json({
    success: results.every(r => r.status !== "error"),
    warning: "Los correos example.com no reciben mensajes. Las contraseñas solo se muestran en esta respuesta; guárdalas en un lugar seguro.",
    accounts: results,
  });
});