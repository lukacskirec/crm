// Web push: let this phone/computer get Crewly notifications even when the app is closed.
import { supabase } from "@/lib/supabase";

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const installedApp = () => typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true);

export function pushSupport() {
  if (typeof window === "undefined") return { ok: false, why: "" };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, why: isIOS() && !installedApp() ? "ios-install" : "unsupported" };
  }
  return { ok: true };
}

// which steps to show when notifications are blocked
export function platform() {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (isIOS()) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Edg\//.test(ua)) return "edge";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Chrome\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua)) return "safari";
  return "other";
}

const b64ToBytes = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
};
// a step that must not hang forever (the permission question itself is never timed: people take their time)
function timed(p, ms, what) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error(`${what} took too long`), { code: "timeout" })), ms))]);
}

export async function pushState() {
  const sup = pushSupport();
  if (!sup.ok) return { ...sup, on: false };
  if (Notification.permission === "denied") return { ok: true, on: false, blocked: true };
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  return { ok: true, on: !!sub && Notification.permission === "granted", endpoint: sub ? sub.endpoint : null };
}

// is Crewly set up to send notifications? { keys, delivery, last_ok, last_sent } or { missing: "068" }
export async function pushReady() {
  const { data, error } = await supabase.rpc("push_ready");
  if (error) return /push_ready|schema cache|does not exist/.test(error.message) ? { missing: "068" } : { error: error.message };
  return data || {};
}

// owners / managers: make the keys and switch delivery on (the push-setup function)
export async function setupPush() {
  try {
    const { data, error } = await timed(supabase.functions.invoke("push-setup", { body: {} }), 20000, "Setting up");
    if (error) {
      let j = {};
      try { j = await error.context.json(); } catch { /* not JSON */ }
      console.error("push-setup", error, j);
      return j.error || (/Failed to send|FunctionsFetchError|404/.test(String(error.message || error.name)) ? "The notifications server isn't deployed yet (push-setup)." : error.message);
    }
    return data && data.ok ? null : "Setup didn't finish. Try again.";
  } catch (e) {
    console.error("push-setup", e);
    return e.code === "timeout" ? "Setup is taking too long. Check your connection and try again." : String(e.message || e);
  }
}

// → { ok: true } or { code: 'not-setup' | 'blocked' | 'unsupported' | 'timeout' | 'error', error }
export async function enablePush(account) {
  const sup = pushSupport();
  if (!sup.ok) return { code: sup.why === "ios-install" ? "ios-install" : "unsupported" };
  try {
    const { data: key, error } = await timed(supabase.rpc("get_push_public_key"), 15000, "Checking");
    if (error) return { code: "error", error: /get_push_public_key|schema cache/.test(error.message) ? "Notifications need a quick database update (068)." : error.message };
    if (!key) return { code: "not-setup" };
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return { code: "blocked" };
    const reg = (await navigator.serviceWorker.getRegistration()) || (await timed(navigator.serviceWorker.register("/sw.js"), 15000, "Starting notifications"));
    await timed(navigator.serviceWorker.ready, 15000, "Starting notifications");
    let sub = await reg.pushManager.getSubscription();
    // a device signed up with an old key has to sign up again
    if (sub && sub.options && sub.options.applicationServerKey) {
      const old = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      if (old !== key.replace(/=+$/, "")) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await timed(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }), 15000, "Signing this device up");
    const j = sub.toJSON();
    const { error: e2 } = await timed(supabase.from("push_subscriptions").upsert({
      user_id: account.user.id,
      company_id: account.company ? account.company.id : null,
      endpoint: j.endpoint,
      p256dh: j.keys.p256dh,
      auth: j.keys.auth,
      user_agent: navigator.userAgent.slice(0, 300),
    }, { onConflict: "endpoint" }), 15000, "Saving this device");
    if (e2) return { code: "error", error: e2.message };
    await saveTz(account);
    await supabase.rpc("push_test");
    return { ok: true };
  } catch (e) {
    console.error("enablePush", e);
    return { code: e.code === "timeout" ? "timeout" : "error", error: String(e.message || e) };
  }
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  }
}

export async function sendTest() {
  const { error } = await supabase.rpc("push_test");
  return error ? error.message : null;
}

// ---------- devices ----------
export function deviceName(ua = "") {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  if (os === "iPhone" || os === "iPad") return os;
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${br} on ${os}` : os;
}
export async function listDevices() {
  const { data, error } = await supabase.from("push_subscriptions").select("id, endpoint, user_agent, created_at, last_ok_at").order("created_at", { ascending: false });
  return error ? [] : data || [];
}
export async function removeDevice(d, isThis) {
  await supabase.from("push_subscriptions").delete().eq("id", d.id);
  if (isThis) {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && (await reg.pushManager.getSubscription());
    if (sub) await sub.unsubscribe();
  }
}

// ---------- what I'm notified about ----------
export const TOPICS = [
  { key: "booking", label: "New online booking" },
  { key: "quotes", label: "Quote viewed, signed or declined" },
  { key: "designs", label: "Client opened a design" },
  { key: "messages", label: "Texts from clients" },
  { key: "invoices", label: "Invoice paid" },
  { key: "job_tomorrow", label: "Tomorrow's jobs", time: true },
  { key: "job_soon", label: "Job starting in 30 min" },
  { key: "clock", label: "Crew clock in / clock out", managers: true },
  { key: "other", label: "Leads, reviews, referrals and notes" },
];
export const DEFAULT_QUIET = { on: false, from: "21:00", to: "07:00", bookings: true };
export const tzNow = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto"; } catch { return "America/Toronto"; } };

export async function loadPrefs() {
  const { data, error } = await supabase.from("notify_prefs").select("prefs, tz").maybeSingle();
  if (error) return { missing: /notify_prefs|schema cache|does not exist/.test(error.message), prefs: {} };
  return { prefs: (data && data.prefs) || {}, tz: data && data.tz };
}
export async function savePrefs(account, prefs) {
  const { error } = await supabase.from("notify_prefs").upsert({
    user_id: account.user.id, company_id: account.company ? account.company.id : null, prefs, tz: tzNow(), updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  return error ? error.message : null;
}
async function saveTz(account) {
  try {
    const { data } = await supabase.from("notify_prefs").select("prefs").maybeSingle();
    await supabase.from("notify_prefs").upsert({ user_id: account.user.id, company_id: account.company ? account.company.id : null, prefs: (data && data.prefs) || {}, tz: tzNow() }, { onConflict: "user_id" });
  } catch { /* 068 not run yet */ }
}
