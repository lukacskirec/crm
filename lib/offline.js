// Offline mode: keeps working with weak or no signal.
//
// 1. A saved copy (the "pack") of what the crew needs this week: jobs from yesterday to 7 days out, their clients
//    and properties, the team, checklists, crew settings, and (office roles) open quotes and service plans.
//    Saved in IndexedDB on this phone, refreshed every time the app opens with signal.
// 2. An outbox: things done with no signal (start / finish a job, checklist ticks, photos, notes, sign-off,
//    paid on site, new clients) are saved here in order and sent automatically when signal comes back. Every
//    item has an id made on the phone, so sending it twice can never make a duplicate. Time clock taps keep
//    their own queue (lib/timeclock.js), and they're sent and counted with these.
// Only what this person can already see is saved (the same database rules decide), and signing out wipes it.
import { supabase, signOutHere } from "@/lib/supabase";
import { forgetOfflineLock } from "@/lib/applock";
import { readQueue as clockQueue, flushQueue as flushClock, CLOCK_EVENT } from "@/lib/timeclock";
import { shrink } from "@/lib/photos";

export const OUTBOX_EVENT = "crewly:outbox"; // the outbox changed (detail: { synced, failed } after a sync)
export const NET_EVENT = "crewly:net"; // went offline / back online
export const PACK_EVENT = "crewly:pack"; // a fresh saved copy is ready

const DB_NAME = "crewly-offline";
const MEDIA = "quote-media";

// ---------------- network ----------------
let weak = false; // the phone says it's online but requests keep failing (one bar, dead zone)
export const isNetError = (e) => !!e && (
  /Failed to fetch|NetworkError|Load failed|network|timeout|timed out|ERR_INTERNET|ERR_NETWORK|fetch failed|AbortError/i.test(`${e.message || e}`)
  || (typeof navigator !== "undefined" && navigator.onLine === false)
);
export function isOffline() {
  return (typeof navigator !== "undefined" && navigator.onLine === false) || weak;
}
const emit = (name, detail) => { try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* server */ } };
export function markNet(ok) {
  const was = isOffline();
  weak = !ok;
  if (was !== isOffline()) emit(NET_EVENT, { offline: isOffline() });
}

// ---------------- IndexedDB (tiny helper, no package) ----------------
let dbp = null;
function db() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("No storage on this browser"));
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv");
        if (!d.objectStoreNames.contains("outbox")) d.createObjectStore("outbox", { keyPath: "id" });
        if (!d.objectStoreNames.contains("blobs")) d.createObjectStore("blobs");
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { dbp = null; reject(r.error); };
    });
  }
  return dbp;
}
async function run(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const req = fn(s);
    if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
export const kvGet = (k) => run("kv", "readonly", (s) => s.get(k)).catch(() => undefined);
export const kvSet = (k, v) => run("kv", "readwrite", (s) => s.put(v, k));
const blobGet = (k) => run("blobs", "readonly", (s) => s.get(k)).catch(() => undefined);
const blobSet = (k, v) => run("blobs", "readwrite", (s) => s.put(v, k));
const blobDel = (k) => run("blobs", "readwrite", (s) => s.delete(k)).catch(() => {});

export const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID()
  : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 0x3) | 0x8).toString(16); }));

const day = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const addDays = (n) => day(new Date(Date.now() + n * 86400000));

// ---------------- the saved copy ----------------
const packKey = (userId) => `pack:${userId}`;
export async function readPack(account) {
  if (!account || !account.user) return null;
  const p = await kvGet(packKey(account.user.id));
  return p && p.companyId === (account.company && account.company.id) ? p : null;
}

const quiet = async (q) => { try { const { data, error } = await q; return error ? null : data; } catch { return null; } };

