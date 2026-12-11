// Is "Connect Facebook" set up on this site? (no secrets returned)
import { metaConfig, SCOPES } from "@/lib/metaServer";

export const dynamic = "force-dynamic";

export async function GET() {
  const c = metaConfig();
  return new Response(JSON.stringify({ ready: c.ready, missing: c.missing, appId: c.appId || null, configId: c.configId || null, scopes: SCOPES }), { headers: { "Content-Type": "application/json" } });
}
