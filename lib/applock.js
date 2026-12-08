// App lock: Face ID / Touch ID / fingerprint (passkeys, checked by the `passkey` Edge Function) or the
// password, before the app shows anything. Lock choices are per device; the owner can require it for everyone.
import { supabase } from "@/lib/supabase";

export const LOCK_MODES = [
  { key: "always", label: "Every time I open the app" },
  { key: "5m", label: "After 5 minutes away" },
  { key: "1h", label: "After 1 hour away" },
  { key: "never", label: "Never" },
];
const AWAY = { always: 60 * 1000, "5m": 5 * 60 * 1000, "1h": 60 * 60 * 1000, never: Infinity }; // "always" = away 1 min+

const K = { mode: "lock_mode_v1", face: "lock_face_v1", prompted: "lock_prompted_v1", active: "lock_last_active_v1", forget: "forget_session_v1" };
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };
const sget = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const sset = (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } };

export const lockMode = (required) => { const m = get(K.mode) || "always"; return required && m === "never" ? "always" : m; };
export const setLockMode = (m) => set(K.mode, m);
export const faceOnHere = () => !!get(K.face);
export const thisDeviceId = () => get(K.face);
export const setFaceHere = (credId) => set(K.face, credId || null);
export const askedAboutFace = () => !!get(K.prompted);
export const markAskedAboutFace = () => set(K.prompted, "1");
export const touchActive = () => set(K.active, String(Date.now()));

// does this page load / return need the lock? (fresh open of the app, or away longer than the setting)
export function needsLock(required, reason) {
  const mode = lockMode(required);
  if (mode === "never") return false;
  if (reason === "open" && mode === "always" && !sget("unlocked_this_visit")) return true;
  const last = Number(get(K.active) || 0);
  return !last || Date.now() - last > AWAY[mode];
}
export const markUnlocked = () => { sset("unlocked_this_visit", "1"); touchActive(); };

// "Remember me on this device" unticked: sign out when the app is closed (no session carried to the next launch)
export const setRemember = (on) => { set(K.forget, on ? null : "1"); if (!on) sset("session_alive", "1"); };
export async function forgetIfClosed() {
  if (get(K.forget) && !sget("session_alive") && supabase) { set(K.forget, null); await supabase.auth.signOut(); return true; }
  sset("session_alive", "1");
  return false;
}

// is the lock available? (database update 037 run)
export async function lockReady() {
  if (!supabase) return false;
  const { error } = await supabase.from("user_passkeys").select("id").limit(1);
  return !error;
}
export async function lockRequired(account) {
  if (!supabase || !account || !account.company) return false;
  const { data } = await supabase.from("company_settings").select("security").eq("company_id", account.company.id).maybeSingle();
  return !!(data && data.security && data.security.require_lock);
}

// ---------- passkeys ----------
export async function passkeysSupported() {
  try {
    return !!(window.PublicKeyCredential && (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch { return false; }
}
const b64u = {
  toBuf: (s) => { const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(String(s).length / 4) * 4, "=")); return Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer; },
  fromBuf: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
};
async function call(body) {
  const { data, error } = await supabase.functions.invoke("passkey", { body });
  if (error) {
    let m = error.message || "Couldn't reach the server.";
    let code = "";
    try { const j = await error.context.json(); if (j && j.error) { m = j.error; code = j.code || ""; } } catch { /* not json */ }
    if (error.context && error.context.status === 404 && !code) m = "Face ID unlock isn't switched on yet (the passkey service hasn't been added).";
    return { error: m, code };
  }
  return data || {};
}
const nice = (e) => (e && e.name === "NotAllowedError" ? "Face ID was cancelled or timed out." : e && e.name === "InvalidStateError" ? "Face ID is already set up on this device." : (e && e.message) || "Face ID didn't work.");

export function deviceName() {
  const ua = navigator.userAgent || "";
  const kind = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "This device";
  return kind;
}

// turn Face ID unlock on for this device
export async function registerPasskey(name) {
  const r = await call({ action: "register_options", device_name: name });
  if (r.error) return { error: r.error };
  const o = r.options;
  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey: {
      ...o, challenge: b64u.toBuf(o.challenge), user: { ...o.user, id: b64u.toBuf(o.user.id) },
      excludeCredentials: (o.excludeCredentials || []).map((c) => ({ ...c, id: b64u.toBuf(c.id) })),
    } });
  } catch (e) { return { error: nice(e) }; }
  const resp = {
    id: cred.id, rawId: b64u.fromBuf(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    response: {
      clientDataJSON: b64u.fromBuf(cred.response.clientDataJSON), attestationObject: b64u.fromBuf(cred.response.attestationObject),
      transports: cred.response.getTransports ? cred.response.getTransports() : [],
    },
  };
  const v = await call({ action: "register_verify", response: resp, device_name: name });
  if (v.error) return { error: v.error };
  setFaceHere(v.device_id || cred.id); // this device's row, so Settings can tell which one is "this device"
  return { ok: true };
}

// unlock with Face ID
export async function unlockWithPasskey() {
  const r = await call({ action: "unlock_options" });
  if (r.error) { if (r.code === "none") setFaceHere(null); return { error: r.error, code: r.code }; }
  const o = r.options;
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: {
      ...o, challenge: b64u.toBuf(o.challenge), allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: b64u.toBuf(c.id) })),
    } });
  } catch (e) { return { error: nice(e), cancelled: e && e.name === "NotAllowedError" }; }
  const resp = {
    id: cred.id, rawId: b64u.fromBuf(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    response: {
      clientDataJSON: b64u.fromBuf(cred.response.clientDataJSON), authenticatorData: b64u.fromBuf(cred.response.authenticatorData),
      signature: b64u.fromBuf(cred.response.signature), userHandle: cred.response.userHandle ? b64u.fromBuf(cred.response.userHandle) : undefined,
    },
  };
  const v = await call({ action: "unlock_verify", response: resp });
  if (v.error) { if (v.code === "removed") setFaceHere(null); return { error: v.error }; }
  return { ok: true };
}

// password unlock: re-checks the password with Supabase
export async function unlockWithPassword(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? { error: /invalid/i.test(error.message || "") ? "That password isn't right." : error.message } : { ok: true };
}

export async function myDevices() {
  const { data } = await supabase.from("user_passkeys").select("id, device_name, rp_id, created_at, last_used_at").order("created_at");
  return data || [];
}
export async function removeDevice(id) {
  const { error } = await supabase.from("user_passkeys").delete().eq("id", id);
  return error ? error.message : null;
}