// Download this week's work for offline. Returns the pack, or null with no signal.
export async function warmPack(account) {
  if (!supabase || !account || account.mode !== "cloud" || !account.user || !account.company) return null;
  const me = account.user.id;
  const role = (account.profile && account.profile.role) || "owner";
  const crew = role === "crew" || !!account.crewPreview;
  const from = addDays(-1);
  const to = addDays(7);
  const jobsRes = await supabase.from("jobs").select("*")
    .lte("scheduled_on", to).gte("scheduled_on", addDays(-30)).neq("status", "cancelled")
    .order("scheduled_on").order("start_time", { nullsFirst: false });
  if (jobsRes.error) { if (isNetError(jobsRes.error)) markNet(false); return null; }
  markNet(true);
  let jobs = (jobsRes.data || []).filter((j) => (j.end_on || j.scheduled_on) >= from);
  if (crew) jobs = jobs.filter((j) => (j.crew_ids || []).includes(account.crewPreview ? account.crewPreview.id : me));
  const cids = [...new Set(jobs.map((j) => j.customer_id).filter(Boolean))];
  const pids = [...new Set(jobs.map((j) => j.property_id).filter(Boolean))];
  const jids = jobs.map((j) => j.id);
  const [customers, properties, team, settings, field, quotes, plans] = await Promise.all([
    cids.length ? quiet(supabase.from("customers").select("*").in("id", cids)) : [],
    cids.length || pids.length ? quiet(supabase.from("properties").select("*").in("customer_id", cids.length ? cids : pids)) : [],
    quiet(supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id)),
    quiet(supabase.from("company_settings").select("field, crew").eq("company_id", account.company.id).maybeSingle()),
    jids.length ? quiet(supabase.from("job_field_notes").select("*").in("job_id", jids).order("happened_at")) : [],
    !crew && cids.length ? quiet(supabase.from("quotes").select("*").in("customer_id", cids).in("status", ["draft", "sent"]).limit(300)) : [],
    !crew && cids.length ? quiet(supabase.from("service_plans").select("*").in("customer_id", cids)) : [],
  ]);
  const pack = {
    v: 1, savedAt: Date.now(), userId: me, companyId: account.company.id, role, from, to,
    jobs, customers: customers || [], properties: properties || [], team: team || [],
    checklists: settings && settings.field && Array.isArray(settings.field.checklists) ? settings.field.checklists : null,
    crewPerms: (settings && settings.crew) || null,
    fieldNotes: field || [], quotes: quotes || [], plans: plans || [],
  };
  await kvSet(packKey(me), pack).catch(() => {});
  emit(PACK_EVENT, { savedAt: pack.savedAt });
  precachePages(pack, crew);
  return pack;
}

// Ask the service worker to save the pages for these jobs and clients, so they open offline.
function precachePages(pack, crew) {
  try {
    if (!navigator.serviceWorker) return;
    const urls = ["/today", "/dashboard", "/hours", "/customers", ...(crew ? [] : ["/schedule", "/jobs"]),
      ...pack.jobs.map((j) => `/jobs/${j.id}`), ...pack.customers.map((c) => `/customers/${c.id}`)];
    // the active worker, even on the very first visit before it controls this page
    navigator.serviceWorker.ready.then((reg) => reg.active && reg.active.postMessage({ type: "precache", urls: [...new Set(urls)].slice(0, 100) })).catch(() => {});
  } catch { /* no service worker */ }
}

// Run a load; with no signal, fall back to the saved copy. -> { data, offline, savedAt }
export async function withFallback(account, online, offline) {
  if (!isOffline()) {
    try {
      const data = await online();
      markNet(true);
      return { data, offline: false };
    } catch (e) {
      if (!isNetError(e)) throw e;
      markNet(false);
    }
  }
  const pack = await readPack(account);
  return { data: pack ? offline(pack) : null, offline: true, savedAt: pack ? pack.savedAt : null };
}
// supabase result -> data, or throw (so withFallback can tell "no signal" from a real problem)
export const must = (res) => { if (res && res.error) throw res.error; return res ? res.data : null; };

// ---------------- the outbox ----------------
let seq = 0;
async function all() { return ((await run("outbox", "readonly", (s) => s.getAll()).catch(() => [])) || []).sort((a, b) => a.seq - b.seq); }
export async function listOutbox() { return all(); }
export async function outboxCount() {
  const items = await all();
  return { waiting: items.filter((i) => i.status !== "failed").length + clockQueue().length, failed: items.filter((i) => i.status === "failed").length };
}

const LABELS = {
  job_start: (p) => `Started ${p.name || "a job"}`,
  job_done: (p) => `Marked ${p.name || "a job"} done`,
  check: (p) => `${p.done ? "Ticked" : "Unticked"} "${p.item}"${p.name ? ` on ${p.name}` : ""}`,
  photo: (p) => `${p.kind ? p.kind[0].toUpperCase() + p.kind.slice(1) : "A"} photo${p.name ? ` for ${p.name}` : ""}`,
  field: (p) => (p.kind === "signature" ? `Sign-off from ${p.signer_name || "the client"}` : p.kind === "payment" ? `Paid on site: $${Number(p.amount || 0).toFixed(2)} ${p.method}` : `Note${p.name ? ` on ${p.name}` : ""}`),
  client: (p) => `New client: ${p.name}`,
};

