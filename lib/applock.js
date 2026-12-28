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

const K = { mode: "lock_mode_v1", face: "lock_face_v1", prompted: "lock_prompted_v1", active: "lock_last_active_v1", forget: "forget_session_v1",
  ready: "lock_ready_v1", req: "lock_required_v1", cred: "lock_cred_v1", pw: "lock_pw_v1" };
// no signal (offline mode): the lock still works from what was saved the last time there was signal
const noSignal = (e) => !!e && (/Failed to fetch|NetworkError|Load failed|network|timeout|fetch failed|reach the server/i.test(`${e.message || e}`)
  || (typeof navigator !== "undefined" && navigator.onLine === false));
const offlineNow = () => typeof navigator !== "undefined" && navigator.onLine === false;
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };
const sget = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const sset = (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } };

// Nothing chosen yet: ask after 1 hour away (it used to be "every time", which asked for the password after
// a minute in another app and on every iPhone home-screen relaunch, so it felt like being logged out).
export const DEFAULT_LOCK = "1h";
export const lockMode = (required) => { const m = get(K.mode) || DEFAULT_LOCK; return required && m === "never" ? "1h" : m; };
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
  if (error && noSignal(error)) return get(K.ready) === "1"; // no signal: what it was last time (never skip the lock)
  set(K.ready, error ? null : "1");
  return !error;
}
export async function lockRequired(account) {
  if (!supabase || !account || !account.company) return false;
  const { data, error } = await supabase.from("company_settings").select("security").eq("company_id", account.company.id).maybeSingle();
  if (error && noSignal(error)) return get(K.req) === account.company.id;
  const req = !!(data && data.security && data.security.require_lock);
  set(K.req, req ? account.company.id : null);
  return req;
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
  set(K.cred, cred.id); // for unlocking with no signal
  return { ok: true };
}

// No signal: Face ID is checked by the phone itself with the passkey saved on it (the server can't be asked).
async function unlockOffline() {
  const id = get(K.cred);
  if (!id) return { error: "No signal. Unlock with your password, or with Face ID once you've used it here with signal." };
  try {
    await navigator.credentials.get({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id: b64u.toBuf(id) }],
      userVerification: "required", timeout: 60000,
    } });
    return { ok: true, offline: true };
  } catch (e) { return { error: nice(e), cancelled: e && e.name === "NotAllowedError" }; }
}

// unlock with Face ID
export async function unlockWithPasskey() {
  if (offlineNow()) return unlockOffline();
  const r = await call({ action: "unlock_options" });
  if (r.error && noSignal({ message: r.error })) return unlockOffline();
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
  if (v.error) { if (v.code === "removed") { setFaceHere(null); set(K.cred, null); } return { error: v.error }; }
  set(K.cred, cred.id);
  return { ok: true };
}

// Offline password check: after a password works with signal, a salted, slow one-way hash of it is kept on this
// phone (never the password), so the lock can still be opened in a dead zone. Wiped on sign-out.
const enc = (t) => new TextEncoder().encode(t);
async function pwHash(email, password, salt, iter) {
  const key = await crypto.subtle.importKey("raw", enc(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc(`${salt}:${String(email).toLowerCase()}`), iterations: iter }, key, 256);
  return b64u.fromBuf(bits);
}
export async function rememberPassword(email, password) {
  try {
    if (!crypto.subtle || !email || !password) return;
    const salt = b64u.fromBuf(crypto.getRandomValues(new Uint8Array(16)).buffer);
    const iter = 210000;
    set(K.pw, JSON.stringify({ email: String(email).toLowerCase(), salt, iter, hash: await pwHash(email, password, salt, iter) }));
  } catch { /* old browser: password unlock just needs signal */ }
}
async function passwordOffline(email, password) {
  let v = null;
  try { v = JSON.parse(get(K.pw) || "null"); } catch { v = null; }
  if (!v || v.email !== String(email).toLowerCase()) return { error: "No signal. Your password can be checked offline after you've used it once here with signal." };
  const ok = (await pwHash(email, password, v.salt, v.iter)) === v.hash;
  return ok ? { ok: true, offline: true } : { error: "That password isn't right." };
}
export const forgetOfflineLock = () => { set(K.pw, null); };

// password unlock: re-checks the password with Supabase (on the phone when there's no signal)
export async function unlockWithPassword(email, password) {
  if (offlineNow()) return passwordOffline(email, password);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error && noSignal(error)) return passwordOffline(email, password);
  if (!error) await rememberPassword(email, password);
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

// Sign in with Face ID (from the sign-in page, not signed in yet): the phone picks a Crewly passkey saved for this
// site, the server checks it and sends back a one-time sign-in token, and that token becomes a normal session.
export async function signInWithPasskey() {
  if (!supabase) return { error: "Sign-in isn't set up." };
  if (offlineNow()) return { error: "No signal. Sign in when you're back online." };
  const r = await call({ action: "login_options" });
  if (r.error) return { error: r.error };
  const o = r.options;
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: { ...o, challenge: b64u.toBuf(o.challenge), allowCredentials: [] } });
  } catch (e) { return { error: e && e.name === "NotAllowedError" ? "Face ID was cancelled, or there's no Crewly Face ID saved on this device yet." : nice(e), cancelled: e && e.name === "NotAllowedError" }; }
  const resp = {
    id: cred.id, rawId: b64u.fromBuf(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    response: {
      clientDataJSON: b64u.fromBuf(cred.response.clientDataJSON), authenticatorData: b64u.fromBuf(cred.response.authenticatorData),
      signature: b64u.fromBuf(cred.response.signature), userHandle: cred.response.userHandle ? b64u.fromBuf(cred.response.userHandle) : undefined,
    },
  };
  const v = await call({ action: "login_verify", response: resp });
  if (v.error) return { error: v.error, code: v.code };
  const { error } = await supabase.auth.verifyOtp({ token_hash: v.token_hash, type: "magiclink" });
  if (error) return { error: error.message || "Couldn't sign you in. Use your password." };
  set(K.cred, cred.id); // this device can unlock with Face ID too
  return { ok: true };
}
