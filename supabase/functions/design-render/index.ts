// design-render — an AI picture of the client's house with the sprinkler system on it.
// Works with Google Gemini, OpenAI (ChatGPT's image model), or both (then the app lets you pick per render).
// Secrets (Supabase → Edge Functions → Secrets), at least one key:
//   GEMINI_API_KEY        Google AI Studio key
//   GEMINI_IMAGE_MODEL    optional, default "gemini-3.1-flash-image"
//   OPENAI_API_KEY        platform.openai.com key (not a ChatGPT Plus subscription)
//   OPENAI_IMAGE_MODEL    optional, default "gpt-image-2.5-sunburst" (the precise-editing one)
//   OPENAI_IMAGE_QUALITY  optional: low | medium | high (default) | xhigh | max
//   AI_IMAGE_PROVIDER     optional: "gemini" or "openai", which one to use when both keys are set (default gemini)
//   DESIGN_RENDER_DAILY_LIMIT (optional, default 30 per company per 24 hours)
// Called from the app with the signed-in person's token. Everything runs as that person, so the database and
// storage rules decide what they can touch (their own company's designs, owners / managers / reps only).
//   { action: "status" }                                         -> { configured, providers: ["gemini","openai"], default, used, limit, takes_map: true }
//   { action: "render", design_id, plain, drawn, prompt, aspect, provider?, mask?, map? }  -> { render: { id, path, url, model } }
//      plain / drawn: base64 JPEGs (the aerial photo alone, and the guide: the photo with the layout and numbered heads)
//      mask: optional base64 PNG the size of `plain`, see-through where the AI may paint (used with OpenAI)
//      map: optional base64 JPEG, image 3: a flat colour map of the plan (each area a solid colour, no photo)
//   { action: "find_areas", design_id, plain, provider? }   -> { text, model }
//      asks the AI to outline the driveway, road, walkways, patio, pool, deck, house, garden beds, lawn and fences. `text` is the AI's
//      JSON reply as it came back (the app reads and checks it). Counts toward the daily limit (database update 061).
//      Optional secrets: GEMINI_VISION_MODEL (default "gemini-2.5-flash"), OPENAI_VISION_MODEL (default "gpt-4.1-mini")
//   { action: "read_sketch", plain, provider? }               -> { text, model }
//      reads a hand pencil drawing of a yard: every object it can see, with an outline, a best guess and 3 other guesses,
//      and any writing on it (sizes, materials). No design needed yet. Counts toward the daily limit ("read_sketch").
//   { action: "clean_base", design_id, plain, look: "photo" | "plan", aspect, provider? } -> { path, url, model }
//      a clean, sharp redraw of the blurry aerial photo to draw on (same framing). Saved next to the design, not in the
//      list of AI renders; counts toward the daily limit (logged in design_ai_uses as "clean_base").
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

// The clean base picture (to draw the design on): the same aerial redrawn sharp, in exactly the same place
const CLEAN_RULES = "Keep the exact same framing, camera angle (straight down), scale and position as image 1: every roof edge, building, driveway, walkway, fence, tree, lawn edge and garden bed stays exactly where it is, the same size and the same shape, right to the edges of the picture. Only draw what is really in image 1: never add a swimming pool, hot tub, pond, patio, deck, shed, play structure or any other feature that isn't there. If you can't tell what something is, keep it plain and as it looks in image 1. No sprinklers, no water, no people, no cars, no text, no labels, no arrows, no watermark.";
const CLEAN_PROMPT: Record<string, string> = {
  photo: "Image 1 is a blurry, low-detail satellite photo of a home and its yard. Redraw it as a crisp, sharp, high-resolution aerial photo taken straight down on a clear day: clean roof lines and ridges, sharp edges on the driveway and walkways, clear fence lines, healthy even green lawn, well-defined garden beds and tree canopies, natural colours, no haze, no blur, no compression noise. " + CLEAN_RULES,
  plan: "Image 1 is a blurry satellite photo of a home and its yard. Redraw it as a clean, simple, flat landscape-plan illustration seen straight down, like a professional landscape design plan: the roof as a light grey-beige shape with thin ridge lines and a soft shadow, driveway and walkways light grey concrete, lawn flat even green, garden beds brown mulch with small round shrubs, trees as round green canopies with soft shadows, fences as thin dark lines, neighbouring properties simplified in the same style. " + CLEAN_RULES,
};

