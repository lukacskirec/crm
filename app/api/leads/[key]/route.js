// Leads from any website, Zapier/Make, Wix Automations, WordPress form plugins and Google Ads lead forms.
// POST https://<site>/api/leads/<secret key>[?source=facebook]. The key is checked by the database (lead_intake).
import { createClient } from "@supabase/supabase-js";
import { parseLead, sourceFromQuery } from "@/lib/leadParse";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET() {
  return reply(200, { ok: true, message: "Crewly lead address. Send leads here with POST." });
}

export async function POST(req, { params }) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return reply(503, { ok: false, error: "Not set up" });
  const query = Object.fromEntries(new URL(req.url).searchParams.entries());
  let body = {};
  try {
    const type = req.headers.get("content-type") || "";
    const text = await req.text();
    if (text.length > 100000) return reply(413, { ok: false, error: "Too large" });
    if (/json/.test(type) || /^\s*[{[]/.test(text)) body = JSON.parse(text || "{}");
    else body = Object.fromEntries(new URLSearchParams(text).entries());
  } catch {
    return reply(400, { ok: false, error: "Couldn't read that. Send JSON or a normal form post." });
  }
  // Google lead form ads also send the key in the body
  const key = String(params.key || body.google_key || "");
  const { lead, channel } = parseLead(body, query);
  const source = channel === "google" ? "google_ads" : sourceFromQuery(query);
  const supabase = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("lead_intake", { p_key: key, p: lead, p_channel: channel, p_source: source });
  if (error) {
    const m = error.message || "";
    if (/Unknown key/.test(m)) return reply(401, { ok: false, error: "Unknown key" });
    if (/Too many/.test(m)) return reply(429, { ok: false, error: m });
    return reply(500, { ok: false, error: "Couldn't save the lead" });
  }
  return reply(data && data.ok === false ? 422 : 200, data || { ok: true });
}
