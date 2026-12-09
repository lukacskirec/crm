// Review requests with a private feedback option (database update 052). Google-policy safe: everyone who opens
// their review page can reach the Google button, whatever they rate.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { textingReady } from "@/lib/sms";
import { emailStatus } from "@/lib/email";

const MISSING = /review_requests|review_page|review_submit|review_stats|review_handle|reviews|schema cache|does not exist|Could not find the function/;
export const friendly = (e) => (!e ? null : MISSING.test(e.message || "") ? setupMsg("050", "052") : e.message);

export const REVIEW_DEFAULTS = {
  on: false, google: "", others: [], delay_hours: 2, off_services: ["snow_removal"], gap_months: 6,
  text: "Hi {first}, thanks for choosing {company}! How did we do? {link}",
  remind: true, remind_text: "Hi {first}, a quick follow-up from {company}: we'd love to hear how your {service} went. {link}",
  alert_text: false, alert_phone: "",
};
export const DELAYS = [[1, "1 hour"], [2, "2 hours"], [4, "4 hours"], [24, "Next day"], [48, "2 days"], [72, "3 days"]];
export const OTHER_SITES = ["Facebook", "HomeStars", "Yelp", "Houzz", "Nextdoor"];

// a Google review link: g.page/r/…/review, search.google.com/local/writereview?placeid=…, or a maps share link
export function googleLinkOk(url) {
  const u = String(url || "").trim();
  if (!/^https:\/\//i.test(u)) return false;
  return /^https:\/\/(g\.page\/r\/|search\.google\.com\/local\/writereview|www\.google\.[a-z.]+\/(maps|search)|maps\.app\.goo\.gl\/|goo\.gl\/maps\/|g\.co\/kgs\/|maps\.google\.)/i.test(u);
}
export const linkOk = (url) => /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(String(url || "").trim());

export async function loadReviewSettings(account) {
  const { data, error } = await supabase.from("company_settings").select("reviews, sales, followups, calendar").eq("company_id", account.company.id).maybeSingle();
  if (error) return { error: friendly(error) };
  const r = (data && data.reviews) || {};
  const salesLink = (data && data.sales && data.sales.reviewLink) || "";
  const f = (data && data.followups) || {};
  const [sms, mail] = await Promise.all([textingReady(account), emailStatus(account)]);
  return { s: { ...REVIEW_DEFAULTS, google: salesLink, ...r }, ready: { sms: !!sms, email: !!(mail && mail.ok) }, site: f.site || "", error: null };
}

// also keeps the follow-ups site address and "texting / email connected" flags up to date, since the
// review texts go out on the follow-ups run
export async function saveReviewSettings(account, s, wasOn, ready) {
  const company_id = account.company.id;
  const { data } = await supabase.from("company_settings").select("followups, calendar, sales").eq("company_id", company_id).maybeSingle();
  const cur = (data && data.followups) || {};
  const cal = (data && data.calendar) || {};
  const site = typeof window !== "undefined" ? window.location.origin : "";
  const followups = { ...cur, site, ...(ready ? { ready } : {}) };
  // a company that never opened Automatic follow-ups keeps its old appointment-reminder choice
  if (!cur.appts && Object.keys(cur).length === 0) followups.appts = { on: !(cal.messages && cal.messages.reminder && cal.messages.reminder.on === false) };
  const reviews = { ...s, google: String(s.google || "").trim(), on_at: s.on && !wasOn ? new Date().toISOString() : s.on_at || null };
  const sales = { ...((data && data.sales) || {}), reviewLink: reviews.google };
  const { error } = await supabase.from("company_settings").upsert({ company_id, reviews, followups, sales, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return friendly(error);
}

export async function loadReviewStats() {
  const { data, error } = await supabase.rpc("review_stats");
  return { stats: data || null, error: friendly(error) };
}
export async function needsAttention() {
  const { data, error } = await supabase.rpc("review_stats");
  return error || !data ? 0 : data.attention || 0;
}

// filter: all | attention | five
export async function loadFeedback(filter = "all") {
  let q = supabase.from("review_requests").select("id, job_id, customer_id, service, sent_at, opened_at, stars, rated_at, comment, wants_call, call_phone, clicked_google_at, clicked_other, handled_at, handled_note, handled_by")
    .not("stars", "is", null).order("rated_at", { ascending: false }).limit(300);
  if (filter === "five") q = q.eq("stars", 5);
  if (filter === "attention") q = q.is("handled_at", null).or("stars.lte.3,wants_call.eq.true");
  const { data, error } = await q;
  if (error) return { list: [], error: friendly(error) };
  const ids = [...new Set((data || []).map((r) => r.customer_id).filter(Boolean))];
  const jobIds = [...new Set((data || []).map((r) => r.job_id).filter(Boolean))];
  const [cs, js] = await Promise.all([
    ids.length ? supabase.from("customers").select("id, name, phone").in("id", ids.slice(0, 300)) : { data: [] },
    jobIds.length ? supabase.from("jobs").select("id, scheduled_on, completed_at").in("id", jobIds.slice(0, 300)) : { data: [] },
  ]);
  const byC = Object.fromEntries((cs.data || []).map((c) => [c.id, c]));
  const byJ = Object.fromEntries((js.data || []).map((j) => [j.id, j]));
  return { list: (data || []).map((r) => ({ ...r, client: byC[r.customer_id] || null, job: byJ[r.job_id] || null })), error: null };
}
export async function handleFeedback(id, note, undo = false) {
  const { error } = await supabase.rpc("review_handle", { p_id: id, p_note: note || "", p_undo: undo });
  return friendly(error);
}

// the public page
export async function loadReviewPage(code) {
  const { data, error } = await supabase.rpc("review_page", { p_code: code });
  return { page: data || null, error: error ? error.message : null };
}
export async function submitReview(code, stars, extra = {}) {
  const { error } = await supabase.rpc("review_submit", { p_code: code, p_stars: stars, p_comment: extra.comment ?? null, p_wants_call: extra.wantsCall ?? null, p_phone: extra.phone ?? null });
  return error ? (/expired/i.test(error.message) ? "This link has expired. Text or call us instead." : "Couldn't save that. Check your connection and try again.") : null;
}
export function clickSite(code, site) {
  // fire and forget: the link opens either way
  supabase.rpc("review_click", { p_code: code, p_site: site }).then(() => {}, () => {});
}
