// Automatic follow-ups (database update 050): unanswered quotes, unpaid invoices, "time to book again" and
// appointment reminders. The database plans and queues them (followups_tick, run by cron every 5 minutes);
// this file is the app side: settings, the "Coming up" list, and the per-client / per-quote / per-invoice switches.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { textingReady } from "@/lib/sms";
import { emailStatus } from "@/lib/email";

const MISSING = /followup|reminder_prefs|no_auto|no_followup|reminders_paused|remind_|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") && /column|function|relation|schema/.test(e.message || "") ? setupMsg("050") : e.message);

// ---------- reminder times ----------
export const APPT_TIMES = [
  ["1m", "1 month before"], ["2w", "2 weeks before"], ["1w", "1 week before"], ["3d", "3 days before"], ["2d", "2 days before"],
  ["1d", "The day before"], ["morning", "The morning of"], ["2h", "2 hours before"],
];
export const CLIENT_TIMES = [["1m", "A month before"], ["1w", "A week before"], ["1d", "The day before"], ["2h", "2 hours before"]];
export const timeLabel = (k) => {
  const f = APPT_TIMES.find(([x]) => x === k);
  if (f) return f[1];
  const m = /^c:(\d+)([mhdw])$/.exec(k || "");
  if (!m) return k;
  const n = Number(m[1]);
  const u = { m: "minute", h: "hour", d: "day", w: "week" }[m[2]];
  return `${n} ${u}${n === 1 ? "" : "s"} before`;
};

// ---------- the default wording (the database uses the same ones when a text is left blank) ----------
export const DEFAULT_TEXTS = {
  quotes: {
    unopened: "Hi {first}, it's {company}. Just making sure you got the quote for {title}: {link}",
    opened: "Hi {first}, any questions about the quote for {title}? Happy to help. You can approve it here: {link}",
    expiring: "Hi {first}, a heads-up from {company}: your quote for {title} expires {expires}. {link}",
  },
  invoices: {
    normal: "Hi {first}, a friendly reminder from {company}: {balance} owing ({invoices}). Pay here: {link}",
    last: "Hi {first}, {company} here. Your balance of {balance} is now well past due. Please pay today or reply to set up a plan: {link}",
  },
  rebook: {
    normal: "Hi {first}, it's about time for your {service} again. Want us to book you in? {link}",
    plan: "Hi {first}, thanks again for choosing {company}! Want us to keep your {service} on a regular schedule (weekly or every 2 weeks)? Just reply YES.",
  },
  appts: {
    default: "Hi {first}, a reminder from {company}: we're booked for your {service} on {date}{at_time}.",
    "1d": "Hi {first}, a reminder from {company}: we'll see you tomorrow{at_time} for your {service}.",
    morning: "Hi {first}, it's {company}. See you today{at_time} for your {service}.",
    "2h": "Hi {first}, it's {company}. We'll be there around {time} today.",
  },
};

// starting rules for "time to book again", by service key
export const DEFAULT_RULES = {
  gutter_cleaning: { type: "interval", months: 6 },
  window_cleaning: { type: "interval", months: 6 },
  pressure_washing: { type: "interval", months: 12 },
  irrigation: { type: "season", months: [4, 10] },
  holiday_lighting: { type: "season", months: [10, 1] },
  snow_removal: { type: "season", months: [9] },
  lawn_mowing: { type: "plan" },
  landscaping: { type: "none" },
};
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function withDefaults(s, oldReminderOn = true) {
  const x = s || {};
  return {
    ...x,
    start: x.start || "09:00",
    end: x.end || "18:00",
    quotes: { on: false, unopened_days: 2, opened_days: 4, expiring_days: 1, max: 3, ...(x.quotes || {}), texts: { ...((x.quotes || {}).texts || {}) } },
    invoices: { on: false, steps: [-3, 0, 3, 7, 14], auto_last: false, ...(x.invoices || {}), texts: { ...((x.invoices || {}).texts || {}) } },
    rebook: { on: false, lead_weeks: 2, second: true, ...(x.rebook || {}), rules: { ...DEFAULT_RULES, ...((x.rebook || {}).rules || {}) }, texts: { ...((x.rebook || {}).texts || {}) } },
    appts: {
      on: true, times: oldReminderOn ? ["1w", "3d", "1d"] : ["1w", "3d"], per_service: {}, day_before_time: "17:00", morning_time: "07:00", reply_codes: true,
      ...(x.appts || {}), texts: { ...((x.appts || {}).texts || {}) },
    },
  };
}

