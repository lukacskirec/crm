// After the Facebook login: swap the code for a long-lived token and list the Pages they manage.
import { metaConfig, caller, graph, json } from "@/lib/metaServer";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const c = metaConfig();
  if (!c.ready) return json(503, { error: `Not set up yet: ${c.missing.join(", ")}` });
  const who = await caller(req, c);
  if (!who) return json(401, { error: "Only owners and managers can connect Facebook" });
  const { code, redirect_uri } = await req.json().catch(() => ({}));
  if (!code || !redirect_uri) return json(400, { error: "Missing code" });
  try {
    const short = await graph("oauth/access_token", { client_id: c.appId, client_secret: c.secret, redirect_uri, code });
    const long = await graph("oauth/access_token", { grant_type: "fb_exchange_token", client_id: c.appId, client_secret: c.secret, fb_exchange_token: short.access_token });
    const me = await graph("me", { fields: "id", access_token: long.access_token });
    const pages = await graph("me/accounts", { fields: "id,name,access_token,tasks", limit: "100", access_token: long.access_token });
    const list = (pages.data || []).filter((p) => p.access_token);
    if (!list.length) return json(200, { pages: [], note: "No Facebook Pages found. You need to be an admin of the Page, and tick it when Facebook asks which Pages to share." });
    const { data: taken } = await who.db.from("meta_pages").select("page_id, company_id, status").in("page_id", list.map((p) => p.id));
    const takenBy = Object.fromEntries((taken || []).map((t) => [t.page_id, t]));
    const rows = list.filter((p) => !takenBy[p.id] || takenBy[p.id].company_id === who.profile.company_id).map((p) => ({
      page_id: p.id, company_id: who.profile.company_id, name: p.name, token: p.access_token, fb_user_id: me.id, connected_by: who.profile.id,
      status: takenBy[p.id] && takenBy[p.id].status === "connected" ? "connected" : "pending",
    }));
    if (rows.length) {
      const { error } = await who.db.from("meta_pages").upsert(rows, { onConflict: "page_id" });
      if (error) return json(500, { error: /meta_pages/.test(error.message) ? "Run database update 055 first" : error.message });
    }
    return json(200, {
      pages: list.map((p) => ({ id: p.id, name: p.name, connected: !!(takenBy[p.id] && takenBy[p.id].status === "connected" && takenBy[p.id].company_id === who.profile.company_id),
        elsewhere: !!(takenBy[p.id] && takenBy[p.id].company_id !== who.profile.company_id), canAdvertise: (p.tasks || []).includes("ADVERTISE") })),
    });
  } catch (e) {
    return json(400, { error: e.message });
  }
}
