// Client referral program + each client's own page (database update 053).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const MISSING = /referral|portal|ref_landing|ref_claim|customer_codes|schema cache|does not exist|Could not find the function/;
export const friendly = (e) => (!e ? null : MISSING.test(e.message || "") && /column|function|relation|schema/.test(e.message || "") ? setupMsg("053") : e.message);

export const REFERRAL_DEFAULTS = {
  on: false, reward_type: "fixed", reward: 25, cap: 0,
  friend_on: false, friend_type: "fixed", friend_reward: 25,
  earn_on: "paid", min_job: 0, stack: false,
  ask_after_review: true, ask_text_on: false, ask_days: 3,
  ask_text: "Hi {first}, thanks again for the 5 stars! Know someone who'd like the same? Share your link and {offer}: {link}",
  blast_text: "Hi {first}, it's {company}. Know someone who needs us? Share your link and {offer}: {link}",
  thanks_text: "Thanks {first}! {friend} just booked with {company}, so you've got {reward} off your next invoice. {link}",
  terms: "Credit applies once your friend pays their first invoice. Can't be exchanged for cash.",
};
export const money = (type, v) => (type === "percent" ? `${Number(v) || 0}%` : `$${(Number(v) || 0).toLocaleString("en-CA", { maximumFractionDigits: 2 })}`);
export const STATUS = {
  requested: "Requested a quote", booked: "Booked", earned: "Credit earned", applied: "Credit used",
  void: "Void", already_client: "Already a client", clicked: "Started",
};
export const site = () => (typeof window !== "undefined" ? window.location.origin : "");
export const portalUrl = (code) => `${site()}/my/${code}`;
export const refUrl = (code) => `${site()}/ref/${code}`;

export async function loadReferralSettings(account) {
  const { data, error } = await supabase.from("company_settings").select("referrals").eq("company_id", account.company.id).maybeSingle();
  if (error) return { error: friendly(error) };
  return { s: { ...REFERRAL_DEFAULTS, ...((data && data.referrals) || {}) }, error: null };
}
export async function saveReferralSettings(account, s) {
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, referrals: { ...s, site: site() }, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return friendly(error);
}

export async function loadActivity() {
  const { data, error } = await supabase.from("referrals").select("id, referrer_id, new_customer_id, friend_name, status, source, note, created_at, booked_at, earned_at")
    .neq("status", "clicked").order("created_at", { ascending: false }).limit(300);
  if (error) return { list: [], error: friendly(error) };
  const ids = [...new Set((data || []).flatMap((r) => [r.referrer_id, r.new_customer_id]).filter(Boolean))];
  const [cs, inv, cr] = await Promise.all([
    ids.length ? supabase.from("customers").select("id, name").in("id", ids.slice(0, 500)) : { data: [] },
    ids.length ? supabase.from("invoices").select("customer_id, amount_paid").in("customer_id", ids.slice(0, 500)) : { data: [] },
    supabase.from("referral_credits").select("referral_id, kind, value_type, value, amount, status").not("referral_id", "is", null),
  ]);
  const name = Object.fromEntries((cs.data || []).map((c) => [c.id, c.name]));
  const paid = {};
  (inv.data || []).forEach((i) => { paid[i.customer_id] = (paid[i.customer_id] || 0) + Number(i.amount_paid || 0); });
  const credit = {};
  (cr.data || []).forEach((c) => { if (c.kind === "referrer") credit[c.referral_id] = c; });
  const list = (data || []).map((r) => ({ ...r, referrer: name[r.referrer_id] || "Client", friend: name[r.new_customer_id] || r.friend_name || "Friend", revenue: paid[r.new_customer_id] || 0, credit: credit[r.id] || null }));
  return { list, error: null };
}
export async function loadStats() {
  const { data, error } = await supabase.rpc("referral_stats");
  return { stats: data || null, error: friendly(error) };
}
export async function voidReferral(id, note) {
  const { error } = await supabase.rpc("referral_void", { p_referral: id, p_note: note || "" });
  return friendly(error);
}
export async function blast(send) {
  const { data, error } = await supabase.rpc("referral_blast", { p_send: !!send });
  return { counts: data || null, error: friendly(error) };
}

// a client's page
export async function loadClientReferrals(customerId) {
  const { data, error } = await supabase.rpc("referral_client", { p_customer: customerId });
  return { info: data || null, error: friendly(error) };
}
export async function portalLink(customerId, reset = false) {
  const { data, error } = await supabase.rpc("referral_portal_link", { p_customer: customerId, p_reset: reset });
  return { codes: data || null, error: friendly(error) };
}
export async function addReferredBy(referrerId, customerId) {
  const { error } = await supabase.rpc("referral_add_manual", { p_referrer: referrerId, p_customer: customerId });
  return friendly(error);
}
export async function giveCredit(customerId, amount, note) {
  const { error } = await supabase.rpc("referral_give_credit", { p_customer: customerId, p_amount: Number(amount), p_note: note || "" });
  return friendly(error);
}
export async function loadClientCredits(customerId) {
  const { data } = await supabase.from("referral_credits").select("id, kind, value_type, value, amount, status, note, invoice_id, created_at, applied_at")
    .eq("customer_id", customerId).neq("status", "void").order("created_at", { ascending: false }).limit(50);
  return data || [];
}
export async function removeCredit(id) {
  const { error } = await supabase.rpc("referral_credit_void", { p_credit: id });
  return friendly(error);
}

// public pages
export async function loadPortal(code) {
  const { data, error } = await supabase.rpc("portal_page", { p_code: code });
  return { page: data || null, error: error ? error.message : null };
}
export async function portalBook(code) {
  const { data, error } = await supabase.rpc("portal_book", { p_code: code });
  return { url: data || null, error: error ? error.message : null };
}
export async function loadRefLanding(code) {
  const { data, error } = await supabase.rpc("ref_landing", { p_code: code });
  return { page: data || null, error: error ? error.message : null };
}
export async function claimRef(code, p) {
  const { data, error } = await supabase.rpc("ref_claim", { p_code: code, p });
  return { result: data || null, error: error ? error.message : null };
}
export async function loadReviewReferral(code) {
  const { data } = await supabase.rpc("review_referral", { p_code: code });
  return data || null;
}
