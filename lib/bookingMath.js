// Open booking times, worked out the same way the server checks them (book_public / booking_slot_ok).
// Plain "YYYY-MM-DD" days and "HH:MM" times in the company's local time, so it can be tested on its own.
import { addDays, fromISO } from "@/lib/calendarMath";

const toMin = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
export const STEP = 30; // a start time every half hour

// cfg: { days, start, end, notice_h, ahead_d, buffer_m, per_day, today, now } (from booking_page)
// busy: [{ day, start, end }] (start null = a job with no time, which still counts toward per_day)
export function slotsFor(cfg, day, busy, minutes) {
  const dow = fromISO(day).getDay();
  if (!(cfg.days || []).includes(dow)) return [];
  if (day < cfg.today || day > addDays(cfg.today, cfg.ahead_d)) return [];
  const that = (busy || []).filter((b) => b.day === day);
  if (that.length >= (cfg.per_day || 6)) return [];
  // the soonest anyone can book: now + notice, in minutes from the start of `day`
  const daysAway = Math.round((fromISO(day) - fromISO(cfg.today)) / 86400000);
  const earliest = toMin(cfg.now) + (cfg.notice_h || 0) * 60 - daysAway * 1440;
  const buf = cfg.buffer_m || 0;
  const out = [];
  for (let t = toMin(cfg.start); t + minutes <= toMin(cfg.end); t += STEP) {
    if (t < earliest) continue;
    const clash = that.some((b) => b.start && t < toMin(b.end) + buf && t + minutes + buf > toMin(b.start));
    if (!clash) out.push(fromMin(t));
  }
  return out;
}

// the days to show (today .. today + ahead), each with whether it has any time left
export function daysFor(cfg, busy, minutes) {
  const out = [];
  for (let i = 0; i <= (cfg.ahead_d || 30); i++) {
    const d = addDays(cfg.today, i);
    out.push({ day: d, open: slotsFor(cfg, d, busy, minutes).length > 0 });
  }
  return out;
}

export const clock = (t) => { const m = toMin(t); const h = Math.floor(m / 60); return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
export const TIMINGS = [["asap", "ASAP"], ["this_week", "This week"], ["few_weeks", "Next few weeks"], ["prices", "Just getting prices"]];
export const slugify = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
