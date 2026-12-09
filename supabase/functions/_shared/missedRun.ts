// Missed-call text-back: the parts that touch the database, Twilio and Claude. Used by voice-missed and sms-webhook.
// Secrets: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID), ANTHROPIC_API_KEY,
// optional ANTHROPIC_MODEL, SITE_URL (for the booking link, e.g. https://crm-lb-b1fc.vercel.app).
// The booking link is the Pricing & booking page (/book/<companies.booking_slug>); ?t= fills in what the caller said.
// deno-lint-ignore-file no-explicit-any
import { toE164, isStop, isStart, withOptOut } from "./sms.js";
import { MISSED_DEFAULTS, phone10, textWindow, fill, systemPrompt, parseAi, decide } from "./missed.js";

type Admin = any;
const env = (k: string) => Deno.env.get(k) || "";
export const twilioReady = () => !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && (env("TWILIO_FROM") || env("TWILIO_MESSAGING_SERVICE_SID")));
export const aiReady = () => !!env("ANTHROPIC_API_KEY");

export async function loadCompany(admin: Admin, companyId: string) {
  const [{ data: st }, { data: co }] = await Promise.all([
    admin.from("company_settings").select("pricing, missed").eq("company_id", companyId).maybeSingle(),
    admin.from("companies").select("id, name, services, booking_slug").eq("id", companyId).maybeSingle(),
  ]);
  // the booking link is the Pricing & booking page: /book/<booking_slug>
  const pricing = (st && st.pricing) || {};
  const bookingOn = !!(pricing.booking && pricing.booking.on && co && co.booking_slug);
  const booking = { slug: (co && co.booking_slug) || "" };
  const missed = { ...MISSED_DEFAULTS, ...((st && st.missed) || {}) };
  let services = Object.entries(pricing.services || {}).map(([key, v]: [string, any]) => ({ key, label: (v && v.label) || key.replace(/_/g, " "), bookable: !!(v && v.on) }));
  if (!services.length) services = ((co && co.services) || []).map((k: string) => ({ key: k, label: k.replace(/_/g, " "), bookable: false }));
  return { company: co || { name: "us" }, booking, missed, services, bookingOn };
}

