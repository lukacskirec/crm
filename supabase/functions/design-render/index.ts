// design-render — an AI picture of the client's house with the sprinkler system on it (Google Gemini image model).
// Secrets (Supabase → Edge Functions → Secrets):
//   GEMINI_API_KEY (required)
//   GEMINI_IMAGE_MODEL (optional, default "gemini-3.1-flash-image")
//   DESIGN_RENDER_DAILY_LIMIT (optional, default 30 per company per 24 hours)
// Called from the app with the signed-in person's token. Everything runs as that person, so the database and
// storage rules decide what they can touch (their own company's designs, owners / managers / reps only).
//   { action: "status" }                                                   -> { configured, used, limit }
//   { action: "render", design_id, plain, drawn, prompt, aspect }          -> { render: { id, path, url } }
//      plain / drawn: base64 JPEGs (the aerial photo alone, and with the layout drawn on it)
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const BUCKET = "property-photos";
const RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
const MAX_IMAGE_B64 = 4_000_000; // ~3 MB per image is plenty for a 1280 px JPEG

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const strip = (s: unknown) => String(s || "").replace(/^data:image\/\w+;base64,/, "");

async function gemini(prompt: string, plain: string, drawn: string, aspect: string) {
  const key = Deno.env.get("GEMINI_API_KEY") || "";
  const model = Deno.env.get("GEMINI_IMAGE_MODEL") || "gemini-3.1-flash-image";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 110_000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      signal: ctl.signal,
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inline_data: { mime_type: "image/jpeg", data: plain } },
            { inline_data: { mime_type: "image/jpeg", data: drawn } },
          ],
        }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: RATIOS.includes(aspect) ? aspect : "1:1" } },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = (data && data.error && data.error.message) || `AI error ${r.status}`;
      throw new Error(r.status === 429 ? "The AI is busy or your Google AI limit was reached. Try again in a minute." : m);
    }
    const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const img = parts.map((p: Record<string, any>) => p.inlineData || p.inline_data).find((d: unknown) => d && (d as any).data);
    if (!img) {
      const why = ((data.candidates || [])[0] || {}).finishReason || (data.promptFeedback || {}).blockReason || "";
      throw new Error(`The AI didn't send a picture back${why ? ` (${String(why).toLowerCase()})` : ""}. Try again.`);
    }
    return { bytes: b64ToBytes(img.data), mime: img.mimeType || img.mime_type || "image/png", model };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("The AI took too long. Try again.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const configured = !!Deno.env.get("GEMINI_API_KEY");
  const limit = Math.max(1, Number(Deno.env.get("DESIGN_RENDER_DAILY_LIMIT") || 30));

  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  // signed-in team members only; everything below runs as them
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data: u } = await sb.auth.getUser();
  if (!u || !u.user) return json({ error: "Please sign in again." }, 401);
  const { data: me } = await sb.from("profiles").select("company_id, role").eq("id", u.user.id).maybeSingle();
  if (!me || !me.company_id) return json({ error: "Please sign in again." }, 401);
  const { data: used } = await sb.rpc("design_renders_today");

  if (input.action === "status") return json({ configured, used: Number(used) || 0, limit });
  if (!configured) return json({ error: "AI render isn't set up yet. See docs/DESIGN_AI_SETUP.md.", code: "setup" }, 503);
  if (input.action !== "render") return json({ error: "Unknown action" }, 400);
  if (!["owner", "manager", "rep"].includes(me.role)) return json({ error: "Only owners, managers and sales reps can make AI renders." }, 403);
  if ((Number(used) || 0) >= limit) return json({ error: `You've made ${limit} AI renders in the last 24 hours. That's the daily limit, so try again tomorrow.`, code: "limit" }, 429);

  const designId = String(input.design_id || "");
  const { data: design } = await sb.from("designs").select("id, company_id").eq("id", designId).maybeSingle();
  if (!design || design.company_id !== me.company_id) return json({ error: "Couldn't find that design." }, 404);

  const plain = strip(input.plain);
  const drawn = strip(input.drawn);
  if (!plain || !drawn || plain.length > MAX_IMAGE_B64 || drawn.length > MAX_IMAGE_B64) return json({ error: "The pictures didn't come through. Try again." }, 400);
  const prompt = String(input.prompt || "").slice(0, 4000);

  let out;
  try { out = await gemini(prompt, plain, drawn, String(input.aspect || "1:1")); } catch (e) { return json({ error: (e as Error).message }, 502); }

  const id = crypto.randomUUID();
  const ext = out.mime.includes("jpeg") || out.mime.includes("jpg") ? "jpg" : "png";
  const path = `${me.company_id}/designs/${design.id}/renders/${id}.${ext}`;
  const up = await sb.storage.from(BUCKET).upload(path, out.bytes, { contentType: out.mime, upsert: false });
  if (up.error) return json({ error: `Couldn't save the picture: ${up.error.message}` }, 500);
  const { error: ie } = await sb.from("design_renders").insert({ id, company_id: me.company_id, design_id: design.id, path, prompt, model: out.model, created_by: u.user.id });
  if (ie) {
    await sb.storage.from(BUCKET).remove([path]);
    return json({ error: /design_renders|schema cache|does not exist/.test(ie.message) ? "AI renders need database update 058." : ie.message }, 500);
  }
  const { data: signed } = await sb.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return json({ render: { id, path, url: signed ? signed.signedUrl : "", created_at: new Date().toISOString(), chosen: false } });
});
