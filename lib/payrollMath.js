// Payroll prep math (pure, no database): pay periods, hours, Ontario-style weekly overtime, gross pay.
// Crewly doesn't calculate tax or deductions; the payroll service does that from these numbers.

export const PERIODS = [
  { key: "weekly", label: "Weekly" },
  { key: "biweekly", label: "Every 2 weeks" },
  { key: "semimonthly", label: "Twice a month (1st–15th, 16th–end)" },
  { key: "monthly", label: "Monthly" },
];

export const PAYROLL_DEFAULTS = {
  period: "biweekly",
  anchor: "2026-01-04",   // a day a pay period starts on (weekly / every 2 weeks)
  week_start: 0,          // overtime work week starts Sunday (0) … Saturday (6)
  ot_after: 44,           // Ontario: overtime after 44 hours in a work week
  ot_mult: 1.5,
  vacation_pct: 4,        // Ontario minimum for under 5 years
  gps: "off",             // off | record | near
  near_m: 300,
  show_pay: false,        // crew can see their own estimated pay in My hours
  remind_hours: 10,
};
export const withDefaults = (p) => ({ ...PAYROLL_DEFAULTS, ...(p || {}) });

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ---------- dates (YYYY-MM-DD strings, no time-zone surprises) ----------
const D = (iso) => new Date(`${iso}T12:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const daysBetween = (a, b) => Math.round((D(b) - D(a)) / 86400000);
const lastOfMonth = (s) => { const d = D(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12))); };
export const weekday = (s) => D(s).getUTCDay();

// the calendar day a moment falls on, in the company's time zone
export function dayIn(ts, tz) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts)); }
  catch { return new Date(ts).toISOString().slice(0, 10); }
}

export function periodFor(day, settings) {
  const s = withDefaults(settings);
  if (s.period === "monthly") return { start: `${day.slice(0, 7)}-01`, end: lastOfMonth(day) };
  if (s.period === "semimonthly") {
    return Number(day.slice(8)) <= 15 ? { start: `${day.slice(0, 7)}-01`, end: `${day.slice(0, 7)}-15` } : { start: `${day.slice(0, 7)}-16`, end: lastOfMonth(day) };
  }
  const len = s.period === "weekly" ? 7 : 14;
  const k = Math.floor(daysBetween(s.anchor, day) / len);
  const start = addDays(s.anchor, k * len);
  return { start, end: addDays(start, len - 1) };
}
export const prevPeriod = (p, settings) => periodFor(addDays(p.start, -1), settings);
export const nextPeriod = (p, settings) => periodFor(addDays(p.end, 1), settings);

export function periodLabel(p) {
  const f = (s, y) => D(s).toLocaleDateString("en-CA", { month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" });
  return `${f(p.start)} – ${f(p.end, true)}`;
}

const weekKey = (day, ws) => addDays(day, -((weekday(day) - ws + 7) % 7));

export const hoursOf = (e, now = Date.now()) => Math.max(0, ((e.ended_at ? new Date(e.ended_at).getTime() : now) - new Date(e.started_at).getTime()) / 3600000);

// rate for a stretch of work: a job-type rate when the job's service matches, else the hourly wage
export function rateFor(rate, job) {
  if (!rate) return 0;
  const jr = rate.job_rates || {};
  const svc = job && job.service ? String(job.service).trim().toLowerCase() : "";
  if (svc) for (const [k, v] of Object.entries(jr)) if (String(k).trim().toLowerCase() === svc && Number(v) > 0) return Number(v);
  return Number(rate.hourly_wage) || 0;
}

// One person, one period. `entries` may include the days around the period (needed to count a work week
// that straddles the period edge); only time on days inside the period is paid here.
export function personPay({ entries, rate, jobs = {}, settings, period, commission = 0, tz, now = Date.now() }) {
  const s = withDefaults(settings);
  const inP = (d) => d >= period.start && d <= period.end;
  const work = entries.filter((e) => e.kind === "work" && e.ended_at).map((e) => ({ ...e, day: dayIn(e.started_at, tz), h: hoursOf(e) }))
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  const salary = rate && rate.pay_type === "salary";
  let reg = 0, ot = 0, regPay = 0, otPay = 0;
  const weeks = {};
  const days = {};
  for (const e of work) {
    const wk = weekKey(e.day, Number(s.week_start) || 0);
    const before = weeks[wk] || 0;
    weeks[wk] = before + e.h;
    const limit = Number(s.ot_after) || 0;
    const otPart = salary || !limit ? 0 : Math.max(0, Math.min(e.h, before + e.h - limit));
    const regPart = e.h - otPart;
    if (!inP(e.day)) continue;
    const r = rateFor(rate, jobs[e.job_id]);
    reg += regPart; ot += otPart;
    regPay += regPart * r; otPay += otPart * r * (Number(s.ot_mult) || 1.5);
    const d = days[e.day] || (days[e.day] = { day: e.day, hours: 0, ot: 0 });
    d.hours += e.h; d.ot += otPart;
  }
  const breaks = entries.filter((e) => e.kind === "break" && e.ended_at && inP(dayIn(e.started_at, tz))).reduce((t, e) => t + hoursOf(e), 0);
  const open = entries.filter((e) => !e.ended_at && dayIn(e.started_at, tz) <= period.end);
  const wages = salary ? r2(Number(rate.salary_per_period) || 0) : r2(regPay);
  const overtime = salary ? 0 : r2(otPay);
  const comm = r2(commission);
  const vacation = r2(((wages + overtime + comm) * (Number(s.vacation_pct) || 0)) / 100);
  const offJob = salary ? 0 : r2(work.filter((e) => inP(e.day) && !e.job_id).reduce((t, e) => t + e.h * rateFor(rate, null), 0));
  return {
    hours: r2(reg + ot), regular: r2(reg), overtime_hours: r2(ot), break_hours: r2(breaks),
    wages, overtime, commission: comm, vacation, total: r2(wages + overtime + comm + vacation),
    off_job_wages: offJob, salary, open: open.length, noRate: !salary && (reg + ot) > 0 && !(rate && Number(rate.hourly_wage) > 0),
    days: Object.values(days).sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({ ...d, hours: r2(d.hours), ot: r2(d.ot) })),
    live: open.length ? r2(open.reduce((t, e) => t + (e.kind === "work" ? hoursOf(e, now) : 0), 0)) : 0,
  };
}

// Where someone is right now, from their latest entries (newest last).
export function clockStatus(entries, now = Date.now()) {
  const list = [...(entries || [])].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  const open = list.find((e) => !e.ended_at) || null;
  if (!open) return { state: "out", open: null, shiftStart: null, workedMs: 0, breakMs: 0 };
  // walk back through stretches that join end-to-start: that's this shift
  let start = open.started_at;
  let workedMs = 0, breakMs = 0;
  const add = (e) => { const ms = (e.ended_at ? new Date(e.ended_at).getTime() : now) - new Date(e.started_at).getTime(); if (e.kind === "work") workedMs += ms; else breakMs += ms; };
  add(open);
  let i = list.indexOf(open) - 1;
  while (i >= 0 && list[i].ended_at && Math.abs(new Date(list[i].ended_at) - new Date(start)) < 60000) {
    add(list[i]); start = list[i].started_at; i--;
  }
  return { state: open.kind === "break" ? "break" : "in", open, shiftStart: start, workedMs: Math.max(0, workedMs), breakMs: Math.max(0, breakMs) };
}

export const hm = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
export const hhmm = (h) => { const m = Math.round((Number(h) || 0) * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
