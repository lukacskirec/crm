// Turn Facebook lead delivery on (subscribe the app to the Page's leadgen field) or off.
import { metaConfig, caller, graph, json } from "@/lib/metaServer";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const c = metaConfig();
  if (!c.ready) return json(503, { error: "Not set up yet" });
  const who = await caller(req, c);
  if (!who) return json(401, { error: "Only owners and managers can connect Facebook" });
  const { pages = [] } = await req.json().catch(() => ({}));
  const { data: rows } = await who.db.from("meta_pages").select("*").eq("company_id", who.profile.company_id);
  const out = [];
  for (const r of rows || []) {
    if (!pages.includes(r.page_id)) {
      if (r.status === "pending") await who.db.from("meta_pages").delete().eq("page_id", r.page_id);
      continue;
    }
    try {
      await graph(`${r.page_id}/subscribed_apps`, { subscribed_fields: "leadgen", access_token: r.token }, "POST");
      await who.db.from("meta_pages").update({ status: "connected", connected_at: new Date().toISOString(), last_error: "" }).eq("page_id", r.page_id);
      out.push({ id: r.page_id, name: r.name, ok: true });
    } catch (e) {
      await who.db.from("meta_pages").update({ last_error: e.message.slice(0, 300) }).eq("page_id", r.page_id);
      out.push({ id: r.page_id, name: r.name, ok: false, error: e.message });
    }
  }
  return json(200, { pages: out });
}

export async function DELETE(req) {
  const c = metaConfig();
  if (!c.ready) return json(503, { error: "Not set up yet" });
  const who = await caller(req, c);
  if (!who) return json(401, { error: "Only owners and managers can disconnect Facebook" });
  const { page_id } = await req.json().catch(() => ({}));
  const { data: r } = await who.db.from("meta_pages").select("*").eq("page_id", page_id).eq("company_id", who.profile.company_id).maybeSingle();
  if (!r) return json(404, { error: "Not found" });
  try { await graph(`${r.page_id}/subscribed_apps`, { access_token: r.token }, "DELETE"); } catch { /* already removed on Facebook's side */ }
  await who.db.from("meta_pages").delete().eq("page_id", r.page_id);
  return json(200, { ok: true });
}
