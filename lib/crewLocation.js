// Shares a crew member's location with their managers ONLY while they're punched in.
// Lunch pauses it; punching out stops it and deletes their position.
// Runs while Crewly is open in the browser. Phones pause web pages in the background,
// so a locked phone stops sending until the app is opened again.
import { supabase } from "@/lib/supabase";
import { distanceM } from "@/lib/statuses";

const SEND_EVERY_MS = 60 * 1000; // at most once a minute while standing still...
const SEND_AFTER_M = 100; // ...or straight away after moving 100 m
const STILL_RADIUS_M = 30; // "not moving" = last fixes within 30 m
const CONSENT_KEY = "loc_consent_seen_v1";

// ---------- tiny store so any screen can show the current state ----------
// status: "off" (not punched in) | "paused" (on lunch) | "starting" | "sharing" | "denied" | "unsupported"
let state = { status: "off", lastSent: null };
const listeners = new Set();
function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}
export function getLocationState() {
  return state;
}
export function subscribeLocation(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------- the punch screen tells us when someone punches ----------
export const PUNCH_EVENT = "crewly:punched";
export function announcePunch(kind) {
  window.dispatchEvent(new CustomEvent(PUNCH_EVENT, { detail: { kind } }));
}

export function hasSeenConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY) === "1";
  } catch {
    return true;
  }
}
export function markConsentSeen() {
  try {
    localStorage.setItem(CONSENT_KEY, "1");
  } catch {}
}

// Shows the phone's own permission prompt (if it hasn't been answered yet).
export function askPermission() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(false);
    navigator.geolocation.getCurrentPosition(
      () => resolve(true),
      (err) => resolve(err.code !== err.PERMISSION_DENIED),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}

export async function clearMyLocation(userId) {
  if (!supabase || !userId) return;
  await supabase.from("crew_locations").delete().eq("user_id", userId);
}

// Where is this person in their day? Based on today's punches (oldest first).
export function punchStatus(punches) {
  let status = "none";
  for (const p of punches) {
    if (p.kind === "in" || p.kind === "lunch_end") status = "working";
    else if (p.kind === "lunch_start") status = "lunch";
    else if (p.kind === "out") status = "out";
  }
  return status;
}

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
}

// ---------- the sharing engine ----------
export function startLocationEngine(account) {
  if (!supabase || !account || account.mode !== "cloud" || !account.user || !account.company) return () => {};
  const userId = account.user.id;
  const companyId = account.company.id;

  let watchId = null;
  let highAccuracy = true;
  let lastSent = null; // { at, lat, lng }
  let recent = []; // last few fixes, to tell if they're standing still
  let stopped = false;
  let active = false; // true only while we should be sharing
  let lastStatus = "none";

  function stopWatch() {
    active = false;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  async function send(pos) {
    if (!active) return;
    const { latitude: lat, longitude: lng, accuracy, heading, speed } = pos.coords;
    const now = Date.now();
    const moved = lastSent ? distanceM([lastSent.lng, lastSent.lat], [lng, lat]) : Infinity;
    if (lastSent && now - lastSent.at < SEND_EVERY_MS && moved < SEND_AFTER_M) return;
    lastSent = { at: now, lat, lng };
    const { error } = await supabase.from("crew_locations").upsert(
      {
        user_id: userId,
        company_id: companyId,
        lat,
        lng,
        accuracy: Number.isFinite(accuracy) ? accuracy : null,
        heading: Number.isFinite(heading) ? heading : null,
        speed: Number.isFinite(speed) ? speed : null,
        updated_at: new Date(now).toISOString(),
      },
      { onConflict: "user_id" }
    );
    // If they went on lunch or punched out while this was on its way, undo it.
    if (!active) {
      if (lastStatus === "out") clearMyLocation(userId);
      return;
    }
    if (!error) set({ status: "sharing", lastSent: now });
  }

  function onFix(pos) {
    const p = [pos.coords.longitude, pos.coords.latitude];
    recent = [...recent.slice(-3), p];
    // Save battery: drop to low accuracy while standing still, back to high once moving.
    if (recent.length >= 3) {
      const still = recent.every((q) => distanceM(q, recent[0]) < STILL_RADIUS_M);
      if (still === highAccuracy) {
        highAccuracy = !still;
        startWatch();
      }
    }
    send(pos);
  }

  function onError(err) {
    if (err.code === err.PERMISSION_DENIED) {
      stopWatch();
      set({ status: "denied" });
    }
  }

  function startWatch() {
    stopWatch();
    active = true;
    watchId = navigator.geolocation.watchPosition(onFix, onError, {
      enableHighAccuracy: highAccuracy,
      maximumAge: highAccuracy ? 10000 : 60000,
      timeout: 30000,
    });
  }

  // Look at today's punches and start or stop sharing to match.
  async function sync() {
    if (stopped) return;
    const { data } = await supabase
      .from("time_punches")
      .select("kind, at")
      .eq("user_id", userId)
      .gte("at", startOfToday())
      .order("at");
    const status = punchStatus(data || []);
    lastStatus = status;
    if (status === "working") {
      if (!navigator.geolocation) return set({ status: "unsupported" });
      if (watchId === null) {
        set({ status: state.status === "denied" ? "denied" : "starting" });
        lastSent = null;
        startWatch();
      }
    } else {
      stopWatch();
      set({ status: status === "lunch" ? "paused" : "off" });
      if (status === "out") clearMyLocation(userId);
    }
  }

  const onPunch = () => sync();
  const onVisible = () => {
    if (document.visibilityState === "visible") sync();
  };
  window.addEventListener(PUNCH_EVENT, onPunch);
  document.addEventListener("visibilitychange", onVisible);
  sync();

  return () => {
    stopped = true;
    stopWatch();
    window.removeEventListener(PUNCH_EVENT, onPunch);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
