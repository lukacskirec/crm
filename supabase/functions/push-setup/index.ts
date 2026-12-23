// push-setup: one tap in Settings → Notifications ("Set up notifications for Crewly"), owners and managers only.
// Makes the notification keys (VAPID) if there aren't any yet, keeps the private key on the server
// (push_server, which only the service role can read), and turns on delivery: push-send runs straight away
// when a notification is made, and every minute (database update 068).
// Deploy with: supabase functions deploy push-setup
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

// the server key: new-style secret key if the project has one, otherwise the old service role key
// (this project's old service role key is retired, so the new one must come first, as in passkey)
function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const first = Object.values(keys)[0];
    if (typeof first === "string" && first) return first;
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// a VAPID key pair: P-256, public key as the raw 65-byte point, private key as the 32-byte "d" (both base64url)
async function makeKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { publicKey: b64url(pub), privateKey: String(jwk.d) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = adminKey();
  if (!service) return json({ error: "The notifications server is missing its server key. Ask Lukacs to check the Supabase secrets." }, 500);

  // who's asking: signed in, and an owner or manager (read with their own sign-in first, like email-send)
  const sb = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: u } = await sb.auth.getUser();
  if (!u || !u.user) return json({ error: "Please sign in again." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  let { data: me } = await sb.from("profiles").select("company_id, role").eq("id", u.user.id).maybeSingle();
  if (!me) ({ data: me } = await admin.from("profiles").select("company_id, role").eq("id", u.user.id).maybeSingle());
  if (!me) return json({ error: "Couldn't read your account. Sign out and back in, then try again." }, 403);
  if (!["owner", "manager"].includes(me.role)) return json({ error: "Only an owner or manager can set up notifications." }, 403);

  const { data: row, error: readErr } = await admin.from("push_server").select("public_key, private_key").eq("id", 1).maybeSingle();
  if (readErr) return json({ error: /push_server|schema cache|does not exist/.test(readErr.message) ? "Notifications need database update 068 first." : readErr.message, code: "setup" }, 500);

  let made = false;
  if (!row || !row.public_key || !row.private_key) {
    const k = await makeKeys();
    const { error } = await admin.from("push_server").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey, updated_at: new Date().toISOString() });
    if (error) return json({ error: error.message }, 500);
    made = true;
  }
  const { error: dErr } = await admin.rpc("push_setup_delivery", { p_url: `${url}/functions/v1/push-send`, p_gateway_key: anon });
  if (dErr) return json({ error: `Keys are saved, but delivery couldn't be switched on: ${dErr.message}` }, 500);
  return json({ ok: true, made });
});
