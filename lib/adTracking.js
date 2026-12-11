// Ad tracking: remember gclid / gbraid / wbraid (Google), fbclid (Meta) and utm_* from the link someone arrived on,
// for 30 days, so a booking or form sent later still says which ad it came from.
export const TRACK_KEYS = ["gclid", "gbraid", "wbraid", "fbclid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
const KEY = "crewly_ad_tracking";
const DAYS = 30;

export function captureTracking() {
  if (typeof window === "undefined") return {};
  try {
    const q = new URLSearchParams(window.location.search);
    const found = {};
    TRACK_KEYS.forEach((k) => { const v = q.get(k); if (v) found[k] = v.slice(0, 200); });
    if (Object.keys(found).length) localStorage.setItem(KEY, JSON.stringify({ t: found, at: Date.now() }));
  } catch { /* private mode */ }
  return getTracking();
}
export function getTracking() {
  if (typeof window === "undefined") return {};
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!v || Date.now() - v.at > DAYS * 86400000) return {};
    return v.t || {};
  } catch { return {}; }
}