// when the owner roughly outlined the yard first (image 2 = the same photo with the outlines drawn on). Only the kinds
// actually outlined are described, so nothing (like a pool) gets suggested that isn't there.
const GUIDE_KINDS: [RegExp, string][] = [
  [/^(House|Garage)\b/m, "The house roof fills the House outline exactly."],
  [/^(Driveway|Walkway|Road|Patio|Deck)\b/m, "Each outlined driveway, walkway, patio or deck is a hard surface (asphalt, concrete, pavers or wood) exactly inside its outline."],
  [/^Lawn\b/m, "Lawn is even green grass inside the Lawn outlines."],
  [/^Garden bed\b/m, "Garden beds are mulch with plants inside their outlines."],
  [/^Pool\b/m, "The outlined pool is blue water inside its outline (only there)."],
  [/^Fence\b/m, "Fences are clear fence lines exactly where they are drawn."],
];
function cleanGuide(outlines: string) {
  const said = GUIDE_KINDS.filter(([re]) => re.test(outlines)).map(([, t]) => t).join(" ");
  return "Image 2 is the same photo with the owner's rough outlines drawn on it: each outlined area is a solid colour with its name, and fences and the property line are coloured lines. Use image 2 to know exactly what each outlined area is and where its edges are, and draw clean, straight, crisp edges along those outlines. " + said +
    " Do not draw the outline lines, the colours or the names from image 2: they're only a guide. Where nothing is outlined, keep it as it is in image 1, and don't add any feature that isn't in image 1 (no swimming pool unless one is outlined). Keep image 1's framing exactly.";
}

