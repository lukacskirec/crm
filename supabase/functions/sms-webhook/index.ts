// sms-webhook — Twilio calls this for (1) every text a client sends you and (2) delivery updates
// on texts you sent. Paste its URL into your Twilio number's "A message comes in" setting.
// Deploy with JWT verification OFF (Twilio can't sign in): supabase functions deploy sms-webhook --no-verify-jwt
// Every request is checked against Twilio's signature, so nobody else can post fake texts.
import { createClient } from "npm:@supabase/supabase-js@2";
import { toE164, digitsOnly, isStop, isStart, twilioSignature, safeEqual } from "../_shared/sms.js";
import { aiReply, sendSms } from "../_shared/missedRun.ts";

// let the reply go to Twilio straight away and keep working in the background
const later = (p: Promise<unknown>) => { const rt = (globalThis as any).EdgeRuntime; if (rt && rt.waitUntil) rt.waitUntil(p); else p.catch(() => {}); };

const twiml = (status = 200) => new Response("<Response/>", { status, headers: { "Content-Type": "text/xml" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  if (!TOKEN) return new Response("Texting isn't set up", { status: 503 });

  const raw = await req.text();
  const params: Record<string, string> = Object.fromEntries(new URLSearchParams(raw));

  // Twilio signs the exact public URL it called
  const publicUrl = Deno.env.get("SMS_WEBHOOK_URL") || `${Deno.env.get("SUPABASE_URL")}/functions/v1/sms-webhook`;
  const expected = await twilioSignature(TOKEN, publicUrl, params);
  if (!safeEqual(expected, req.headers.get("X-Twilio-Signature") || "")) return new Response("Bad signature", { status: 403 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // (2) delivery update for a text we sent
  if (params.MessageStatus && !("Body" in params)) {
    await admin.from("messages")
      .update({ status: params.MessageStatus, error: params.ErrorCode ? `Error ${params.ErrorCode}` : "" })
      .eq("twilio_sid", params.MessageSid);
    return twiml();
  }

  // (1) a client texted us
  const from = toE164(params.From) || params.From || "";
  const to = toE164(params.To) || params.To || "";
  const { data: num } = await admin.from("sms_numbers").select("company_id").eq("phone", to).maybeSingle();
  const companyFilter = num ? num.company_id : null;
  const { data: customerId } = await admin.rpc("find_customer_by_phone", { p_company: companyFilter, p_digits: digitsOnly(from) });

  let companyId = companyFilter;
  if (customerId && !companyId) {
    const { data: c } = await admin.from("customers").select("company_id").eq("id", customerId).single();
    companyId = c ? c.company_id : null;
  }
  if (!companyId) {
    // nobody we know, and the number isn't linked to a company yet: keep nothing
    console.log("sms-webhook: text from unknown number to", to);
    return twiml();
  }

  const body = params.Body || "";
  await admin.from("messages").insert({
    company_id: companyId, customer_id: customerId || null, direction: "in", body,
    to_phone: to, from_phone: from, status: "received", twilio_sid: params.MessageSid || null,
  });

  // automatic follow-ups: C confirms an appointment, R asks to reschedule, YES wants to rebook
  if (customerId && !isStop(body)) { // (YES is also a START word; it still counts as a yes to rebooking)
    const { data: reply } = await admin.rpc("followup_reply", { p_company: companyId, p_customer: customerId, p_body: body });
    if (reply) { later(sendSms(admin, { companyId, customerId, to: from, body: String(reply) }).catch(() => {})); return twiml(); }
  }

  // the missed-call AI texter: STOP turns it off, anything else gets its next reply
  if (isStop(body)) {
    await admin.from("sms_ai").update({ ai_on: false, updated_at: new Date().toISOString() }).eq("company_id", companyId).eq("phone10", digitsOnly(from).slice(-10));
  } else if (!isStart(body)) {
    later(aiReply(admin, companyId, from).catch((e) => console.log("sms-webhook: AI reply failed", String(e))));
  }

  // STOP / START keep their consent in step (Twilio also sends its own opt-out confirmation)
  if (customerId && (isStop(body) || isStart(body))) {
    const yes = isStart(body);
    await admin.from("customers").update({
      sms_consent: yes ? "yes" : "no", sms_consent_how: yes ? "start" : "stop", sms_consent_at: new Date().toISOString(),
    }).eq("id", customerId);
  }
  return twiml();
});
