// ai-write — Claude (Anthropic) helps write quotes: rewrite in a tone, fix spelling, draft contracts.
// Secrets (Supabase → Edge Functions → Secrets): ANTHROPIC_API_KEY (required), ANTHROPIC_MODEL (optional).
// Called from the app with the signed-in person's token:
//   { action: "status" }                                   -> { configured }
//   { action: "rewrite", text, tone }                      -> { text }
//   { action: "spelling", text }                           -> { text }
//   { action: "contract", service, company, answers }      -> { text }
//   { action: "receipt", image (base64), media_type }      -> { receipt: { vendor, date, subtotal, tax, total, category } }
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const TONES: Record<string, string> = {
  professional: "professional and polished, like a respected trades company",
  friendly: "warm and friendly, still clear and businesslike",
  casual: "relaxed and conversational, plain everyday words",
  firm: "firm and direct, polite but leaving no room for confusion (good for payment terms and policies)",
  shorter: "much shorter and tighter, keeping every important fact",
};

async function claude(system: string, user: string | unknown[], maxTokens = 1200) {
  const key = Deno.env.get("ANTHROPIC_API_KEY") || "";
  const model = Deno.env.get("ANTHROPIC_MODEL") || "claude-haiku-5-5";
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data && data.error && data.error.message) || `AI error ${r.status}`);
  return ((data.content || []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("") || "").trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const configured = !!Deno.env.get("ANTHROPIC_API_KEY");

  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (input.action === "status") return json({ configured });
  if (!configured) return json({ error: "AI isn't set up yet. See docs/AI_SETUP.md." }, 503);

  // signed-in team members only
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data: u } = await sb.auth.getUser();
  if (!u || !u.user) return json({ error: "Please sign in again." }, 401);

  const text = String(input.text || "").slice(0, 8000);
  try {
    if (input.action === "rewrite") {
      if (!text.trim()) return json({ error: "Nothing to rewrite." }, 400);
      const tone = TONES[String(input.tone)] || TONES.professional;
      const out = await claude(
        "You rewrite text written by a landscaping / home-services business owner for their client quotes. " +
          "Keep every fact, number, price, date, measurement, product name and promise exactly as given. Do not invent anything. " +
          "Fix spelling and grammar. Use Canadian English spelling. Reply with only the rewritten text: no preamble, no quotes, no notes.",
        `Rewrite this so it sounds ${tone}:\n\n${text}`,
      );
      return json({ text: out });
    }
    if (input.action === "spelling") {
      if (!text.trim()) return json({ error: "Nothing to check." }, 400);
      const out = await claude(
        "You fix spelling, typos, grammar and punctuation only. Keep the writer's words, tone, meaning, line breaks and every fact exactly as they are. " +
          "Use Canadian English spelling. Reply with only the corrected text: no preamble, no notes.",
        text,
      );
      return json({ text: out });
    }
    if (input.action === "contract") {
      const answers = JSON.stringify(input.answers || {}, null, 2).slice(0, 6000);
      const out = await claude(
        "You draft a clear, plain-language service contract template for a small Ontario, Canada home-services company. " +
          "Use only the business's answers below; where something isn't answered, leave it out rather than inventing terms. " +
          "Use numbered sections with short headings. Use these placeholders exactly where they belong: {{client_name}}, {{job_address}}, " +
          "{{scope}}, {{price_table}}, {{total}}, {{deposit}}, {{balance}}, {{start_date}}, {{company}}, {{date}}. " +
          "Do not include signature lines (they are added automatically). Do not give legal advice or claim the contract is legally reviewed. " +
          "Reply with only the contract text.",
        `Company: ${String(input.company || "")}\nService: ${String(input.service || "")}\nAnswers:\n${answers}`,
        3000,
      );
      return json({ text: out });
    }
    if (input.action === "receipt") {
      const image = String(input.image || "");
      const mediaType = ["image/jpeg", "image/png", "image/webp"].includes(String(input.media_type)) ? String(input.media_type) : "image/jpeg";
      if (!image || image.length > 7_000_000) return json({ error: "Photo missing or too large." }, 400);
      const out = await claude(
        "You read photos of receipts for a Canadian landscaping / home-services business. Reply with ONLY a JSON object, no other text: " +
          '{"vendor": string, "date": "YYYY-MM-DD" or null, "subtotal": number or null, "tax": number or null, "total": number or null, ' +
          '"category": one of "materials","labour","fuel","equipment","tools","subcontractors","vehicle","office","marketing","insurance","overhead","other"}. ' +
          "tax = total sales tax (HST/GST/PST added together). Use null for anything you can't read. Never guess numbers that aren't printed.",
        [
          { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
          { type: "text", text: "Read this receipt." },
        ],
        400,
      );
      const m = out.match(/\{[\s\S]*\}/);
      let r: Record<string, unknown> = {};
      try { r = m ? JSON.parse(m[0]) : {}; } catch { r = {}; }
      const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.round(v * 100) / 100 : null);
      return json({ receipt: {
        vendor: typeof r.vendor === "string" ? r.vendor.slice(0, 120) : "",
        date: typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null,
        subtotal: num(r.subtotal), tax: num(r.tax), total: num(r.total),
        category: typeof r.category === "string" ? r.category : null,
      } });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "AI request failed" }, 502);
  }
});
