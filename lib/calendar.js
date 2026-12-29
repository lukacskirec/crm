// Calendar data: jobs in a date range, unscheduled jobs, saving moves, crew colours, settings.
import { supabase } from "@/lib/supabase";
import { span } from "@/lib/calendarMath";
import { setupMsg } from "@/lib/dbUpdates";

const needs026 = (e) => (e && /end_on|end_time|calendar|message_queue|job_on_the_way|schema cache|does not exist/.test(e.message || "")
  ? setupMsg("026") : e ? (/reschedule/i.test(e.message) ? "Only owners and managers can reschedule jobs." : e.message) : null);
const FIELDS = "id, customer_id, customer_name, address, service, scheduled_on, start_time, end_on, end_time, crew_ids, status, notes, quote_id, price, items, lat, lng";

export const CREW_COLORS = ["#3b82f6", "#f97316", "#22c55e", "#a855f7", "#ec4899", "#14b8a6", "#eab308", "#ef4444", "#6366f1", "#84cc16"];
export const crewColor = (team, id) => CREW_COLORS[Math.max(0, team.findIndex((t) => t.id === id)) % CREW_COLORS.length];

export async function loadRange(from, to) {
  // crew_key / day_order come with database update 069; without them, load as before
  let r = await supabase.from("jobs").select(`${FIELDS}, crew_key, day_order`).neq("status", "cancelled").lte("scheduled_on", to)
    .or(`end_on.gte.${from},scheduled_on.gte.${from}`).order("scheduled_on").order("start_time", { nullsFirst: true }).limit(1000);
  if (!r.error) return { jobs: r.data || [], error: null, missing: false };
  r = await supabase.from("jobs").select(FIELDS).neq("status", "cancelled").lte("scheduled_on", to)
    .or(`end_on.gte.${from},scheduled_on.gte.${from}`).order("scheduled_on").order("start_time", { nullsFirst: true }).limit(1000);
  let missing = false;
  if (r.error && /end_on|end_time/.test(r.error.message || "")) {
    missing = true; // 026 not run: one-day jobs only
    r = await supabase.from("jobs").select(FIELDS.replace(", end_on, end_time", "")).neq("status", "cancelled").gte("scheduled_on", from).lte("scheduled_on", to).order("scheduled_on").limit(1000);
  }
  return { jobs: r.data || [], error: r.error ? r.error.message : null, missing };
}
export async function loadUnscheduled() {
  const { data } = await supabase.from("jobs").select(FIELDS.replace(", end_on, end_time", "")).is("scheduled_on", null)
    .not("status", "in", "(done,cancelled)").order("created_at", { ascending: false }).limit(100);
  return data || [];
}
export async function saveJob(id, patch) {
  const { error } = await supabase.from("jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  return needs026(error);
}
export const snapshot = (j) => ({ scheduled_on: j.scheduled_on || null, end_on: j.end_on || null, start_time: j.start_time || null, end_time: j.end_time || null, status: j.status, crew_ids: j.crew_ids || [] });

export async function onTheWay(jobId) {
  const { data, error } = await supabase.rpc("job_on_the_way", { p_job: jobId });
  return { queued: data || 0, error: needs026(error) };
}
export async function markDone(jobId) {
  const { error } = await supabase.rpc("mark_job_done", { p_job: jobId });
  return error ? error.message : null;
}

// ---------- settings ----------
export const MESSAGE_KINDS = [
  { key: "booked", label: "When a job is booked", def: "Hi {first}, it's {company}. You're booked for {dates}{time}. Address: {address}. Reply if anything changes." },
  { key: "moved", label: "When a job is moved", def: "Hi {first}, it's {company}. Your job has moved to {dates}{time}. Address: {address}. Reply if that doesn't work." },
  { key: "reminder", label: "Day before (5 pm)", def: "Hi {first}, a reminder from {company}: we'll see you tomorrow{time} at {address}." },
  { key: "onway", label: "Crew is on the way", def: "Hi {first}, it's {company}. Our crew is on the way to {address} now." },
];
export async function loadCalendarSettings(account) {
  const { data, error } = await supabase.from("company_settings").select("calendar").eq("company_id", account.company.id).maybeSingle();
  return { cal: (data && data.calendar) || {}, error: needs026(error) };
}
export async function saveCalendarSettings(account, patch) {
  const { cal } = await loadCalendarSettings(account);
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, calendar: { ...cal, ...patch }, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return needs026(error);
}
export async function queueCounts() {
  const { data, error } = await supabase.from("message_queue").select("status, channel").in("status", ["queued", "sent", "failed"]).limit(2000);
  if (error) return null;
  const c = { queued: 0, sent: 0, failed: 0 };
  for (const r of data || []) c[r.status] += 1;
  return c;
}
export { span };
