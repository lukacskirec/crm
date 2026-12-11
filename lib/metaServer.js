// Server-only helpers for "Connect Facebook" (Facebook and Instagram lead ads). Never import this from the app.
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { parseLead } from "@/lib/leadParse";

export const GRAPH = "https://graph.facebook.com/v25.0";
export const SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_manage_ads", "leads_retrieval"];

export function metaConfig() {
  const env = {
    appId: process.env.META_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID || "",
    secret: process.env.META_APP_SECRET || "",
    verify: process.env.META_VERIFY_TOKEN || "",
    configId: process.env.META_LOGIN_CONFIG_ID || "",
    url: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    service: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  };
  const missing = [
    !env.appId && "META_APP_ID", !env.secret && "META_APP_SECRET", !env.verify && "META_VERIFY_TOKEN",
    !env.service && "SUPABASE_SERVICE_ROLE_KEY", !env.url && "NEXT_PUBLIC_SUPABASE_URL",
  ].filter(Boolean);
  return { ...env, missing, ready: missing.length === 0 };
}

export const admin = (c) => createClient(c.url, c.service, { auth: { persistSession: false } });
export const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// who's calling: the signed-in Crewly owner or manager (Bearer <supabase access token>)
export async function caller(req, c) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const db = admin(c);
  const { data } = await db.auth.getUser(jwt);
  if (!data || !data.user) return null;
  const { data: p } = await db.from("profiles").select("id, company_id, role").eq("id", data.user.id).maybeSingle();
  if (!p || !["owner", "manager"].includes(p.role)) return null;
  return { db, profile: p };
}

export async function graph(path, params = {}, method = "GET") {
  const u = new URL(`${GRAPH}/${path.replace(/^\//, "")}`);
  const opts = { method };
  if (method === "GET") Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  else opts.body = new URLSearchParams(params);
  const r = await fetch(u, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) throw new Error((body.error && body.error.message) || `Facebook error ${r.status}`);
  return body;
}

// X-Hub-Signature-256: sha256=<hmac of the raw body with the app secret>
export function validSignature(raw, header, secret) {
  if (!header || !header.startsWith("sha256=")) return false;
  const want = crypto.createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  const got = header.slice(7);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Meta's signed_request (data deletion / deauthorize callbacks)
export function parseSignedRequest(sr, secret) {
  const [sig, payload] = String(sr || "").split(".");
  if (!sig || !payload) return null;
  const b64 = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const want = crypto.createHmac("sha256", secret).update(payload).digest();
  const got = b64(sig);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { return JSON.parse(b64(payload).toString("utf8")); } catch { return null; }
}

// a lead from Graph → Crewly's lead shape. field_data: [{ name, values: [...] }]
export function leadFromMeta(l) {
  const flat = {};
  (l.field_data || []).forEach((f) => { flat[f.name] = (f.values || []).join(", "); });
  const { lead } = parseLead(flat);
  const ig = l.platform === "ig" || l.platform === "instagram";
  const campaign = l.campaign_name || l.adset_name || l.ad_name || "";
  lead.tracking = l.is_organic
    ? { utm_source: ig ? "instagram" : "facebook", utm_campaign: `${ig ? "Instagram" : "Facebook"} lead form` }
    : { utm_source: ig ? "instagram" : "facebook", utm_medium: "paid", utm_campaign: [ig ? "Instagram" : "Facebook", campaign].filter(Boolean).join(" · ") };
  lead.extra = { ...lead.extra, ...(l.form_name ? { "Lead form": l.form_name } : {}) };
  return { lead, source: l.is_organic ? (ig ? "instagram" : "facebook") : "meta_ads" };
}