// ---------- settings ----------
export async function loadFollowupSettings(account) {
  const { data, error } = await supabase.from("company_settings").select("followups, calendar").eq("company_id", account.company.id).maybeSingle();
  if (error) return { error: friendly(error) };
  const cal = (data && data.calendar) || {};
  const oldOn = !(cal.messages && cal.messages.reminder && cal.messages.reminder.on === false);
  const [sms, mail] = await Promise.all([textingReady(account), emailStatus(account)]);
  return { s: withDefaults(data && data.followups, oldOn), ready: { sms: !!sms, email: !!(mail && mail.ok) }, error: null };
}
export async function saveFollowupSettings(account, s, ready) {
  const site = typeof window !== "undefined" ? window.location.origin : "";
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, followups: { ...s, site, ready }, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return friendly(error);
}
export async function runNow() {
  const { data, error } = await supabase.rpc("followups_run_now");
  return { sent: data || 0, error: friendly(error) };
}
export async function act(id, action, body) {
  const { error } = await supabase.rpc("followup_act", { p_id: id, p_action: action, p_body: body || null });
  return friendly(error);
}
export async function loadComing(days = 7) {
  const until = new Date(Date.now() + days * 86400000).toISOString();
  const { data, error } = await supabase.from("followups").select("*, customers(name, phone, email)")
    .in("status", ["planned", "needs_ok", "manual"]).lte("due_at", until).order("due_at").limit(200);
  return { list: data || [], error: friendly(error) };
}
export async function loadSentToday() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const { count } = await supabase.from("followups").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", start.toISOString());
  return count || 0;
}
export async function recovered() {
  const { data, error } = await supabase.rpc("followups_recovered");
  return error ? null : Number(data) || 0;
}
export async function loadClientFollowups(customerId) {
  const { data } = await supabase.from("followups").select("id, kind, label, status, channel, body, sent_at, due_at, created_at").eq("customer_id", customerId)
    .in("status", ["sent"]).order("sent_at", { ascending: false }).limit(100);
  return data || [];
}
export async function loadRebookPlans(jobIds) {
  if (!jobIds.length) return {};
  const { data } = await supabase.from("followups").select("id, record_id, due_at, status, step").eq("kind", "rebook").in("record_id", jobIds.slice(0, 500))
    .in("status", ["planned", "manual", "sent"]).order("due_at");
  const out = {};
  for (const f of data || []) if (!out[f.record_id] || (out[f.record_id].status === "sent" && f.status !== "sent")) out[f.record_id] = f;
  return out;
}

// ---------- per client / quote / invoice ----------
export async function setClientAuto(customerId, patch) {
  const { error } = await supabase.from("customers").update(patch).eq("id", customerId);
  return friendly(error);
}
export async function setQuoteFollowup(quoteId, off) {
  const { error } = await supabase.from("quotes").update({ no_followup: off }).eq("id", quoteId);
  return friendly(error);
}
export async function setInvoicePaused(invoiceId, paused) {
  const { error } = await supabase.from("invoices").update({ reminders_paused: paused }).eq("id", invoiceId);
  return friendly(error);
}
export async function clearFlag(customerId) {
  const { error } = await supabase.rpc("followup_flag_clear", { p_customer: customerId });
  return friendly(error);
}

// ---------- the client's own page (/r/<code>, no sign-in) ----------
export async function loadRemindPage(code) {
  const { data, error } = await supabase.rpc("remind_page", { p_code: code });
  if (error) return { error: "This page isn't available right now." };
  return { page: data };
}
export async function saveRemindPrefs(code, prefs) {
  const { error } = await supabase.rpc("remind_set", { p_code: code, p: prefs });
  return error ? (error.message || "Couldn't save.").replace(/^.*?ERROR:\s*/, "") : null;
}

export const KIND_LABEL = { quote: "Quote", invoice: "Invoice", rebook: "Book again", appt: "Reminder", review: "Review request" };
export const fill = (t, v) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
