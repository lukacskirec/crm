// Texting Inbox: every conversation in one list (database update 046, on top of 014 texting).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const MISSING = /sms_inbox|sms_thread|sms_link_number|log_phone_text|phone10|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") || ["42883", "42P01", "PGRST202"].includes(e.code) ? setupMsg("046") : e.message);
export const INBOX_READ = "inbox-read"; // window event: a conversation was just read

export async function loadInbox(q) {
  const { data, error } = await supabase.rpc("sms_inbox", { p_q: q && q.trim() ? q.trim() : null });
  if (error && /messages|014/.test(error.message || "") && !/sms_inbox/.test(error.message || "")) return { list: [], error: setupMsg("014") };
  return { list: data || [], error: friendly(error) };
}
export async function markThread(key, read = true) {
  const { error } = await supabase.rpc("sms_thread_mark", { p_key: key, p_read: read });
  if (!error && read && typeof window !== "undefined") window.dispatchEvent(new Event(INBOX_READ));
  return friendly(error);
}
export async function archiveThread(key, on = true) {
  const { error } = await supabase.rpc("sms_thread_archive", { p_key: key, p_on: on });
  return friendly(error);
}
export async function linkNumber(phone, customerId) {
  const { data, error } = await supabase.rpc("sms_link_number", { p_phone: phone, p_customer: customerId });
  return { moved: data || 0, error: friendly(error) };
}
export async function logPhoneText(customerId, body, to) {
  const { error } = await supabase.rpc("log_phone_text", { p_customer: customerId, p_body: body, p_to: to || null });
  return friendly(error);
}
// texts from one unknown number (no client yet)
export async function loadNumberThread(phone10) {
  const { data } = await supabase.from("messages").select("id, direction, body, status, created_at, from_phone, to_phone, sent_by_name")
    .is("customer_id", null).or(`from_phone.ilike.%${phone10},to_phone.ilike.%${phone10}`).order("created_at").limit(500);
  return data || [];
}
export async function searchClients(q) {
  const t = (q || "").trim();
  if (t.length < 2) return [];
  const digits = t.replace(/\D/g, "");
  let query = supabase.from("customers").select("id, name, phone, address").order("name").limit(8);
  query = digits.length >= 3 ? query.or(`name.ilike.%${t}%,phone.ilike.%${digits}%`) : query.ilike("name", `%${t}%`);
  const { data } = await query;
  return data || [];
}
export async function createClient(account, { name, phone }) {
  const { data, error } = await supabase.from("customers").insert({ company_id: account.company.id, created_by: account.user.id, name: name.trim(), phone }).select("id").single();
  return { id: data ? data.id : null, error: error ? error.message : null };
}
// the number Twilio texts from (owners link it so texts from unknown numbers find the company)
export async function loadSmsNumber() {
  const { data } = await supabase.from("sms_numbers").select("phone").limit(1);
  return (data && data[0] && data[0].phone) || "";
}
export async function saveSmsNumber(account, phone) {
  const { error } = await supabase.from("sms_numbers").upsert({ phone, company_id: account.company.id }, { onConflict: "phone" });
  return error ? error.message : null;
}
export const webhookUrl = () => `${(process.env.NEXT_PUBLIC_SUPABASE_URL || "https://<your-project>.supabase.co").replace(/\/$/, "")}/functions/v1/sms-webhook`;

// ---------- display helpers ----------
export const prettyPhone = (p) => {
  const d = String(p || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || "");
};
export const toE164 = (p) => {
  const d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
};
export function whenShort(iso, now = new Date()) {
  const d = new Date(iso);
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, now)) return d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }).replace(/\s?([ap])\.?m\.?/i, (m, x) => ` ${x.toUpperCase()}M`);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (same(d, y)) return "Yesterday";
  if (now - d < 6 * 86400000) return d.toLocaleDateString("en-CA", { weekday: "short" });
  return d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}
// filters on the list (archived ones only show under their own filter)
export function filterThreads(list, f) {
  if (f === "archived") return list.filter((t) => t.archived);
  const live = list.filter((t) => !t.archived);
  if (f === "unread") return live.filter((t) => t.unread > 0);
  if (f === "reply") return live.filter((t) => t.needs_reply && t.sms_consent !== "no");
  if (f === "optout") return live.filter((t) => t.sms_consent === "no");
  return live;
}
export const preview = (t) => `${t.last_direction === "out" ? "You: " : ""}${String(t.last_body || "").replace(/\s+/g, " ")}`;