async function gemini(prompt: string, plain: string, drawn: string, aspect: string, map = "") {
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
            ...(drawn ? [{ inline_data: { mime_type: "image/jpeg", data: drawn } }] : []),
            ...(map ? [{ inline_data: { mime_type: "image/jpeg", data: map } }] : []),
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

// OpenAI image edits: the photo + drawn photo as images, at the closest size to the design's shape
async function openai(prompt: string, plain: string, drawn: string, aspect: string, mask = "", map = "") {
  const key = Deno.env.get("OPENAI_API_KEY") || "";
  const model = Deno.env.get("OPENAI_IMAGE_MODEL") || "gpt-image-2.5-sunburst";
  const quality = Deno.env.get("OPENAI_IMAGE_QUALITY") || "high";
  const [w, h] = aspect.split(":").map(Number);
  const size = !w || !h || Math.abs(w / h - 1) < 0.15 ? "1024x1024" : w > h ? "1536x1024" : "1024x1536";
  const form = new FormData();
  form.append("model", model);
  form.append("prompt", prompt);
  form.append("size", size);
  form.append("quality", quality);
  form.append("n", "1");
  form.append("image[]", new Blob([b64ToBytes(plain)], { type: "image/jpeg" }), "aerial.jpg");
  if (drawn) form.append("image[]", new Blob([b64ToBytes(drawn)], { type: "image/jpeg" }), "aerial-with-plan.jpg");
  if (map) form.append("image[]", new Blob([b64ToBytes(map)], { type: "image/jpeg" }), "plan-colour-map.jpg");
  // where it may paint: see-through in the spray areas, solid elsewhere (applies to the first picture, the photo)
  if (mask) form.append("mask", new Blob([b64ToBytes(mask)], { type: "image/png" }), "spray-areas.png");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 140_000);
  try {
    const r = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", signal: ctl.signal, headers: { Authorization: `Bearer ${key}` }, body: form });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = (data && data.error && data.error.message) || `AI error ${r.status}`;
      throw new Error(r.status === 429 ? "The AI is busy or your OpenAI limit was reached. Try again in a minute." : /safety|moderation/i.test(m) ? "The AI didn't send a picture back (safety). Try again." : m);
    }
    const b64 = data && data.data && data.data[0] && data.data[0].b64_json;
    if (!b64) throw new Error("The AI didn't send a picture back. Try again.");
    const fmt = (data.output_format || "png").toLowerCase();
    return { bytes: b64ToBytes(b64), mime: fmt === "jpeg" || fmt === "jpg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png", model };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("The AI took too long. Try again.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- outlining the property (Find driveway & lawn) ----------
const AREAS_PROMPT = [
  "This is an aerial (top-down) photo of a house lot, for planning a lawn sprinkler system.",
  "Outline these as polygons:",
  "- Hard surfaces that must stay dry: driveway, road (the street), sidewalk, walkway (paths, stepping stones), patio, pool (the water and the pool deck around it), deck.",
  "- The house: the main building's roof outline (label house). Not sheds or neighbours' houses.",
  "- Garden beds: planted or mulched beds (label garden_bed).",
  "- Lawn: the grass areas that would be watered (front lawn, back lawn, side strips). Roughly is fine.",
  "And as lines (not closed shapes):",
  "- Fences along the property's edges (label fence): the points along the fence, in order.",
  "Don't outline trees, cars or neighbours' yards. Leave out anything you can't see clearly (for example hidden under trees) and anything very small.",
  "Each polygon: 4 to 20 points around its edge, in order. Each fence: 2 to 20 points along it. Coordinates are 0 to 1000 across the picture's width (x, left to right) and height (y, top to bottom).",
  "Reply with JSON only, exactly this shape:",
  '{"areas":[{"label":"driveway","name":"Driveway","points":[{"x":512,"y":40},{"x":600,"y":40},{"x":600,"y":380},{"x":512,"y":380}]},{"label":"fence","name":"Back fence","points":[{"x":0,"y":980},{"x":1000,"y":980}]}]}',
  "label is one of: driveway, road, sidewalk, walkway, patio, pool, deck, house, garden_bed, lawn, fence. name is a short description such as \"Front lawn\", \"Front bed\" or \"Back fence\".",
].join("\n");

// ---------- reading a pencil drawing (Start from a drawing) ----------
const SKETCH_PROMPT = [
  "This is a photo of a hand-drawn pencil sketch of a yard (front yard or backyard) by a landscaper, usually drawn from above. It may be on paper, a napkin or graph paper, and may be a little crooked or shadowed.",
  "Find every object drawn on it: patio, walkway / path, steps, ramp, deck, pool, hot tub, shed, house, garage, driveway, garden beds, lawn, trees and shrubs, retaining walls, garden walls, fences, gates, railings, edging, lights, fire pit, pergola, outdoor kitchen, and anything else.",
  "Read any writing on the drawing (labels like \"HOT TUB\", sizes like \"12x16\" or \"40 ft\", materials like \"flagstone\") and use it: a label next to or inside a shape names that shape.",
  "For each object give:",
  "- guess: your best name for it, one of: patio, walkway, steps, ramp, driveway border, railing, garden bed, mulch, lawn, edging, tree, light, retaining wall, garden wall, fire pit, pergola, outdoor kitchen, hot tub, pool, deck, fence, gate, shed, house, garage, driveway, other",
  "- others: 3 other likely names from the same list (different from guess)",
  "- name: a short description in plain words, e.g. \"Round hot tub\", \"Back patio\", \"Big maple\"",
  "- form: \"area\" (a shape with an inside), \"line\" (a wall, fence, edge or railing) or \"point\" (a single small thing: tree, light, fire pit)",
  "- points: for an area 4 to 20 points around its edge in order; for a line 2 to 20 points along it; for a point 1 point. Coordinates are 0 to 1000 across the picture's width (x, left to right) and height (y, top to bottom).",
  "- text: any writing on the drawing that belongs to it, exactly as written (or \"\")",
  "- size: a size written for it, e.g. \"12x16\", \"40 ft\", \"3 ft high\" (or \"\")",
  "- material: a material or colour written for it, e.g. \"flagstone\", \"interlock\", \"charcoal\" (or \"\")",
  "- sure: true if you are confident, false if it's a guess",
  "Leave out the paper's edges, shading, arrows, the north arrow, scribbles and crossed-out parts. Don't list the same thing twice.",
  "If you can't read the drawing (too faint, blurry, dark, cut off, or not a yard drawing), set readable to false and say why in problem, in one short sentence a landscaper would understand.",
  "Reply with JSON only, exactly this shape:",
  '{"readable":true,"problem":"","yard":"back","objects":[{"guess":"hot tub","others":["patio","pool","deck"],"name":"Square hot tub","form":"area","points":[{"x":600,"y":200},{"x":700,"y":200},{"x":700,"y":300},{"x":600,"y":300}],"text":"HOT TUB","size":"8x8","material":"","sure":true}]}',
  "yard is \"front\", \"back\" or \"\" if you can't tell.",
].join("\n");

async function geminiAreas(plain: string, prompt = AREAS_PROMPT) {
  const key = Deno.env.get("GEMINI_API_KEY") || "";
  const model = Deno.env.get("GEMINI_VISION_MODEL") || "gemini-2.5-flash";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST", signal: ctl.signal,
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: plain } }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 429 ? "The AI is busy or your Google AI limit was reached. Try again in a minute." : (data && data.error && data.error.message) || `AI error ${r.status}`);
    const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const text = parts.map((p: Record<string, any>) => p.text || "").join("");
    if (!text) throw new Error("The AI didn't send the outlines back. Try again.");
    return { text, model };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("The AI took too long. Try again.");
    throw e;
  } finally { clearTimeout(timer); }
}

