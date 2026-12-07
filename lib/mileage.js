// Mileage log: trips in a personal vehicle for work. The database sets the rate (Settings → Finances).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const needs024 = (e) => (e && /mileage_entries|schema cache|does not exist/.test(e.message || "") ? setupMsg("024") : e ? e.message : null);
export const tripAmount = (t) => Math.round(Number(t.km) * Number(t.rate) * 100) / 100;

export async function loadTrips({ mine, from, to, jobId } = {}, account) {
  let q = supabase.from("mileage_entries").select("*").order("trip_date", { ascending: false }).limit(500);
  if (mine) q = q.eq("user_id", account.user.id);
  if (from) q = q.gte("trip_date", from);
  if (to) q = q.lte("trip_date", to);
  if (jobId) q = q.eq("job_id", jobId);
  const { data, error } = await q;
  return { rows: data || [], error: needs024(error) };
}
export async function saveTrip(account, t) {
  const row = {
    company_id: account.company.id, user_id: t.user_id || account.user.id,
    worker_name: t.worker_name || (account.profile && account.profile.full_name) || "",
    job_id: t.job_id || null, trip_date: t.trip_date, km: Number(t.km), from_place: t.from_place || "", to_place: t.to_place || "", note: t.note || "",
  };
  if (!(row.km > 0)) return "Enter the kilometres.";
  const { error } = t.id ? await supabase.from("mileage_entries").update(row).eq("id", t.id) : await supabase.from("mileage_entries").insert(row);
  return needs024(error);
}
export async function deleteTrip(id) { const { error } = await supabase.from("mileage_entries").delete().eq("id", id); return needs024(error); }
export async function markTripPaid(id, yes = true) { const { error } = await supabase.from("mileage_entries").update({ reimbursed_at: yes ? new Date().toISOString() : null }).eq("id", id); return needs024(error); }
