// Facebook calls this when someone fills in a lead form on a connected Page (Facebook or Instagram ad).
// GET = Meta's one-time check when the webhook is set up. POST = a new lead.
import { metaConfig, admin, graph, validSignature, leadFromMeta } from "@/lib/metaServer";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const c = metaConfig();
  const q = new URL(req.url).searchParams;
  if (q.get("hub.mode") === "subscribe" && c.verify && q.get("hub.verify_token") === c.verify) {
    return new Response(q.get("hub.challenge") || "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req) {
  const c = metaConfig();
  const raw = await req.text();
  if (!c.ready) return new Response("Not set up", { status: 503 });
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"), c.secret)) return new Response("Bad signature", { status: 401 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response("Bad body", { status: 400 }); }
  const db = admin(c);
  for (const entry of body.entry || []) {
    for (const ch of entry.changes || []) {
      if (ch.field !== "leadgen" || !ch.value || !ch.value.leadgen_id) continue;
      const pageId = String(ch.value.page_id || entry.id);
      const { data: page } = await db.from("meta_pages").select("page_id, token, status").eq("page_id", pageId).maybeSingle();
      if (!page || page.status !== "connected") continue;
      try {
        const l = await graph(ch.value.leadgen_id, { fields: "field_data,created_time,form_id,platform,is_organic", access_token: page.token });
        // ad names need extra permission: nice to have, never required
        try { Object.assign(l, await graph(ch.value.leadgen_id, { fields: "ad_name,adset_name,campaign_name", access_token: page.token })); } catch { /* fine */ }
        try { if (l.form_id) l.form_name = (await graph(l.form_id, { fields: "name", access_token: page.token })).name; } catch { /* fine */ }
        const { lead, source } = leadFromMeta(l);
        await db.rpc("meta_lead_in", { p_page: pageId, p: lead, p_source: source });
      } catch (e) {
        await db.from("meta_pages").update({ last_error: String(e.message).slice(0, 300) }).eq("page_id", pageId);
      }
    }
  }
  // always 200 quickly, or Facebook keeps retrying
  return new Response("ok", { status: 200 });
}
