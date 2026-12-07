// Quote follow-ups and Google review requests, sent from your own phone (Messages / Mail open with the
// text ready). The app records that you did, so the reminder clears.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const needs027 = (e) => (e && /followed_up_at|follow_ups|review_requested_at|sales|mark_review_asked|schema cache|does not exist/.test(e.message || "") ? setupMsg("027") : e ? e.message : null);
export const SALES_DEFAULTS = {
  followAfterDays: 2, followViewedDays: 4, reviewLink: "",
  followText: "Hi {first}, it's {me} from {company}. Just checking you got the quote for {title}. Here it is again: {link} Happy to answer any questions!",
  reviewText: "Hi {first}, thanks for choosing {company}! If you're happy with the work, a quick Google review would mean a lot to us: {review}",
};
export async function loadSales(account) {
  const { data } = await supabase.from("company_settings").select("sales").eq("company_id", account.company.id).maybeSingle();
  return { ...SALES_DEFAULTS, ...((data && data.sales) || {}) };
}
export async function saveSales(account, patch) {
  const cur = await loadSales(account);
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, sales: { ...cur, ...patch }, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return needs027(error);
}
export const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)).replace(/\s+/g, " ").trim();
export const smsHref = (phone, body) => `sms:${String(phone || "").replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
export const mailHref = (email, subject, body) => `mailto:${email || ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
const days = (iso) => (iso ? Math.floor((Date.now() - new Date(iso)) / 86400000) : null);

// quotes worth a nudge: sent but not opened, opened but no answer, or about to expire
export async function loadFollowUps(s) {
  let { data, error } = await supabase.from("quotes").select("id, token, client_name, phone, email, title, total, currency, sent_at, viewed_at, valid_until, followed_up_at, follow_ups, status")
    .eq("status", "sent").order("total", { ascending: false }).limit(200);
  if (error) return { list: [], error: needs027(error) };
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const list = [];
  for (const q of data || []) {
    if (q.followed_up_at && days(q.followed_up_at) < 3) continue; // nudged recently
    let why = "";
    if (q.valid_until && q.valid_until >= today && q.valid_until <= soon) why = `Expires ${new Date(`${q.valid_until}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long" })}`;
    else if (!q.viewed_at && days(q.sent_at) >= s.followAfterDays) why = `Not opened yet · sent ${days(q.sent_at)} days ago`;
    else if (q.viewed_at && days(q.viewed_at) >= s.followViewedDays) why = `Opened ${days(q.viewed_at)} days ago, no answer`;
    if (why) list.push({ ...q, why });
  }
  return { list, error: null };
}
export async function markFollowedUp(q) {
  const { error } = await supabase.from("quotes").update({ followed_up_at: new Date().toISOString(), follow_ups: (q.follow_ups || 0) + 1 }).eq("id", q.id);
  return needs027(error);
}

// completed jobs (last 3 weeks) where nobody has asked for a review yet
export async function loadReviewAsks() {
  const since = new Date(Date.now() - 21 * 86400000).toISOString();
  const { data, error } = await supabase.from("jobs").select("id, customer_id, customer_name, service, completed_at, review_requested_at, crew_ids")
    .eq("status", "done").gte("completed_at", since).is("review_requested_at", null).not("customer_id", "is", null).order("completed_at", { ascending: false }).limit(50);
  if (error) return { list: [], error: needs027(error) };
  const ids = [...new Set((data || []).map((j) => j.customer_id))];
  const { data: cs } = ids.length ? await supabase.from("customers").select("id, name, phone, email, sms_consent").in("id", ids) : { data: [] };
  const by = Object.fromEntries((cs || []).map((c) => [c.id, c]));
  return { list: (data || []).map((j) => ({ ...j, client: by[j.customer_id] || null })).filter((j) => j.client), error: null };
}
export async function markReviewAsked(jobId) {
  const { error } = await supabase.rpc("mark_review_asked", { p_job: jobId });
  return needs027(error);
}