async function openaiAreas(plain: string, prompt = AREAS_PROMPT) {
  const key = Deno.env.get("OPENAI_API_KEY") || "";
  const model = Deno.env.get("OPENAI_VISION_MODEL") || "gpt-4.1-mini";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", signal: ctl.signal,
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0.2, response_format: { type: "json_object" },
        messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${plain}`, detail: "high" } }] }],
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 429 ? "The AI is busy or your OpenAI limit was reached. Try again in a minute." : (data && data.error && data.error.message) || `AI error ${r.status}`);
    const text = (((data.choices || [])[0] || {}).message || {}).content || "";
    if (!text) throw new Error("The AI didn't send the outlines back. Try again.");
    return { text, model };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("The AI took too long. Try again.");
    throw e;
  } finally { clearTimeout(timer); }
}

const PROVIDERS = { gemini: "GEMINI_API_KEY", openai: "OPENAI_API_KEY" } as const;
type Provider = keyof typeof PROVIDERS;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const providers = (Object.keys(PROVIDERS) as Provider[]).filter((p) => !!Deno.env.get(PROVIDERS[p]));
  const configured = providers.length > 0;
  const wanted = (Deno.env.get("AI_IMAGE_PROVIDER") || "gemini") as Provider;
  const defaultProvider: Provider | null = providers.includes(wanted) ? wanted : providers[0] || null;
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

  if (input.action === "status") return json({ configured, providers, default: defaultProvider, used: Number(used) || 0, limit, takes_map: true, reads_sketch: true });
  if (!configured) return json({ error: "AI render isn't set up yet. See docs/DESIGN_AI_SETUP.md.", code: "setup" }, 503);
  if (input.action !== "render" && input.action !== "find_areas" && input.action !== "clean_base" && input.action !== "read_sketch") return json({ error: "Unknown action" }, 400);
  if (!["owner", "manager", "rep"].includes(me.role)) return json({ error: "Only owners, managers and sales reps can make AI renders." }, 403);
  if ((Number(used) || 0) >= limit) return json({ error: `You've made ${limit} AI renders in the last 24 hours. That's the daily limit, so try again tomorrow.`, code: "limit" }, 429);

  // Start from a drawing: read the pencil sketch (before any design exists)
  if (input.action === "read_sketch") {
    const photo = strip(input.plain);
    if (!photo || photo.length > MAX_IMAGE_B64) return json({ error: "The drawing didn't come through. Try again." }, 400);
    const asked = String(input.provider || "") as Provider;
    const which = providers.includes(asked) ? asked : defaultProvider!;
    let res;
    try { res = which === "openai" ? await openaiAreas(photo, SKETCH_PROMPT) : await geminiAreas(photo, SKETCH_PROMPT); }
    catch (e) { return json({ error: (e as Error).message }, 502); }
    await sb.from("design_ai_uses").insert({ company_id: me.company_id, design_id: null, kind: "read_sketch", model: res.model, created_by: u.user.id });
    return json({ text: res.text.slice(0, 60000), model: res.model });
  }

  const designId = String(input.design_id || "");
  const { data: design } = await sb.from("designs").select("id, company_id").eq("id", designId).maybeSingle();
  if (!design || design.company_id !== me.company_id) return json({ error: "Couldn't find that design." }, 404);

  // Find driveway & lawn: the AI outlines the property; the app reads the reply
  if (input.action === "find_areas") {
    const photo = strip(input.plain);
    if (!photo || photo.length > MAX_IMAGE_B64) return json({ error: "The photo didn't come through. Try again." }, 400);
    const asked = String(input.provider || "") as Provider;
    const which = providers.includes(asked) ? asked : defaultProvider!;
    let res;
    try { res = which === "openai" ? await openaiAreas(photo) : await geminiAreas(photo); }
    catch (e) { return json({ error: (e as Error).message }, 502); }
    // counts toward the daily limit (if database update 061 hasn't been run, it just isn't counted)
    await sb.from("design_ai_uses").insert({ company_id: me.company_id, design_id: design.id, kind: "find_areas", model: res.model, created_by: u.user.id });
    return json({ text: res.text.slice(0, 60000), model: res.model });
  }

  // A clean base picture: the same aerial, redrawn crisp (or as a plan drawing) to draw the design on
  if (input.action === "clean_base") {
    const photo = strip(input.plain);
    if (!photo || photo.length > MAX_IMAGE_B64) return json({ error: "The photo didn't come through. Try again." }, 400);
    const look = input.look === "plan" ? "plan" : "photo";
    // the owner's rough outlines (optional): a guide picture and a list
    const guide = strip(input.drawn);
    if (guide && guide.length > MAX_IMAGE_B64) return json({ error: "The outline picture is too big. Try again." }, 400);
    const outlines = String(input.outlines || "").slice(0, 4000);
    const prompt = guide ? `${CLEAN_PROMPT[look]}\n\n${cleanGuide(outlines)}${outlines ? `\nThe outlines:\n${outlines}` : ""}` : CLEAN_PROMPT[look];
    const asked = String(input.provider || "") as Provider;
    const which = providers.includes(asked) ? asked : defaultProvider!;
    let out;
    try {
      out = which === "openai"
        ? await openai(prompt, photo, guide || "", String(input.aspect || "1:1"))
        : await gemini(prompt, photo, guide || "", String(input.aspect || "1:1"));
    } catch (e) { return json({ error: (e as Error).message }, 502); }
    const ext = out.mime.includes("jpeg") || out.mime.includes("jpg") ? "jpg" : out.mime.includes("webp") ? "webp" : "png";
    const path = `${me.company_id}/designs/${design.id}/base/${crypto.randomUUID()}-ai.${ext}`;
    const up = await sb.storage.from(BUCKET).upload(path, out.bytes, { contentType: out.mime, upsert: false });
    if (up.error) return json({ error: `Couldn't save the picture: ${up.error.message}` }, 500);
    await sb.from("design_ai_uses").insert({ company_id: me.company_id, design_id: design.id, kind: "clean_base", model: out.model, created_by: u.user.id });
    const { data: signed } = await sb.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
    return json({ path, url: signed ? signed.signedUrl : "", model: out.model, look, guided: !!guide });
  }

  const plain = strip(input.plain);
  const drawn = strip(input.drawn);
  if (!plain || !drawn || plain.length > MAX_IMAGE_B64 || drawn.length > MAX_IMAGE_B64) return json({ error: "The pictures didn't come through. Try again." }, 400);
  const prompt = String(input.prompt || "").slice(0, 12000);
  // optional: the spray areas as a PNG mask, the same size as the photo (ChatGPT only paints there)
  const maskIn = strip(input.mask);
  const mask = maskIn && maskIn.length <= MAX_IMAGE_B64 ? maskIn : "";
  // optional image 3: a flat colour map of the plan
  const mapIn = strip(input.map);
  const map = mapIn && mapIn.length <= MAX_IMAGE_B64 ? mapIn : "";

  // which AI: the one asked for (if its key is set), otherwise the default
  const asked = String(input.provider || "") as Provider;
  const provider = providers.includes(asked) ? asked : defaultProvider!;
  let out;
  try {
    out = provider === "openai"
      ? await openai(prompt, plain, drawn, String(input.aspect || "1:1"), mask, map)
      : await gemini(prompt, plain, drawn, String(input.aspect || "1:1"), map);
  } catch (e) { return json({ error: (e as Error).message }, 502); }

  const id = crypto.randomUUID();
  const ext = out.mime.includes("jpeg") || out.mime.includes("jpg") ? "jpg" : out.mime.includes("webp") ? "webp" : "png";
  const path = `${me.company_id}/designs/${design.id}/renders/${id}.${ext}`;
  const up = await sb.storage.from(BUCKET).upload(path, out.bytes, { contentType: out.mime, upsert: false });
  if (up.error) return json({ error: `Couldn't save the picture: ${up.error.message}` }, 500);
  const { error: ie } = await sb.from("design_renders").insert({ id, company_id: me.company_id, design_id: design.id, path, prompt, model: out.model, created_by: u.user.id });
  if (ie) {
    await sb.storage.from(BUCKET).remove([path]);
    return json({ error: /design_renders|schema cache|does not exist/.test(ie.message) ? "AI renders need database update 058." : ie.message }, 500);
  }
  const { data: signed } = await sb.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return json({ render: { id, path, model: out.model, url: signed ? signed.signedUrl : "", created_at: new Date().toISOString(), chosen: false } });
});
