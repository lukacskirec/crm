// Maintenance plans: recurring visits that create their own jobs and draft invoices.
import { supabase } from "@/lib/supabase";

const needs028 = (e) => (e && /service_plans|plan_id|generate_plan_visits|schema cache|does not exist/.test(e.message || "") ? "Run supabase/026_calendar.sql and 028_plans.sql in Supabase first." : e ? e.message : null);
export const EVERY = [[1, "Every week"], [2, "Every 2 weeks"], [3, "Every 3 weeks"], [4, "Every 4 weeks"]];
// the "How often" choices: [unit, every, label]
export const REPEATS = [
  ["week", 1, "Every week"], ["week", 2, "Every 2 weeks"], ["week", 3, "Every 3 weeks"], ["week", 4, "Every 4 weeks"], ["week", 6, "Every 6 weeks"],
  ["month", 1, "Every month"], ["month", 2, "Every 2 months"], ["month", 3, "Every 3 months (quarterly)"], ["month", 6, "Every 6 months"],
  ["year", 1, "Once a year (season windows)"],
];
export const BILLING = [["per_visit", "Draft invoice after each visit"], ["monthly", "Draft invoice each month (flat price)"], ["none", "No automatic invoices"]];

export async function loadPlans() {
  const { data, error } = await supabase.from("service_plans").select("*, customers(name, address)").order("created_at", { ascending: false });
  return { rows: data || [], error: needs028(error) };
}
export async function savePlan(account, p) {
  const row = {
    company_id: account.company.id, customer_id: p.customer_id, property_id: p.property_id || null, name: p.name.trim(), service: p.service || "",
    items: (p.items || []).filter((i) => i.description && i.description.trim()).map((i) => ({ id: i.id || Math.random().toString(36).slice(2, 10), description: i.description.trim(), qty: Number(i.qty) || 1, unit: i.unit || "visit", price: Number(i.price) || 0 })),
    price: Number(p.price) || 0, every_weeks: p.repeat_unit === "week" || !p.repeat_unit ? Number(p.every_weeks) || 1 : 1,
    repeat_unit: p.repeat_unit || "week", repeat_every: p.repeat_unit === "week" || !p.repeat_unit ? 1 : Number(p.repeat_every) || 1,
    windows: p.repeat_unit === "year" ? (p.windows || []).filter((w) => /^\d\d-\d\d$/.test(w.from || "") && /^\d\d-\d\d$/.test(w.to || "")).map((w) => ({ label: (w.label || "").trim(), from: w.from, to: w.to })) : [], start_time: p.start_time || null, crew_ids: p.crew_ids || [],
    starts_on: p.starts_on, ends_on: p.ends_on || null, billing: p.billing, active: p.active !== false, notes: p.notes || "", updated_at: new Date().toISOString(),
  };
  if (!row.customer_id) return "Pick a client.";
  if (!row.name) return "Give the plan a name.";
  if (!row.starts_on) return "Pick the first visit date.";
  const write = (r) => (p.id ? supabase.from("service_plans").update(r).eq("id", p.id) : supabase.from("service_plans").insert({ ...r, created_by: account.user.id }));
  let { error } = await write(row);
  if (error && /repeat_unit|repeat_every|windows/.test(error.message || "")) {
    if (row.repeat_unit !== "week") return "Run supabase/032_plan_repeats.sql in Supabase to use monthly and yearly plans.";
    const { repeat_unit, repeat_every, windows, ...old } = row; // 032 not run: weekly plans still work
    ({ error } = await write(old));
  }
  return needs028(error);
}
export async function deletePlan(id) {
  // future visits that haven't happened go too; finished ones stay as history
  await supabase.from("jobs").delete().eq("plan_id", id).gte("scheduled_on", new Date().toISOString().slice(0, 10)).in("status", ["scheduled", "unscheduled"]);
  const { error } = await supabase.from("service_plans").delete().eq("id", id);
  return needs028(error);
}
export async function stopFutureVisits(id) {
  const { error } = await supabase.from("jobs").delete().eq("plan_id", id).gt("scheduled_on", new Date().toISOString().slice(0, 10)).eq("status", "scheduled");
  return needs028(error);
}
// creates the next 3 weeks of visits (and this month's monthly drafts); safe to call often
export async function generateVisits(days = 21) {
  const { data, error } = await supabase.rpc("generate_plan_visits", { p_days: days });
  return { added: data || 0, error: needs028(error) };
}
