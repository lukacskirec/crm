// Rain delay: load the jobs around a day, save the moves and messages in one go, undo them.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { loadRange, loadCalendarSettings, saveCalendarSettings } from "@/lib/calendar";
import { addDays } from "@/lib/calendarMath";

const MISSING = /rain_delay|schedule_log|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") || ["42703", "42P01", "PGRST202", "PGRST204"].includes(e.code) ? setupMsg("043") : e.message);

// the day and the next 3 months, so bumping down the line can see what's already booked
export async function loadRainWindow(day) {
  const r = await loadRange(day, addDays(day, 90));
  return { jobs: r.jobs, error: r.error };
}

export async function loadClients(ids) {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return {};
  let r = await supabase.from("customers").select("id, name, phone, email, sms_consent").in("id", uniq);
  if (r.error && /sms_consent/.test(r.error.message || "")) r = await supabase.from("customers").select("id, name, phone, email").in("id", uniq);
  return Object.fromEntries((r.data || []).map((c) => [c.id, c]));
}

// moves: [{ job, patch, bumped }]; sends: [{ channel, to, subject, body, jobs: [ids] }]
export async function saveRainDelay(moves, sends, via) {
  const p_moves = moves.map((m) => ({ job: m.job.id, ...m.patch, bumped: !!m.bumped }));
  const { data, error } = await supabase.rpc("rain_delay", { p_moves, p_send: sends || [], p_via: via || "device" });
  return { result: data || null, error: friendly(error) };
}
export async function recordRain(batch, sends, via) {
  const { error } = await supabase.rpc("rain_delay_record", { p_batch: batch, p_send: sends, p_via: via });
  return friendly(error);
}
export async function undoRainDelay(batch) {
  const { data, error } = await supabase.rpc("rain_delay_undo", { p_batch: batch });
  return { result: data || null, error: friendly(error) };
}

// rain history for jobs on screen (kept apart so the calendar loads before 043 is run)
export async function loadRainLog(ids) {
  if (!ids.length) return {};
  const { data, error } = await supabase.from("jobs").select("id, schedule_log").in("id", ids.slice(0, 1000));
  if (error) return {};
  return Object.fromEntries((data || []).filter((r) => Array.isArray(r.schedule_log) && r.schedule_log.length).map((r) => [r.id, r.schedule_log]));
}

export async function saveOffDays(account, offDays) {
  return saveCalendarSettings(account, { offDays });
}
export { loadCalendarSettings };
