// Crews on the schedule: named groups of people (Crew 1, Install crew…) with a colour.
// Saved for the whole company in company_settings.calendar.crews. A job remembers its crew in jobs.crew_key
// (database update 069); before that, a job belongs to the crew whose people exactly match its crew_ids.
import { loadCalendarSettings, saveCalendarSettings } from "@/lib/calendar";
import { intervalOnDay, intervalsOverlap } from "@/lib/when";

export const CREW_SWATCHES = ["#2563eb", "#f97316", "#16a34a", "#a855f7", "#e11d48", "#0d9488", "#ca8a04", "#64748b"];
const uid = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function loadCrews(account) {
  if (!account || account.mode !== "cloud") return [];
  const { cal } = await loadCalendarSettings(account);
  return cleanCrews(cal.crews);
}
export function cleanCrews(list) {
  return (Array.isArray(list) ? list : []).filter((c) => c && c.id).map((c, i) => ({
    id: String(c.id), name: String(c.name || `Crew ${i + 1}`).slice(0, 40), color: c.color || CREW_SWATCHES[i % CREW_SWATCHES.length],
    members: Array.isArray(c.members) ? c.members.filter(Boolean) : [],
  }));
}
export async function saveCrews(account, crews) {
  return saveCalendarSettings(account, { crews: cleanCrews(crews) });
}
export function newCrew(crews) {
  let n = crews.length + 1;
  while (crews.some((c) => c.name.toLowerCase() === `crew ${n}`)) n += 1;
  const used = new Set(crews.map((c) => c.color));
  return { id: uid(), name: `Crew ${n}`, color: CREW_SWATCHES.find((c) => !used.has(c)) || CREW_SWATCHES[crews.length % CREW_SWATCHES.length], members: [] };
}
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
// which crew a job belongs to (or null)
export function crewOfJob(job, crews) {
  if (!job || !crews || !crews.length) return null;
  if (job.crew_key) return crews.find((c) => c.id === job.crew_key) || null;
  const ids = job.crew_ids || [];
  if (!ids.length || job.crew_key === "") return null;
  return crews.find((c) => c.members.length && sameSet(c.members, ids)) || null;
}
// minutes a job takes that day (no times: not counted)
export function jobMinutes(j, day) {
  if (day && j.end_on && j.end_on > j.scheduled_on) { const iv = intervalOnDay(j, day); return iv && (j.start_time || j.end_time) ? iv[1] - iv[0] : 0; }
  if (!j.start_time) return 0;
  const toM = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
  const end = j.end_time ? toM(j.end_time) : toM(j.start_time) + 60;
  return Math.max(0, end - toM(j.start_time));
}
export const hoursText = (mins) => (mins ? `${Math.round((mins / 60) * 10) / 10} h` : "");
// another job in the same crew at the same time that day (end dates and end times count): the other one's start ("10:00")
export function overlapWith(job, list, day = job.scheduled_on) {
  const mine = intervalOnDay(job, day);
  if (!mine) return null;
  const hit = list.find((o) => o.id !== job.id && intervalsOverlap(mine, intervalOnDay(o, day)) && (job.start_time || o.start_time || job.end_on || o.end_on));
  if (!hit) return null;
  return hit.start_time && hit.scheduled_on === day ? hit.start_time.slice(0, 5) : "all-day";
}
// a day's jobs in order: day_order first, then start time
export function dayOrder(list) {
  return [...list].sort((a, b) => (a.day_order ?? 9999) - (b.day_order ?? 9999) || String(a.start_time || "99").localeCompare(String(b.start_time || "99")));
}
export const needs069 = (msg) => /crew_key|day_order/.test(String(msg || ""));
