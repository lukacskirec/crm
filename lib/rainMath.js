// Rain delay maths with plain "YYYY-MM-DD" dates, so it can be tested on its own.
import { addDays, fromISO, span, moved, crewClashes } from "@/lib/calendarMath";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const shortDay = (s) => { if (!s) return ""; const d = fromISO(s); return `${WD[d.getDay()]} ${MO[d.getMonth()]} ${d.getDate()}`; };
export const clock12 = (t) => {
  if (!t) return "";
  const [h, m] = String(t).split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
const DONE = ["done", "cancelled"];
const active = (j) => j.scheduled_on && !DONE.includes(j.status);

// days off from Settings → Calendar (0 = Sunday). No setting yet: Sunday.
export const offDaysOf = (cal) => (cal && Array.isArray(cal.offDays) ? cal.offDays.filter((n) => n >= 0 && n <= 6) : [0]);

// the next day after `d` that isn't a day off
export function nextWorkDay(d, offDays = [0]) {
  const off = new Set(offDays);
  for (let i = 1; i <= 7; i++) {
    const x = addDays(d, i);
    if (!off.has(fromISO(x).getDay())) return x;
  }
  return addDays(d, 1); // every day ticked off: just the next day
}

// jobs that can be moved for a rain day: they start that day and aren't finished
export const jobsOn = (jobs, day) => jobs.filter((j) => active(j) && j.scheduled_on === day);
// jobs that started earlier and run through that day (shown, but left alone)
export const runningThrough = (jobs, day) => jobs.filter((j) => active(j) && j.scheduled_on < day && span(j).end >= day);

// would these two jobs need the same people? Unknown crew on either side counts, so nothing double-books.
const sameCrew = (a, b) => {
  const ca = a.crew_ids || [];
  const cb = b.crew_ids || [];
  if (!ca.length || !cb.length) return true;
  return ca.some((c) => cb.includes(c));
};

// Plan the moves.
//  mode "push": the picked jobs go to the next work day; jobs already there that need the same crew get
//               bumped to the work day after, and so on down the line until a day has room.
//  mode "one":  the picked jobs all go to `to`, keeping their times.
//  mode "none": the picked jobs come off the calendar (To book).
// Returns { moves: [{ job, patch, to, bumped }], clashes: { [jobId]: [job] } }
export function planRain({ jobs, day, picked, mode, to, offDays = [0] }) {
  const pickedJobs = jobsOn(jobs, day).filter((j) => picked.has(j.id));
  const moves = [];
  if (mode === "none") {
    for (const j of pickedJobs) moves.push({ job: j, to: null, bumped: false, patch: { scheduled_on: null, end_on: null, start_time: j.start_time || null, end_time: j.end_time || null, status: "unscheduled" } });
    return { moves, clashes: {} };
  }
  if (mode === "one") {
    if (!to) return { moves, clashes: {} };
    for (const j of pickedJobs) moves.push({ job: j, to, bumped: false, patch: keep(j, to) });
    return { moves, clashes: clashesAfter(jobs, moves) };
  }
  // push forward
  const taken = new Set(pickedJobs.map((j) => j.id));
  let incoming = pickedJobs.map((j) => ({ job: j, bumped: false }));
  let target = nextWorkDay(day, offDays);
  for (let guard = 0; incoming.length && guard < 120; guard++) {
    for (const it of incoming) moves.push({ job: it.job, to: target, bumped: it.bumped, patch: keep(it.job, target) });
    const residents = jobs.filter((r) => active(r) && r.scheduled_on === target && !taken.has(r.id));
    const bump = residents.filter((r) => incoming.some((it) => sameCrew(it.job, r)));
    bump.forEach((r) => taken.add(r.id));
    incoming = bump.map((r) => ({ job: r, bumped: true }));
    target = nextWorkDay(target, offDays);
  }
  return { moves, clashes: clashesAfter(jobs, moves) };
}

const keep = (j, to) => ({ ...moved(j, to), start_time: j.start_time || null, end_time: j.end_time || null });

// the existing crew clash check, run on the calendar as it will look after the moves
function clashesAfter(jobs, moves) {
  const byId = Object.fromEntries(moves.map((m) => [m.job.id, m]));
  const after = jobs.map((j) => (byId[j.id] ? { ...j, ...byId[j.id].patch } : j)).filter(active);
  const out = {};
  for (const m of moves) {
    if (!m.to) continue;
    const next = { ...m.job, ...m.patch };
    const s = span(next);
    // jobs that were already on the same day together (and still are) aren't news
    const c = crewClashes(after, next, s.start, s.end).filter((o) => !(byId[o.id] && byId[o.id].job.scheduled_on === m.job.scheduled_on && byId[o.id].to === m.to));
    if (c.length) out[m.job.id] = c;
  }
  return out;
}

// ---------- messages ----------
export const RAIN_TEXT = "Hi {first name}, it's {company name}. Because of rain we're moving your {service} from {old day} to {new day} at {time}. Reply if that doesn't work and we'll find another time. Thanks!";
export const RAIN_TEXT_NONE = "Hi {first name}, it's {company name}. Because of rain we can't make it for your {service} on {old day}. We'll be in touch to rebook. Thanks!";
const CORE = /your \{service\} from \{old day\} to \{new day\}( at \{time\})?/;
const CORE_NONE = /your \{service\} on \{old day\}/;

// one message per client, even when they have two jobs moving
export function groupByClient(moves) {
  const out = [];
  const at = {};
  for (const m of moves) {
    if (!m.job.customer_id) continue;
    const k = m.job.customer_id;
    if (at[k] == null) { at[k] = out.length; out.push({ customer_id: k, name: m.job.customer_name || "", moves: [] }); }
    out[at[k]].moves.push(m);
  }
  return out;
}

const firstName = (n) => (String(n || "").trim().split(/\s+/)[0] || "there");
const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : "job");

