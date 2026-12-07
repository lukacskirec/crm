// Booking confirmations: filling in the message and knowing when one is out of date. No database here,
// so it can be tested on its own.

export const DEFAULT_CONFIRM = {
  text: "Hi {first}, this is {company} confirming your {service} {when} at {address}. Reply to this message if you need to change anything. Thanks!",
  subject: "Your {service} is booked – {date}",
};

export const PLACEHOLDERS = [
  { key: "{first}", label: "First name" },
  { key: "{name}", label: "Full name" },
  { key: "{company}", label: "Company" },
  { key: "{service}", label: "Service" },
  { key: "{when}", label: "Day, date & time" },
  { key: "{date}", label: "Short date" },
  { key: "{time}", label: "Time" },
  { key: "{address}", label: "Address" },
];

const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const longDay = (s) => parse(s).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });
const shortDay = (s) => parse(s).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
export function clock(t) {
  if (!t) return "";
  const [h, m] = String(t).split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  const hh = h % 12 || 12;
  return `${hh}:${String(m || 0).padStart(2, "0")} ${ap}`;
}
const multi = (j) => !!(j.end_on && j.scheduled_on && j.end_on > j.scheduled_on);

// "on Tuesday, December 8 at 9:00 AM" · "from Tuesday, December 8 to Thursday, December 10, starting at 9:00 AM"
// · "on Tuesday, December 8, arriving between 8 and 10 AM" · "on Tuesday, December 8"
export function whenText(j, window = "") {
  if (!j || !j.scheduled_on) return "";
  const days = multi(j) ? `from ${longDay(j.scheduled_on)} to ${longDay(j.end_on)}` : `on ${longDay(j.scheduled_on)}`;
  if (j.start_time) return multi(j) ? `${days}, starting at ${clock(j.start_time)}` : `${days} at ${clock(j.start_time)}`;
  if (String(window || "").trim()) return `${days}, arriving between ${String(window).trim()}`;
  return days;
}
export function shortDate(j) {
  if (!j || !j.scheduled_on) return "";
  if (!multi(j)) return shortDay(j.scheduled_on);
  const a = parse(j.scheduled_on);
  const b = parse(j.end_on);
  return a.getMonth() === b.getMonth() ? `${shortDay(j.scheduled_on)}–${b.getDate()}` : `${shortDay(j.scheduled_on)} – ${shortDay(j.end_on)}`;
}

// service keys → words for a sentence ("your window cleaning"); falls back to "appointment"
export function serviceWords(label) {
  const s = String(label || "").trim();
  if (!s) return "appointment";
  return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s; // keeps "HVAC tune-up" as is
}

export function fillConfirm(tpl, { job, client, company, service, window }) {
  const name = String((client && client.name) || (job && job.customer_name) || "").trim();
  const first = name.split(/\s+/)[0] || "there";
  const map = {
    "{first}": first,
    "{name}": name || "there",
    "{company}": (company && company.name) || "us",
    "{service}": serviceWords(service),
    "{when}": whenText(job, window),
    "{date}": shortDate(job),
    "{time}": job && job.start_time ? clock(job.start_time) : String(window || "").trim(),
    "{address}": (job && job.address) || (client && client.address) || "your property",
  };
  return String(tpl || "").replace(/\{(first|name|company|service|when|date|time|address)\}/g, (m) => map[m])
    .replace(/ {2,}/g, " ").replace(/ ([,.!?])/g, "$1");
}

// the template for this job's service, or the company default, or ours
export function pickTemplate(confirm, serviceKey) {
  const c = confirm || {};
  const per = (c.services || {})[serviceKey] || {};
  return {
    text: (per.text || "").trim() || (c.text || "").trim() || DEFAULT_CONFIRM.text,
    subject: (per.subject || "").trim() || (c.subject || "").trim() || DEFAULT_CONFIRM.subject,
  };
}

// must match public.job_confirm_key() in 034_job_confirmations.sql
const timeKey = (t) => { if (!t) return ""; const [h, m, s] = String(t).split(":"); return `${h.padStart(2, "0")}:${(m || "00").padStart(2, "0")}:${(s || "00").padStart(2, "0")}`; };
export const confirmKey = (j) => `${j.scheduled_on || ""}|${timeKey(j.start_time)}|${j.end_on || ""}`;

// "none" | "confirmed" | "stale" (sent, but the job has moved since)
export function confirmState(j) {
  if (!j || !j.confirmation_sent_at) return "none";
  return j.confirmation_for === confirmKey(j) ? "confirmed" : "stale";
}
export function sentLabel(iso) {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-CA", { month: "short", day: "numeric" })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase()}`;
}

// can this person send? owner/manager/rep, or the crew lead when the company allows it
export function canConfirm(role, job, userId, crewAllowed) {
  if (!role || ["owner", "manager", "rep"].includes(role)) return true;
  return !!(crewAllowed && job && (job.crew_ids || [])[0] === userId);
}
