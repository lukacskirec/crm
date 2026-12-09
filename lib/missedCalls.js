// Missed-call text-back and the AI texter (database update 048). The booking link it sends is the
// Pricing & booking page (/book/<slug>); a private ?t= code fills in what the caller already said.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const MISSING = /missed|call_logs|sms_ai|sms_blocklist|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") && /column|function|relation|schema/.test(e.message || "") ? setupMsg("048") : e.message);

// ---------- settings ----------
export async function loadMissedSettings(account) {
  const [{ data, error }, { data: co }] = await Promise.all([
    supabase.from("company_settings").select("missed, pricing").eq("company_id", account.company.id).maybeSingle(),
    supabase.from("companies").select("booking_slug").eq("id", account.company.id).maybeSingle(),
  ]);
  if (error) return { error: friendly(error) };
  const pricing = (data && data.pricing) || {};
  const bookingOn = !!(pricing.booking && pricing.booking.on && co && co.booking_slug);
  return { missed: (data && data.missed) || {}, bookingOn, slug: (co && co.booking_slug) || "", error: null };
}
export async function saveMissedSettings(account, missed) {
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, missed, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return friendly(error);
}
export async function loadBlocklist() {
  const { data } = await supabase.from("sms_blocklist").select("phone10, label").order("created_at");
  return data || [];
}
export async function addBlocked(account, phone, label) {
  const p = String(phone || "").replace(/\D/g, "").slice(-10);
  if (p.length < 10) return "Enter a 10-digit number.";
  const { error } = await supabase.from("sms_blocklist").upsert({ company_id: account.company.id, phone10: p, label: (label || "").trim() }, { onConflict: "company_id,phone10" });
  return friendly(error);
}
export async function removeBlocked(phone10) {
  const { error } = await supabase.from("sms_blocklist").delete().eq("phone10", phone10);
  return friendly(error);
}
export async function missedStatus() {
  try {
    const { data, error } = await supabase.functions.invoke("voice-missed", { body: { action: "status" } });
    if (error) return { deployed: false, twilio: false, ai: false };
    return { deployed: true, twilio: !!(data && data.twilio), ai: !!(data && data.ai) };
  } catch { return { deployed: false, twilio: false, ai: false }; }
}
export async function runMissedTest(phone) {
  const { data, error } = await supabase.functions.invoke("voice-missed", { body: { action: "test", phone } });
  if (error) {
    let m = error.message || "Couldn't run the test.";
    try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch { /* not json */ }
    return { error: /Failed to send|fetch|non-2xx/i.test(m) ? "The voice-missed function isn't deployed yet." : m };
  }
  if (data && data.error) return { error: data.error };
  return { result: data };
}
export const voiceUrl = () => `${(process.env.NEXT_PUBLIC_SUPABASE_URL || "https://<your-project>.supabase.co").replace(/\/$/, "")}/functions/v1/voice-missed`;

// ---------- in the Inbox ----------
export async function setAi(phone, on) {
  const { error } = await supabase.rpc("sms_ai_set", { p_phone: phone, p_on: on });
  return friendly(error);
}
export async function clearFlags(phone) {
  const { error } = await supabase.rpc("sms_ai_clear", { p_phone: phone });
  return friendly(error);
}
export async function loadCalls(phone10) {
  const { data } = await supabase.from("call_logs").select("id, created_at, voicemail_url, voicemail_secs, texted_at, text_due_at, skipped, test")
    .ilike("from_phone", `%${phone10}`).order("created_at", { ascending: false }).limit(5);
  return data || [];
}
export async function loadAiState(phone10) {
  const { data } = await supabase.from("sms_ai").select("*").eq("phone10", phone10).maybeSingle();
  return data || null;
}
// the booking page: what the caller already told the AI texter (by the private code in the link)
export async function loadPrefill(slug, token) {
  if (!token) return null;
  const { data, error } = await supabase.rpc("booking_prefill", { p_slug: slug, p_token: token });
  return error ? null : data || null;
}
export const STAGES = { new: "New", asked_service: "Asked service", asked_timing: "Asked timing", sent_link: "Sent booking link", booked: "Booked ✓", needs_call: "Needs a call", declined: "Declined", handoff: "Team took over" };