function makeItem(account, type, payload) {
  return {
    id: newId(), seq: 0, type, payload, status: "waiting", tries: 0, error: "",
    at: new Date().toISOString(), userId: account.user.id, companyId: account.company.id,
    userName: (account.profile && account.profile.full_name) || "",
    label: (LABELS[type] || (() => "Change"))(payload), jobId: payload.job || null,
  };
}
async function save(item, blob) {
  const items = await all();
  seq = Math.max(seq, ...items.map((i) => i.seq || 0)) + 1;
  if (blob) await blobSet(item.id, blob);
  const { blob: _b, ...plain } = item;
  await run("outbox", "readwrite", (s) => s.put({ ...plain, seq }));
  emit(OUTBOX_EVENT, {});
  return item;
}
const hasWaiting = async () => (await all()).some((i) => i.status !== "failed") || clockQueue().length > 0;

// Save something to send later. `payload` must be plain data (a photo comes in as `file`).
export async function enqueue(account, type, payload, { file } = {}) {
  const item = await save(makeItem(account, type, payload), file ? await shrink(file) : null);
  if (!isOffline()) setTimeout(() => flushOutbox(), 50);
  return item;
}

// Do it now if there's signal; otherwise (or if signal drops mid-way) keep it on the phone and send it later.
// Anything already waiting goes first, so changes always arrive in the order they were made.
// -> { ok, queued, data, id, error }
export async function sendOrSave(account, type, payload, { file } = {}) {
  const item = makeItem(account, type, payload);
  const blob = file ? await shrink(file) : null;
  if (!isOffline() && !(await hasWaiting())) {
    try {
      const data = await SEND[type](payload, { ...item, blob });
      markNet(true);
      return { ok: true, data, id: item.id };
    } catch (e) {
      if (!isNetError(e)) return { ok: false, error: (e && e.message) || "Couldn't save that." };
      markNet(false);
    }
  }
  await save(item, blob);
  if (!isOffline()) setTimeout(() => flushOutbox(), 50);
  return { ok: true, queued: true, id: item.id };
}

const dup = (e) => !!e && (e.code === "23505" || /duplicate key/i.test(e.message || ""));
const fail = (e) => { throw e; };

// How each kind of change is sent. Each one is safe to send twice.
const SEND = {
  job_start: async (p) => { const { error } = await supabase.rpc("start_job", { p_job: p.job }); if (error && !/own jobs/.test(error.message || "")) fail(error); if (error) fail(new Error("This job was finished, cancelled or moved off you before it synced.")); },
  job_done: async (p) => { const { error } = await supabase.rpc("mark_job_done", { p_job: p.job }); if (error) fail(error); },
  check: async (p) => { const { data, error } = await supabase.rpc("tick_job_check", { p_job: p.job, p_item: p.item, p_done: p.done }); if (error) fail(error); return data; },
  photo: async (p, item) => {
    const blob = item.blob || (await blobGet(item.id));
    if (!blob) fail(new Error("The photo is no longer on this phone."));
    const path = `${item.companyId}/jobs/${p.job}/${item.id}.jpg`; // same name every try: "already there" = done
    const up = await supabase.storage.from(MEDIA).upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (up.error && !/already exists|Duplicate|409/i.test(`${up.error.message || ""} ${up.error.statusCode || ""} ${up.error.error || ""}`)) fail(up.error);
    const { error } = await supabase.from("job_photos").insert({
      id: item.id, company_id: item.companyId, job_id: p.job, path, kind: p.kind || "after", taken_by: item.userId, taken_by_name: item.userName, created_at: item.at,
    });
    if (error && !dup(error)) fail(error);
    return { path };
  },
  field: async (p, item) => {
    const { error } = await supabase.from("job_field_notes").insert({
      id: item.id, company_id: item.companyId, job_id: p.job, kind: p.kind, body: p.body || "", amount: p.kind === "payment" ? Number(p.amount) || 0 : null,
      method: p.method || "", signer_name: p.signer_name || "", signature: p.signature || "", by_user: item.userId, by_name: item.userName, happened_at: item.at,
    });
    if (error && !dup(error)) fail(/job_field_notes|schema cache|does not exist/i.test(error.message || "") ? new Error("Notes, sign-offs and paid on site need database update 056.") : error);
  },
  client: async (p, item) => {
    const row = { id: item.id, company_id: item.companyId, created_by: item.userId, name: p.name, phone: p.phone || "", email: p.email || "", address: p.address || "", notes: p.notes || "", created_at: item.at };
    const { error } = await supabase.from("customers").insert(row);
    if (error && !dup(error)) fail(error);
  },
};

