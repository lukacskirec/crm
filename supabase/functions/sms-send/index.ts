// sms-send — sends a text to a client through Twilio, after checking who's asking and CASL consent.
// Called from the app with the signed-in person's token:
//   POST { action: "status" }                                  -> { configured: boolean }
//   POST { customer_id, body, to?, service? }                  -> { ok: true, message } | { error }
// Secrets (Supabase → Edge Functions → Secrets): TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and
// TWILIO_FROM (your Twilio number, +1...) or TWILIO_MESSAGING_SERVICE_SID.
import { createClient } from "npm:@supabase/supabase-js@2";
import { toE164, withOptOut, consentAllows } from "../_shared/sms.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ACTIVE_JOB = ["approved", "unscheduled", "scheduled", "in_progress", "on_hold"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const SID = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
  const TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  const FROM = Deno.env.get("TWILIO_FROM") || "";
  const MSID = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || "";
  const configured = !!(SID && TOKEN && (FROM || MSID));

  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (input.action === "status") return json({ configured });
  if (!configured) return json({ error: "Texting isn't set up yet. See docs/TEXTING_SETUP.md." }, 503);

  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") || "";
  // as the signed-in person (so row level security and my_role() apply) …
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  // … and as the server, for writing the message
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: userData } = await asUser.auth.getUser();
  const user = userData && userData.user;
  if (!user) return json({ error: "Please sign in again." }, 401);

  const customerId = String(input.customer_id || "");
  const text = String(input.body || "").trim();
  if (!customerId || !text) return json({ error: "Missing client or message." }, 400);
  if (text.length > 1200) return json({ error: "That message is too long (1200 characters max)." }, 400);

  const { data: allowed, error: permErr } = await asUser.rpc("can_text_customer", { p_customer: customerId });
  if (permErr) return json({ error: permErr.message }, 400);
  if (!allowed) return json({ error: "You can only text clients on your jobs today." }, 403);

  const { data: c } = await admin.from("customers")
    .select("id, company_id, name, phone, extra_phones, sms_consent, sms_intro_sent").eq("id", customerId).single();
  if (!c) return json({ error: "Client not found." }, 404);

  // which number: the one asked for (must belong to this client) or their main phone
  const theirs = [c.phone, ...((c.extra_phones || []) as { value?: string }[]).map((p) => p.value)].map(toE164).filter(Boolean);
  const to = input.to ? toE164(String(input.to)) : theirs[0];
  if (!to || !theirs.includes(to)) return json({ error: "This client has no valid mobile number." }, 400);

  const [{ data: lastIn }, { data: booked }] = await Promise.all([
    admin.from("messages").select("created_at").eq("customer_id", c.id).eq("direction", "in")
      .order("created_at", { ascending: false }).limit(1),
    admin.from("jobs").select("id").eq("customer_id", c.id).in("status", ACTIVE_JOB).limit(1),
  ]);
  const check = consentAllows({
    consent: c.sms_consent,
    lastInboundAt: lastIn && lastIn[0] ? lastIn[0].created_at : null,
    hasBookedJob: !!(booked && booked.length),
    service: !!input.service,
  });
  if (!check.ok) return json({ error: check.why }, 403);

  const body = withOptOut(text, c.sms_intro_sent);
  const { data: prof } = await admin.from("profiles").select("full_name").eq("id", user.id).maybeSingle();

  const form = new URLSearchParams({ To: to, Body: body });
  if (MSID) form.set("MessagingServiceSid", MSID); else form.set("From", FROM);
  form.set("StatusCallback", `${url}/functions/v1/sms-webhook`);
  const tw = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${SID}:${TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const res = await tw.json().catch(() => ({}));

  const row = {
    company_id: c.company_id, customer_id: c.id, direction: "out", body,
    to_phone: to, from_phone: FROM || "",
    status: tw.ok ? (res.status || "queued") : "failed",
    error: tw.ok ? "" : String(res.message || `Twilio error ${tw.status}`),
    twilio_sid: tw.ok ? res.sid : null,
    sent_by: user.id, sent_by_name: (prof && prof.full_name) || "",
  };
  const { data: saved, error: saveErr } = await admin.from("messages").insert(row).select().single();
  if (saveErr) return json({ error: saveErr.message }, 500);
  if (!tw.ok) return json({ error: row.error, message: saved }, 502);
  if (!c.sms_intro_sent) await admin.from("customers").update({ sms_intro_sent: true }).eq("id", c.id);
  return json({ ok: true, message: saved });
});
