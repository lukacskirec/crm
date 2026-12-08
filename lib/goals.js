// Goals for employees (database update 041): e.g. "10 Google reviews → $50 bonus", resetting each month.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

export const METRICS = [
  { key: "logged", label: "Logged by the employee", unit: "", hint: "They tap +1 (e.g. for each Google review) and you approve it.", short: "logged" },
  { key: "jobs_done", label: "Jobs completed", unit: "jobs", hint: "Jobs they're on that get marked done.", short: "jobs done" },
  { key: "hours", label: "Hours worked", unit: "h", hint: "From the time clock.", short: "hours" },
  { key: "doors_knocked", label: "Doors knocked", unit: "doors", hint: "Every door they update on the door-to-door map.", short: "doors knocked" },
  { key: "doors_sold", label: "Doors sold", unit: "sold", hint: "Doors they mark Sold on the map.", short: "doors sold" },
  { key: "quotes_won", label: "Quotes won", unit: "quotes", hint: "Quotes they're the salesperson on that the client approves.", short: "quotes won" },
  { key: "reviews_asked", label: "Review requests sent", unit: "requests", hint: "Review requests sent for jobs they worked on.", short: "review requests" },
];
export const METRIC = Object.fromEntries(METRICS.map((m) => [m.key, m]));
export const REPEATS = [
  { key: "month", label: "Every month" },
  { key: "week", label: "Every week" },
  { key: "pay_period", label: "Every pay period" },
  { key: "once", label: "One time (with an end date)" },
];

const needs041 = (e) => (e && /goal|schema cache|does not exist|PGRST202/i.test(`${e.message || ""} ${e.code || ""}`) ? setupMsg("041") : e ? e.message : null);
export const money = (n) => `$${(Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const rewardText = (g) => [Number(g.reward_amount) > 0 ? `${money(g.reward_amount)} bonus` : "", g.reward_text || ""].filter(Boolean).join(" + ");
export const fmtCount = (g, n) => (g.metric === "hours" ? (Math.round(Number(n) * 10) / 10).toString() : String(Math.floor(Number(n) || 0)));

// the period containing a day, plus everyone's progress (only your own unless you're a manager or it's a leaderboard)
export async function loadBoard(day = null) {
  const { data, error } = await supabase.rpc("goal_board", day ? { p_day: day } : {});
  if (error) return { error: needs041(error), goals: [] };
  return { goals: data || [] };
}

export async function saveGoal(account, g) {
  const row = {
    company_id: account.company.id, name: g.name.trim(), metric: g.metric, target: Number(g.target), reward_amount: Number(g.reward_amount) || 0,
    reward_text: (g.reward_text || "").trim(), assign: g.assign, repeat: g.repeat, start_on: g.repeat === "once" ? g.start_on || null : null,
    end_on: g.repeat === "once" ? g.end_on || null : null, active: g.active !== false, leaderboard: !!g.leaderboard, updated_at: new Date().toISOString(),
  };
  const { error } = g.id ? await supabase.from("goals").update(row).eq("id", g.id) : await supabase.from("goals").insert({ ...row, created_by: account.user.id });
  return needs041(error);
}
// deleting keeps the bonuses already earned
export async function deleteGoal(id) {
  const { error } = await supabase.from("goals").update({ deleted_at: new Date().toISOString(), active: false }).eq("id", id);
  return needs041(error);
}
export async function setGoalActive(id, active) {
  const { error } = await supabase.from("goals").update({ active, updated_at: new Date().toISOString() }).eq("id", id);
  return needs041(error);
}

export async function logEntry(account, goalId, note) {
  const { error } = await supabase.from("goal_entries").insert({ company_id: account.company.id, goal_id: goalId, user_id: account.user.id, note: (note || "").trim().slice(0, 200) });
  return needs041(error);
}
export async function myPending(goalId) {
  const { data } = await supabase.from("goal_entries").select("id, note, created_at").eq("goal_id", goalId).eq("status", "pending").order("created_at", { ascending: false });
  return data || [];
}
export async function takeBack(id) {
  const { error } = await supabase.from("goal_entries").delete().eq("id", id);
  return needs041(error);
}

// owners/managers
export async function pendingEntries() {
  const { data, error } = await supabase.from("goal_entries").select("id, goal_id, user_id, note, created_at").eq("status", "pending").order("created_at");
  return error ? [] : data || [];
}
export async function decide(account, ids, status) {
  const { error } = await supabase.from("goal_entries").update({ status, decided_by: account.user.id, decided_at: new Date().toISOString() }).in("id", ids);
  return needs041(error);
}
export async function setAwardRevoked(account, id, revoked) {
  const { error } = await supabase.from("goal_awards").update({ revoked, revoked_by: revoked ? account.user.id : null }).eq("id", id);
  return needs041(error);
}
// earned rewards (yours, or everyone's for managers), newest first
export async function awardsHistory({ userId = null, months = 12 } = {}) {
  const since = new Date(); since.setMonth(since.getMonth() - months); since.setDate(1);
  let q = supabase.from("goal_awards").select("*").gte("earned_on", since.toISOString().slice(0, 10)).order("earned_on", { ascending: false });
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  return error ? [] : data || [];
}
export async function awardsBetween(from, to) {
  const { data, error } = await supabase.from("goal_awards").select("*").eq("revoked", false).gte("earned_on", from).lte("earned_on", to);
  return error ? [] : data || [];
}

export const daysLeft = (to) => {
  const end = new Date(`${to}T23:59:59`);
  return Math.max(0, Math.ceil((end - Date.now()) / 86400000));
};
export const monthName = (iso) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString("en-CA", { month: "long", year: "numeric" });
