// Online booking page (public) and its settings, plus the missed-call text-back settings (database update 047).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { shrink } from "@/lib/photos";
import { loadServices } from "@/lib/quoteBuilder";

const MISSING = /booking|missed|call_logs|sms_ai|sms_blocklist|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") && /column|function|relation|schema/.test(e.message || "") ? setupMsg("047") : e.message);

// ---------- the public page (no sign-in) ----------
export async function loadBookingPage(slug, token) {
  const { data, error } = await supabase.rpc("booking_page", { p_slug: slug, p_token: token || null });
  if (error) return { page: null, error: /booking_page|schema cache|function/.test(error.message || "") ? "Online booking isn't set up yet." : error.message };
  return { page: data, error: null };
}
export async function loadBusy(slug, from, to) {
  const { data } = await supabase.rpc("booking_busy", { p_slug: slug, p_from: from, p_to: to });
  return data || [];
}
export async function uploadBookingPhoto(companyFolder, file) {
  const blob = await shrink(file);
  const path = `${companyFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from("booking-uploads").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  return error ? { error: error.message } : { path };
}
export async function bookNow(slug, token, data) {
  const { data: r, error } = await supabase.rpc("book_public", { p_slug: slug, p_token: token || null, p_data: data });
  if (error) return { error: (error.message || "Couldn't book that. Try again.").replace(/^.*?ERROR:\s*/, "") };
  return { result: r };
}

// ---------- settings ----------
export const BOOKING_DEFAULTS = { on: false, slug: "", mode: "request", intro: "", services: [], days: [1, 2, 3, 4, 5, 6], start: "08:00", end: "17:00", notice_h: 24, ahead_d: 30, buffer_m: 30, per_day: 6 };
export async function loadBookingSettings(account) {
  const [{ data, error }, svcs] = await Promise.all([
    supabase.from("company_settings").select("booking, missed").eq("company_id", account.company.id).maybeSingle(),
    loadServices(account),
  ]);
  if (error) return { error: friendly(error) };
  const b = { ...BOOKING_DEFAULTS, ...((data && data.booking) || {}) };
  // every service the company offers, with what's been set for online booking
  const saved = Object.fromEntries((b.services || []).map((s) => [s.key, s]));
  b.services = svcs.filter((s) => s.key !== "other").map((s) => ({ on: false, minutes: 60, price: "", show_price: false, ...(saved[s.key] || {}), key: s.key, label: s.label }));
  return { booking: b, missed: (data && data.missed) || {}, error: null };
}
export async function saveSettingsKey(account, key, value) {
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, [key]: value, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  if (error && /duplicate|unique/.test(error.message || "")) return "That link name is taken. Try another.";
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

// ---------- in the app: AI state, calls and booking requests ----------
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
export async function loadBookingRequests() {
  const { data, error } = await supabase.from("jobs").select("id, customer_id, customer_name, service, booking, created_at").is("scheduled_on", null)
    .not("booking", "is", null).not("status", "in", "(done,cancelled)").order("created_at", { ascending: false }).limit(50);
  if (error) return [];
  return (data || []).filter((j) => j.booking && j.booking.status === "requested");
}
export async function loadBookingInfo(ids) {
  if (!ids.length) return {};
  const { data, error } = await supabase.from("jobs").select("id, booking").in("id", ids.slice(0, 500));
  if (error) return {};
  return Object.fromEntries((data || []).filter((r) => r.booking).map((r) => [r.id, r.booking]));
}
export const STAGES = { new: "New", asked_service: "Asked service", asked_timing: "Asked timing", sent_link: "Sent booking link", booked: "Booked ✓", needs_call: "Needs a call", declined: "Declined", handoff: "Team took over" };
