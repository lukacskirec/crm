// Time clock on the phone: clock in/out, breaks, which job the time is on. Taps are saved on the phone first
// and sent to Supabase (clock_event, database update 039) as soon as there's signal, so a dead zone at a
// job site never loses time. Each tap carries its own id, so sending one twice only counts once.
import { supabase } from "@/lib/supabase";
import { announcePunch } from "@/lib/crewLocation";
import { withDefaults } from "@/lib/payrollMath";

const QKEY = "clock_queue_v1";
const SKEY = "clock_settings_v1";
export const CLOCK_EVENT = "crewly:clock";

const missing039 = (e) => !!e && (e.code === "PGRST202" || e.code === "42883" || e.code === "42P01" || /clock_event|clock_settings|time_entries|schema cache|does not exist/i.test(e.message || ""));
const offline = (e) => !!e && (/Failed to fetch|NetworkError|Load failed|network|timeout|fetch/i.test(e.message || "") || (typeof navigator !== "undefined" && navigator.onLine === false));

export function readQueue() { try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch { return []; } }
function writeQueue(q) { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch { /* private mode */ } }
const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const notify = () => { try { window.dispatchEvent(new CustomEvent(CLOCK_EVENT)); } catch { /* server */ } };

// { ready: false } until 039 is run; then { ready: true, gps, near_m, show_pay, tz }
export async function loadClockSettings() {
  if (!supabase) return { ready: false };
  const { data, error } = await supabase.rpc("clock_settings");
  if (error) {
    if (missing039(error)) return { ready: false };
    try { const c = JSON.parse(localStorage.getItem(SKEY) || "null"); if (c) return { ...c, ready: true, cached: true }; } catch { /* ignore */ }
    return { ready: false, error: error.message };
  }
  const s = { ...withDefaults(data), ...(data || {}) };
  try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch { /* ignore */ }
  return { ...s, ready: true };
}

export async function myEntries(userId, sinceMs = 40 * 3600000) {
  const since = new Date(Date.now() - sinceMs).toISOString();
  const { data, error } = await supabase.from("time_entries").select("id, kind, job_id, started_at, ended_at")
    .eq("user_id", userId).or(`started_at.gte.${since},ended_at.is.null`).order("started_at");
  return { data: data || [], error };
}

// the phone's position, if the person allows it (never blocks the clock for more than a few seconds)
export function where(timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => { if (!done) { done = true; clearTimeout(t); resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); } },
      () => { if (!done) { done = true; clearTimeout(t); resolve(null); } },
      { enableHighAccuracy: true, maximumAge: 60000, timeout: timeoutMs },
    );
  });
}

const PUNCH = { in: "in", break: "lunch_start", resume: "lunch_end", out: "out" };

async function send(ev) {
  const { data, error } = await supabase.rpc("clock_event", {
    p_kind: ev.kind, p_at: ev.at, p_job: ev.job || null, p_lat: ev.lat ?? null, p_lng: ev.lng ?? null, p_acc: ev.acc ?? null, p_client_id: ev.id,
  });
  return { data, error };
}

// kind: in | job | break | resume | out. Returns { ok, queued, error }.
export async function clock(kind, { job = null, pos = null } = {}) {
  const ev = { id: uid(), kind, at: new Date().toISOString(), job, ...(pos || {}) };
  const q = readQueue();
  if (q.length) { writeQueue([...q, ev]); notify(); flushQueue(); return { ok: true, queued: true }; }  // keep the order
  const { error } = await send(ev);
  if (error && offline(error)) { writeQueue([...readQueue(), ev]); notify(); return { ok: true, queued: true }; }
  if (error) return { ok: false, error: missing039(error) ? "The time clock needs database update 039." : error.message };
  if (PUNCH[kind]) announcePunch(PUNCH[kind]);
  notify();
  return { ok: true };
}

let flushing = false;
// send whatever was saved while offline; a tap the server refuses (e.g. a locked day) is dropped and reported
export async function flushQueue() {
  if (flushing || !supabase) return { sent: 0, failed: [] };
  flushing = true;
  let sent = 0;
  const failed = [];
  try {
    for (;;) {
      const q = readQueue();
      if (!q.length) break;
      const ev = q[0];
      const { error } = await send(ev);
      if (error && offline(error)) break;
      writeQueue(readQueue().filter((x) => x.id !== ev.id));
      if (error) failed.push({ ...ev, error: error.message }); else { sent++; if (PUNCH[ev.kind]) announcePunch(PUNCH[ev.kind]); }
    }
  } finally { flushing = false; }
  if (sent || failed.length) notify();
  return { sent, failed };
}

// Show taps still waiting to send as if they'd happened, so the screen matches what the person did.
export function applyQueue(entries, queue) {
  let list = entries.map((e) => ({ ...e }));
  const openOf = () => list.find((e) => !e.ended_at);
  for (const ev of queue) {
    const o = openOf();
    const close = () => { if (o) o.ended_at = ev.at < o.started_at ? o.started_at : ev.at; };
    const add = (kind, job) => list.push({ id: `q-${ev.id}-${kind}`, kind, job_id: job || null, started_at: ev.at, ended_at: null, pending: true });
    if (ev.kind === "in") { if (!o) add("work", ev.job); else if (o.kind === "break") { close(); add("work", lastJob(list)); } }
    else if (!o) continue;
    else if (ev.kind === "job") { if (!(o.kind === "work" && o.job_id === (ev.job || null))) { close(); add("work", ev.job); } }
    else if (ev.kind === "break") { if (o.kind === "work") { close(); add("break"); } }
    else if (ev.kind === "resume") { if (o.kind === "break") { close(); add("work", ev.job || lastJob(list)); } }
    else if (ev.kind === "out") close();
  }
  return list;
}
const lastJob = (list) => { const w = list.filter((e) => e.kind === "work").sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0]; return w ? w.job_id : null; };
