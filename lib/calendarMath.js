import { jobInterval, intervalsOverlap } from "@/lib/when";
// Calendar maths with plain "YYYY-MM-DD" dates (no time zones), so it can be tested on its own.
const pad = (n) => String(n).padStart(2, "0");
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = fromISO(s); d.setDate(d.getDate() + n); return toISO(d); };
export const diffDays = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000); // b - a
export const startOfWeek = (s) => addDays(s, -fromISO(s).getDay()); // Sunday
export const startOfMonth = (s) => `${String(s).slice(0, 7)}-01`;

// the 6×7 (or 5×7) grid of days for a month view
export function monthWeeks(s) {
  const first = startOfMonth(s);
  const month = first.slice(0, 7);
  const weeks = [];
  for (let w = startOfWeek(first); weeks.length < 6; w = addDays(w, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
    if (addDays(w, 7).slice(0, 7) > month) break;
  }
  return weeks;
}

// a job's first and last day (old jobs with no end date are one day)
export function span(j) {
  const start = j.scheduled_on;
  const end = j.end_on && j.end_on >= start ? j.end_on : start;
  return { start, end, days: diffDays(start, end) + 1 };
}
export const overlaps = (a1, a2, b1, b2) => a1 <= b2 && b1 <= a2;

// Bars for one week row: each job that touches the week gets a column, a width and a lane (row) so
// multi-day bars never overlap. Longer, earlier jobs go first.
export function layoutWeek(days, jobs) {
  const w0 = days[0];
  const w6 = days[days.length - 1];
  const inWeek = jobs.filter((j) => j.scheduled_on && overlaps(span(j).start, span(j).end, w0, w6))
    .map((j) => { const s = span(j); return { job: j, s }; })
    .sort((a, b) => (a.s.start < b.s.start ? -1 : a.s.start > b.s.start ? 1 : b.s.days - a.s.days) || String(a.job.start_time || "").localeCompare(String(b.job.start_time || "")));
  const lanes = []; // lanes[i] = last column used
  return inWeek.map(({ job, s }) => {
    const col = Math.max(0, diffDays(w0, s.start));
    const last = Math.min(days.length - 1, diffDays(w0, s.end));
    let lane = lanes.findIndex((end) => end < col);
    if (lane === -1) { lane = lanes.length; lanes.push(last); } else lanes[lane] = last;
    return { job, col, span: last - col + 1, lane, contLeft: s.start < w0, contRight: s.end > w6 };
  });
}

// moving keeps the length; stretching changes only the end
export function moved(j, newStart) {
  const s = span(j);
  return { scheduled_on: newStart, end_on: s.days > 1 ? addDays(newStart, s.days - 1) : null };
}
export function stretched(j, newEnd) {
  const end = newEnd < j.scheduled_on ? j.scheduled_on : newEnd;
  return { end_on: end === j.scheduled_on ? null : end };
}

// other jobs that already have one of this job's crew on any of the new days
export function crewClashes(jobs, j, start, end) {
  const crew = j.crew_ids || [];
  if (!crew.length) return [];
  return jobs.filter((o) => o.id !== j.id && o.scheduled_on && o.status !== "cancelled" && o.status !== "done"
    && (o.crew_ids || []).some((c) => crew.includes(c)) && overlaps(start, end, span(o).start, span(o).end)
    // same days: only a clash if the times overlap too (using each job's end date and end time)
    && intervalsOverlap(jobInterval({ ...j, scheduled_on: start, end_on: end }), jobInterval(o)));
}