// fill the {} fields for one client
export function fillRain(text, { group, client, company, svcLabel }) {
  const ms = group.moves;
  const one = (m) => ({
    service: lower(svcLabel(m.job.service) || "job"),
    old: shortDay(m.job.scheduled_on),
    nu: m.to ? shortDay(m.to) : "",
    time: m.to && m.patch.start_time ? clock12(m.patch.start_time) : "",
  });
  let t = String(text || "");
  if (ms.length > 1) {
    const parts = ms.map(one);
    if (CORE.test(t)) {
      const withTime = CORE.exec(t)[1];
      t = t.replace(CORE, parts.map((p) => `your ${p.service} from ${p.old} to ${p.nu}${withTime && p.time ? ` at ${p.time}` : ""}`).join(", and "));
    } else if (CORE_NONE.test(t)) {
      t = t.replace(CORE_NONE, parts.map((p) => `your ${p.service} on ${p.old}`).join(" and "));
    }
    const join = (k) => [...new Set(parts.map((p) => p[k]).filter(Boolean))].join(" and ");
    t = t.replace(/\{service\}/g, join("service")).replace(/\{old day\}/g, join("old")).replace(/\{new day\}/g, join("nu")).replace(/ at \{time\}/g, () => (join("time") ? ` at ${join("time")}` : "")).replace(/\{time\}/g, join("time"));
  } else if (ms.length === 1) {
    const p = one(ms[0]);
    t = t.replace(/ at \{time\}/g, p.time ? ` at ${p.time}` : "").replace(/\{time\}/g, p.time)
      .replace(/\{service\}/g, p.service).replace(/\{old day\}/g, p.old).replace(/\{new day\}/g, p.nu);
  }
  return t.replace(/\{first name\}/g, firstName((client && client.name) || group.name))
    .replace(/\{company name\}/g, (company && company.name) || "us")
    .replace(/[ \t]+/g, " ").trim();
}

// can we text / email this client about it? (a rain delay is a service message about a booked job)
export function reach(client) {
  if (!client) return { sms: false, email: false, smsWhy: "Client not found", emailWhy: "Client not found" };
  const phone = String(client.phone || "").replace(/\D/g, "").length >= 10;
  const optedOut = client.sms_consent === "no";
  return {
    sms: phone && !optedOut,
    smsWhy: !phone ? "No phone on file" : optedOut ? "Opted out of texts" : "",
    email: !!String(client.email || "").includes("@"),
    emailWhy: String(client.email || "").includes("@") ? "" : "No email on file",
  };
}

// recently delayed for rain (this week): for the little tag on the job
export function rainTag(job, today) {
  const log = Array.isArray(job && job.schedule_log) ? job.schedule_log : [];
  const last = [...log].reverse().find((e) => e && e.kind === "rain");
  if (!last || !last.at) return null;
  const at = String(last.at).slice(0, 10);
  const weekEnd = addDays(at, 6 - fromISO(at).getDay()); // through Saturday of that week
  if (today > weekEnd) return null;
  return { from: last.from && last.from.scheduled_on, bumped: !!last.bumped };
}
