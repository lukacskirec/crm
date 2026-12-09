// voice-missed — missed-call text-back. Your carrier forwards unanswered calls to your Twilio number, and
// that number's "A call comes in" webhook points here. It plays a short greeting (and takes a voicemail if you
// want), logs the call, and texts the caller within seconds (or when your quiet hours end).
// Deploy with JWT verification OFF (Twilio can't sign in): supabase functions deploy voice-missed --no-verify-jwt
// Every Twilio request is checked against Twilio's signature. Other calls:
//   POST JSON { action: "status" }                               -> { twilio, ai }
//   POST JSON { action: "flush" }   header x-queue-secret        -> sends first texts waiting for quiet hours to end (run by cron)
//   POST JSON { action: "test", phone }   signed-in owner/manager -> runs the whole thing against that phone
import { createClient } from "npm:@supabase/supabase-js@2";
import { toE164, twilioSignature, safeEqual } from "../_shared/sms.js";
import { MISSED_DEFAULTS, fill } from "../_shared/missed.js";
import { handleMissedCall, flushDue, loadCompany, twilioReady, aiReady, findCustomer } from "../_shared/missedRun.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-queue-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json" } });
const xml = (body: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, { headers: { "Content-Type": "text/xml" } });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// let the reply go to Twilio straight away and keep working in the background
const later = (p: Promise<unknown>) => { const rt = (globalThis as any).EdgeRuntime; if (rt && rt.waitUntil) rt.waitUntil(p); else p.catch(() => {}); };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const type = req.headers.get("content-type") || "";

  // ---------- from the app or the cron ----------
  if (type.includes("application/json")) {
    let input: Record<string, unknown> = {};
    try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
    if (input.action === "status") return json({ twilio: twilioReady(), ai: aiReady() });
    if (input.action === "flush") {
      const secret = Deno.env.get("QUEUE_SECRET") || "";
      if (!secret || !safeEqual(secret, req.headers.get("x-queue-secret") || "")) return json({ error: "Not allowed" }, 403);
      return json({ sent: await flushDue(admin) });
    }
    if (input.action === "test") {
      const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
      const { data: u } = await asUser.auth.getUser();
      if (!u || !u.user) return json({ error: "Please sign in again." }, 401);
      const { data: prof } = await admin.from("profiles").select("company_id, role").eq("id", u.user.id).maybeSingle();
      if (!prof || !["owner", "manager"].includes(prof.role)) return json({ error: "Only owners and managers can run a test." }, 403);
      const phone = toE164(String(input.phone || ""));
      if (!phone) return json({ error: "Enter a 10-digit mobile number." }, 400);
      if (!twilioReady()) return json({ error: "Texting isn't connected yet (Twilio secrets)." }, 503);
      const { data: log } = await admin.from("call_logs").insert({ company_id: prof.company_id, call_sid: `test-${crypto.randomUUID()}`, from_phone: phone, to_phone: "", test: true,
        customer_id: await findCustomer(admin, prof.company_id, phone) }).select().single();
      const r = await handleMissedCall(admin, log, { test: true });
      return json({ ok: true, ...r, ai: aiReady() });
    }
    return json({ error: "Unknown action" }, 400);
  }

  // ---------- from Twilio ----------
  const TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  if (!TOKEN) return new Response("Texting isn't set up", { status: 503 });
  const raw = await req.text();
  const params: Record<string, string> = Object.fromEntries(new URLSearchParams(raw));
  const base = Deno.env.get("VOICE_WEBHOOK_URL") || `${url}/functions/v1/voice-missed`;
  const step = new URL(req.url).searchParams.get("step") || "";
  const signedUrl = step ? `${base}?step=${step}` : base;
  if (!safeEqual(await twilioSignature(TOKEN, signedUrl, params), req.headers.get("X-Twilio-Signature") || "")) return new Response("Bad signature", { status: 403 });

  // the voicemail finished recording
  if (step === "recorded") {
    if (params.CallSid && params.RecordingUrl) {
      await admin.from("call_logs").update({ voicemail_url: `${params.RecordingUrl}.mp3`, voicemail_secs: Number(params.RecordingDuration || 0) || null }).eq("call_sid", params.CallSid);
    }
    return xml("<Say>Thanks. Bye for now.</Say><Hangup/>");
  }

  // a forwarded call: which company is this Twilio number?
  const to = toE164(params.To) || params.To || "";
  const from = toE164(params.From) || params.From || "";
  const { data: num } = await admin.from("sms_numbers").select("company_id").eq("phone", to).maybeSingle();
  if (!num) { console.log("voice-missed: call to a number that isn't linked to a company", to); return xml("<Hangup/>"); }
  const { company, missed } = await loadCompany(admin, num.company_id);
  const m = { ...MISSED_DEFAULTS, ...missed };

  const { data: log } = await admin.from("call_logs").upsert({ company_id: num.company_id, call_sid: params.CallSid || null, from_phone: from, to_phone: to },
    { onConflict: "call_sid" }).select().single();
  if (log && !log.texted_at && !log.skipped) later(handleMissedCall(admin, log).catch((e) => console.log("voice-missed:", String(e))));

  const greet = `<Say voice="Polly.Joanna">${esc(fill(m.greeting, { company: company.name, owner: m.owner }))}</Say>`;
  if (m.voicemail === false) return xml(`${greet}<Hangup/>`);
  return xml(`${greet}<Say voice="Polly.Joanna">If you'd like, leave a short message after the beep.</Say>`
    + `<Record maxLength="120" playBeep="true" timeout="5" action="${esc(`${base}?step=recorded`)}" method="POST"/>`);
});