let flushing = null;
let lastSync = 0;
// Send everything waiting, oldest first. Stops at the first "no signal"; a real problem (job deleted, no
// permission) is kept in "Couldn't sync" with the reason, and the rest carry on.
export function flushOutbox() {
  if (flushing) return flushing;
  flushing = (async () => {
    let synced = 0;
    let failed = 0;
    let stopped = false;
    try {
      if (!supabase) return { synced, failed };
      const before = clockQueue().length;
      const c = await flushClock().catch(() => ({ sent: 0, failed: [] }));
      synced += c.sent || 0;
      failed += (c.failed || []).length;
      if (clockQueue().length && clockQueue().length === before && before) stopped = true;
      const { data } = await supabase.auth.getSession().catch(() => ({ data: {} }));
      const me = data && data.session ? data.session.user.id : null;
      if (!stopped) {
        for (const item of await all()) {
          if (item.status === "failed") continue;
          if (me && item.userId !== me) continue; // someone else's, from before they signed out
          const send = SEND[item.type];
          try {
            if (!send) throw new Error("Unknown change");
            await send(item.payload, item);
            await run("outbox", "readwrite", (s) => s.delete(item.id));
            if (item.type === "photo") await blobDel(item.id);
            synced++;
            markNet(true);
          } catch (e) {
            if (isNetError(e)) { markNet(false); stopped = true; break; }
            failed++;
            await run("outbox", "readwrite", (s) => s.put({ ...item, status: "failed", tries: item.tries + 1, error: (e && e.message) || "Couldn't sync" }));
          }
        }
      }
    } finally {
      flushing = null;
    }
    if (synced || failed) { lastSync = Date.now(); emit(OUTBOX_EVENT, { synced, failed, stopped }); }
    return { synced, failed, stopped };
  })();
  return flushing;
}
export const lastSyncedAt = () => lastSync;

export async function retryItem(id) {
  const items = await all();
  const it = items.find((i) => i.id === id);
  if (!it) return;
  await run("outbox", "readwrite", (s) => s.put({ ...it, status: "waiting", error: "" }));
  emit(OUTBOX_EVENT, {});
  return flushOutbox();
}
export async function discardItem(id) {
  await run("outbox", "readwrite", (s) => s.delete(id)).catch(() => {});
  await blobDel(id);
  emit(OUTBOX_EVENT, {});
}

// A photo still on the phone, to show it before it uploads
export async function pendingPhotoUrl(id) {
  const b = await blobGet(id);
  return b ? URL.createObjectURL(b) : "";
}

// Show waiting changes on the jobs as if they'd already happened, so the screen matches what the crew did.
export function applyPending(jobs, items) {
  const by = {};
  for (const it of items || []) if (it.jobId && it.status !== "failed") (by[it.jobId] = by[it.jobId] || []).push(it);
  return (jobs || []).map((j) => {
    const mine = by[j.id];
    if (!mine) return j;
    const out = { ...j, checklist_done: { ...(j.checklist_done || {}) }, pending: mine.length };
    for (const it of mine) {
      const p = it.payload;
      if (it.type === "job_start" && out.status !== "done") out.status = "in_progress";
      else if (it.type === "job_done") out.status = "done";
      else if (it.type === "check") { if (p.done) out.checklist_done[p.item] = { by: it.userName || "You", at: it.at, pending: true }; else delete out.checklist_done[p.item]; }
    }
    return out;
  });
}

// Sign out: wipe the saved copy and outbox (the app warns first if anything hasn't synced).
export async function forgetOffline() {
  try { await run("outbox", "readwrite", (s) => s.clear()); } catch { /* none */ }
  try { await run("blobs", "readwrite", (s) => s.clear()); } catch { /* none */ }
  try { await run("kv", "readwrite", (s) => s.clear()); } catch { /* none */ }
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("clock_entries_v1:")) localStorage.removeItem(k);
    for (const k of ["clock_queue_v1", "crewly_account_v1", "lock_pw_v1", "lock_cred_v1"]) localStorage.removeItem(k);
  } catch { /* private mode */ }
  try { const sw = navigator.serviceWorker && navigator.serviceWorker.controller; if (sw) sw.postMessage({ type: "forget" }); } catch { /* none */ }
  emit(OUTBOX_EVENT, {});
}

// Every "Sign out" button: warn if anything hasn't synced, then wipe this phone's offline copy and sign out
// (works with no signal). -> false if they chose to stay signed in.
export async function signOutSafely() {
  const c = await outboxCount().catch(() => ({ waiting: 0, failed: 0 }));
  const left = c.waiting + c.failed;
  if (left && !window.confirm(`${left} change${left === 1 ? " hasn't" : "s haven't"} synced yet${isOffline() ? " (no signal)" : ""}. If you sign out now ${left === 1 ? "it" : "they"} will be lost. Sign out anyway?`)) return false;
  await forgetOffline();
  forgetOfflineLock();
  await signOutHere();
  return true;
}

export { CLOCK_EVENT };
