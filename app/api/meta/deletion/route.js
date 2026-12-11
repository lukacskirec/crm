// Meta's "data deletion" and "deauthorize" callbacks: when someone removes Crewly from their Facebook account,
// forget the Pages they connected and their tokens.
import crypto from "crypto";
import { metaConfig, admin, parseSignedRequest } from "@/lib/metaServer";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const c = metaConfig();
  if (!c.ready) return new Response("Not set up", { status: 503 });
  const form = new URLSearchParams(await req.text());
  const data = parseSignedRequest(form.get("signed_request"), c.secret);
  if (!data || !data.user_id) return new Response("Bad request", { status: 400 });
  await admin(c).from("meta_pages").delete().eq("fb_user_id", String(data.user_id));
  const code = crypto.randomBytes(8).toString("hex");
  const site = new URL(req.url).origin;
  return new Response(JSON.stringify({ url: `${site}/privacy#facebook`, confirmation_code: code }), { headers: { "Content-Type": "application/json" } });
}
