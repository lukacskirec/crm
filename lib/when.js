// Start and end of a job: start date + time, end date + time. Multi-day jobs save end_on (only when it's a later day).
const pad = (n) => String(n).padStart(2, "0");
export const addDaysISO = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); const t = new Date(y, m - 1, d + n, 12); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
export const daysBetween = (a, b) => Math.round((Date.UTC(...b.split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0))) - Date.UTC(...a.split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0)))) / 864e5);
const toM = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const fromM = (n) => { const c = Math.max(0, Math.min(23 * 60 + 59, n)); return `${pad(Math.floor(c / 60))}:${pad(c % 60)}`; };
export const plusMins = (t, m) => fromM(toM(t) + m);
export const hhmm = (t) => (t ? String(t).slice(0, 5) : "");

// the form's values from a job (end date shown as the start date for one-day jobs)
export function whenFrom(job = {}) {
  const s = job.scheduled_on || "";
  return { scheduled_on: s, start_time: hhmm(job.start_time), end_on: job.end_on && job.end_on > s ? job.end_on : s, end_time: hhmm(job.end_time) };
}
// one change to the form, with the rules applied → { v, note }
export function changeWhen(v, key, value) {
  const n = { ...v, [key]: value };
  let note = "";
  if (key === "scheduled_on") {
    // the end date moves along so a 3-day job stays 3 days
    if (value && v.scheduled_on && v.end_on) n.end_on = addDaysISO(value, Math.max(0, daysBetween(v.scheduled_on, v.end_on)));
    else n.end_on = value;
  }
  if (key === "end_on") {
    if (!value || (n.scheduled_on && value < n.scheduled_on)) { n.end_on = n.scheduled_on; if (value) note = "Ends the same day it starts"; }
  }
  if (key === "start_time") {
    if (!value) n.end_time = ""; // any time / all day
    else if (v.start_time && v.end_time) n.end_time = plusMins(value, toM(v.end_time) - toM(v.start_time) || 60);
    else if (!v.end_time || toM(v.end_time) <= toM(value)) n.end_time = plusMins(value, 60);
  }
  // one-day job: the end time has to be after the start time
  if ((key === "end_time" || key === "end_on") && n.start_time && n.end_time && (n.end_on || n.scheduled_on) === n.scheduled_on && toM(n.end_time) <= toM(n.start_time)) {
    n.end_time = plusMins(n.start_time, 60);
    note = "The end time has to be after the start time";
  }
  return { v: n, note };
}
// quick buttons
export const DAY_CHIPS = [[0, "1 day"], [1, "2 days"], [2, "3 days"], [6, "1 week"]];
export const TIME_CHIPS = [[30, "30 min"], [60, "1 hr"], [120, "2 hr"], [240, "4 hr"]];
export const spanDays = (v) => (v.scheduled_on && v.end_on ? Math.max(0, daysBetween(v.scheduled_on, v.end_on)) : 0);
export const lengthMins = (v) => (v.start_time && v.end_time ? toM(v.end_time) - toM(v.start_time) : null);

const dayWords = (iso) => new Date(`${iso}T12:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
const timeWords = (t) => new Date(2000, 0, 1, ...t.split(":").map(Number)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const hoursWords = (m) => (m % 60 === 0 ? `${m / 60} ${m === 60 ? "hour" : "hours"}` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
// "Mon Jan 5, 8:00 AM → Wed Jan 7, 4:00 PM · 3 days" or "Mon Jan 5 · 8:00–10:00 AM (2 hours)"
export function whenSummary(v) {
  if (!v.scheduled_on) return "";
  const days = spanDays(v) + 1;
  if (days > 1) {
    const a = v.start_time ? `${dayWords(v.scheduled_on)}, ${timeWords(v.start_time)}` : dayWords(v.scheduled_on);
    const b = v.end_time ? `${dayWords(v.end_on)}, ${timeWords(v.end_time)}` : dayWords(v.end_on);
    return `${a} → ${b} · ${days} days`;
  }
  if (!v.start_time) return `${dayWords(v.scheduled_on)} · All day`;
  if (!v.end_time) return `${dayWords(v.scheduled_on)} · ${timeWords(v.start_time)}`;
  const s = timeWords(v.start_time), e = timeWords(v.end_time);
  const same = s.slice(-2) === e.slice(-2);
  return `${dayWords(v.scheduled_on)} · ${same ? s.slice(0, -3) : s}–${e} (${hoursWords(lengthMins(v))})`;
}
// what to save
export function whenRow(v) {
  return {
    scheduled_on: v.scheduled_on || null,
    end_on: v.scheduled_on && v.end_on && v.end_on > v.scheduled_on ? v.end_on : null,
    start_time: v.start_time || null,
    end_time: v.start_time && v.end_time ? v.end_time : v.end_time && spanDays(v) > 0 ? v.end_time : null,
  };
}
// which day of a multi-day job a date is: { n, of } or null
export function dayOf(job, iso) {
  if (!job.end_on || job.end_on <= job.scheduled_on) return null;
  return { n: daysBetween(job.scheduled_on, iso) + 1, of: daysBetween(job.scheduled_on, job.end_on) + 1 };
}

// a job's time as [start, end) in minutes from a fixed day, using its end date and end time.
// No start time = from the start of the day; no end time = to the end of the end day (1 hour after a lone start time on a one-day job).
const dayNo = (iso) => Math.round(Date.UTC(...iso.split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0))) / 864e5);
export function jobInterval(j) {
  if (!j.scheduled_on) return null;
  const endDay = j.end_on && j.end_on > j.scheduled_on ? j.end_on : j.scheduled_on;
  const s = dayNo(j.scheduled_on) * 1440 + (j.start_time ? toM(j.start_time) : 0);
  let e = dayNo(endDay) * 1440 + (j.end_time ? toM(j.end_time) : 1440);
  if (!j.end_time && j.start_time && endDay === j.scheduled_on) e = s + 60;
  return [s, Math.max(e, s + 1)];
}
export const intervalsOverlap = (a, b) => !!(a && b) && a[0] < b[1] && b[0] < a[1];
// the part of a job that falls on one day (for a day's column)
export function intervalOnDay(j, iso) {
  const all = jobInterval(j);
  if (!all) return null;
  const d0 = dayNo(iso) * 1440, d1 = d0 + 1440;
  const s = Math.max(all[0], d0), e = Math.min(all[1], d1);
  return e > s ? [s, e] : null;
}