// send one text and keep it in the Inbox
export async function sendSms(admin: Admin, { companyId, customerId, to, body, ai, log = true }: { companyId: string; customerId?: string | null; to: string; body: string; ai?: boolean; log?: boolean }) {
  const SID = env("TWILIO_ACCOUNT_SID"); const TOKEN = env("TWILIO_AUTH_TOKEN"); const FROM = env("TWILIO_FROM"); const MSID = env("TWILIO_MESSAGING_SERVICE_SID");
  const url = env("SUPABASE_URL");
  const form = new URLSearchParams({ To: to, Body: body });
  if (MSID) form.set("MessagingServiceSid", MSID); else form.set("From", FROM);
  form.set("StatusCallback", `${url}/functions/v1/sms-webhook`);
  const tw = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
    method: "POST", headers: { Authorization: "Basic " + btoa(`${SID}:${TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" }, body: form,
  });
  const res = await tw.json().catch(() => ({}));
  if (!log) return tw.ok; // e.g. a heads-up to the owner's own phone: not a client conversation
  await admin.from("messages").insert({
    company_id: companyId, customer_id: customerId || null, direction: "out", body, to_phone: to, from_phone: FROM || "",
    status: tw.ok ? (res.status || "queued") : "failed", error: tw.ok ? "" : String(res.message || `Twilio error ${tw.status}`),
    twilio_sid: tw.ok ? res.sid : null, sent_by: null, sent_by_name: ai ? "Crewly assistant" : "Crewly (automatic)", ai: !!ai,
  });
  return tw.ok;
}

// has this number told us STOP (as a client, or from an unknown number)?
async function optedOut(admin: Admin, companyId: string, phone: string, customerId: string | null) {
  if (customerId) {
    const { data: c } = await admin.from("customers").select("sms_consent").eq("id", customerId).maybeSingle();
    if (c && c.sms_consent === "no") return true;
  }
  const p = phone10(phone);
  const { data } = await admin.from("messages").select("body, from_phone").eq("company_id", companyId).eq("direction", "in")
    .ilike("from_phone", `%${p}`).order("created_at", { ascending: false }).limit(30);
  const last = (data || []).find((m: any) => isStop(m.body) || isStart(m.body));
  return !!(last && isStop(last.body));
}

export async function findCustomer(admin: Admin, companyId: string, phone: string) {
  const { data } = await admin.rpc("find_customer_by_phone", { p_company: companyId, p_digits: phone10(phone) });
  return (data as string) || null;
}

// a missed call came in (or a test): decide whether to text, and send the first text now or when quiet hours end
export async function handleMissedCall(admin: Admin, log: any, { test = false } = {}) {
  const { company, missed } = await loadCompany(admin, log.company_id);
  const to = toE164(log.from_phone);
  const skip = async (why: string) => { await admin.from("call_logs").update({ skipped: why }).eq("id", log.id); return { skipped: why }; };
  if (!test && !missed.on) return skip("Missed-call text-back is off");
  if (!to) return skip("No mobile number to text (blocked or private caller)");
  if (!twilioReady()) return skip("Texting isn't connected");
  const p = phone10(to);
  const { data: blocked } = await admin.from("sms_blocklist").select("phone10").eq("company_id", log.company_id).eq("phone10", p).maybeSingle();
  if (blocked && !test) return skip("On the don't-auto-text list");
  const customerId = log.customer_id || (await findCustomer(admin, log.company_id, to));
  if (await optedOut(admin, log.company_id, to, customerId)) return skip("They texted STOP");
  if (!test) {
    const { data: recent } = await admin.from("call_logs").select("id").eq("company_id", log.company_id).neq("id", log.id)
      .ilike("from_phone", `%${p}`).not("texted_at", "is", null).gt("texted_at", new Date(Date.now() - 86400000).toISOString()).limit(1);
    if (recent && recent.length) return skip("Texted this number in the last 24 hours");
    const w = textWindow(new Date(), missed.quiet_start, missed.quiet_end);
    if (!w.ok) { await admin.from("call_logs").update({ text_due_at: w.at.toISOString(), customer_id: customerId }).eq("id", log.id); return { waiting: w.at.toISOString() }; }
  }
  return sendFirst(admin, { ...log, customer_id: customerId }, { company, missed, test });
}

async function sendFirst(admin: Admin, log: any, { company, missed }: any) {
  const to = toE164(log.from_phone)!;
  const p = phone10(to);
  let intro = false;
  if (log.customer_id) {
    const { data: c } = await admin.from("customers").select("sms_intro_sent").eq("id", log.customer_id).maybeSingle();
    intro = !!(c && c.sms_intro_sent);
  }
  const body = withOptOut(fill(missed.first, { owner: missed.owner, company: company.name }), intro);
  const ok = await sendSms(admin, { companyId: log.company_id, customerId: log.customer_id, to, body, ai: true });
  if (log.customer_id && ok && !intro) await admin.from("customers").update({ sms_intro_sent: true }).eq("id", log.customer_id);
  await admin.from("call_logs").update({ texted_at: new Date().toISOString(), customer_id: log.customer_id || null }).eq("id", log.id);
  await admin.from("sms_ai").upsert({
    company_id: log.company_id, phone10: p, phone: to, customer_id: log.customer_id || null, stage: "asked_service", answers: {},
    ai_on: aiReady(), turns: 1, urgent: false, needs_call: !aiReady(), link_token: null, started_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }, { onConflict: "company_id,phone10" });
  return { texted: ok };
}

// quiet hours are over: send the first texts that were waiting
export async function flushDue(admin: Admin) {
  const { data } = await admin.from("call_logs").select("*").is("texted_at", null).is("skipped", null).not("text_due_at", "is", null)
    .lte("text_due_at", new Date().toISOString()).order("text_due_at").limit(25);
  let sent = 0;
  for (const log of data || []) {
    const { company, missed } = await loadCompany(admin, log.company_id);
    if (!missed.on) { await admin.from("call_logs").update({ skipped: "Missed-call text-back is off" }).eq("id", log.id); continue; }
    const r = await sendFirst(admin, log, { company, missed });
    if (r.texted) sent += 1;
  }
  return sent;
}

async function claude(system: string, messages: { role: string; content: string }[]) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env("ANTHROPIC_MODEL") || "claude-haiku-5-5", max_tokens: 400, system, messages }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data && data.error && data.error.message) || `AI error ${r.status}`);
  return ((data.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("") || "").trim();
}

const token = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

// a caller texted back: if the AI is still on for this number, write and send the next text
export async function aiReply(admin: Admin, companyId: string, fromPhone: string) {
  const to = toE164(fromPhone);
  if (!to || !aiReady() || !twilioReady()) return { skipped: "not ready" };
  const p = phone10(to);
  const { data: state } = await admin.from("sms_ai").select("*").eq("company_id", companyId).eq("phone10", p).maybeSingle();
  if (!state || !state.ai_on) return { skipped: "AI not on for this number" };
  const ctx = await loadCompany(admin, companyId);
  const customerId = state.customer_id || (await findCustomer(admin, companyId, to));
  if (await optedOut(admin, companyId, to, customerId)) {
    await admin.from("sms_ai").update({ ai_on: false, updated_at: new Date().toISOString() }).eq("company_id", companyId).eq("phone10", p);
    return { skipped: "opted out" };
  }

  // the conversation so far (since the AI started), oldest first
  const { data: hist } = await admin.from("messages").select("direction, body, created_at, ai").eq("company_id", companyId)
    .or(`from_phone.ilike.%${p},to_phone.ilike.%${p}`).gte("created_at", state.started_at).order("created_at").limit(30);
  const turns: { role: string; content: string }[] = [];
  for (const m of hist || []) {
    const role = m.direction === "in" ? "user" : "assistant";
    const content = String(m.body || "").replace(/\n*Reply STOP to opt out\s*$/i, "").trim() || "(empty)";
    if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].content += `\n${content}`;
    else turns.push({ role, content });
  }
  while (turns.length && turns[0].role !== "user") turns.shift(); // Claude's history starts with the customer
  if (!turns.length || turns[turns.length - 1].role !== "user") return { skipped: "nothing new to answer" };

  let ai;
  try {
    ai = parseAi(await claude(systemPrompt({
      company: ctx.company.name, owner: ctx.missed.owner, services: ctx.services, area: ctx.missed.area,
      askService: ctx.missed.ask_service !== false, askTiming: ctx.missed.ask_timing !== false, state,
    }), turns));
  } catch (e) {
    console.log("ai-texter: Claude failed", String(e));
    ai = { action: "handoff", reply: "", service: null, timing: null, name: null };
  }
  const d = decide(ai, state, { services: ctx.services, bookingOn: ctx.bookingOn, owner: ctx.missed.owner });
  let text = d.text;
  let link_token = state.link_token;
  if (d.link) {
    link_token = token();
    await admin.from("booking_links").insert({ token: link_token, company_id: companyId, phone: to, name: d.answers.name || "", customer_id: customerId, answers: d.answers });
    const site = (env("SITE_URL") || "").replace(/\/$/, "");
    text = `${text} ${site}/book/${encodeURIComponent(ctx.booking.slug)}?t=${link_token}`.trim();
  }
  const ok = await sendSms(admin, { companyId, customerId, to, body: text, ai: true });
  await admin.from("sms_ai").update({
    stage: d.stage, ai_on: d.ai_on, answers: d.answers, turns: (state.turns || 0) + 1, customer_id: customerId,
    urgent: state.urgent || d.urgent, needs_call: state.needs_call || d.needs_call, link_token, updated_at: new Date().toISOString(),
  }).eq("company_id", companyId).eq("phone10", p);
  // an emergency: give the owner a heads-up on their own phone
  if (d.urgent && ctx.missed.alert_phone && toE164(ctx.missed.alert_phone)) {
    const last = turns[turns.length - 1].content.slice(0, 120);
    await sendSms(admin, { companyId, to: toE164(ctx.missed.alert_phone)!, body: `URGENT from ${to}: "${last}". Open Crewly → Inbox.`, log: false });
  }
  return { sent: ok, action: ai.action, stage: d.stage };
}
