// Plain helpers shared by sms-send and sms-webhook. No Deno- or Node-only APIs,
// so they run (and are tested) anywhere.

export const OPT_OUT_FOOTER = "Reply STOP to opt out";
const STOP_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"];
const START_WORDS = ["START", "UNSTOP", "YES", "OPTIN"];

export const digitsOnly = (s) => String(s || "").replace(/\D/g, "");

// North American numbers to +1XXXXXXXXXX. Anything else must already start with +.
export function toE164(raw) {
  const s = String(raw || "").trim();
  const d = digitsOnly(s);
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  if (s.startsWith("+") && d.length >= 8 && d.length <= 15) return `+${d}`;
  return null;
}

const keyword = (body) => String(body || "").trim().toUpperCase().replace(/[^A-Z]/g, "");
export const isStop = (body) => STOP_WORDS.includes(keyword(body));
export const isStart = (body) => START_WORDS.includes(keyword(body));

export function withOptOut(body, introSent) {
  const b = String(body || "").trim();
  if (introSent || /reply stop/i.test(b)) return b;
  return `${b}\n\n${OPT_OUT_FOOTER}`;
}

// CASL check. consent: 'yes' | 'no' | 'unknown'.
//  - 'no' (they texted STOP or said no): never.
//  - 'yes': always.
//  - 'unknown': only a reply within 30 days of their last text, or a service message about a job they have booked.
export function consentAllows({ consent, lastInboundAt, hasBookedJob, service, now = Date.now() }) {
  if (consent === "no") return { ok: false, why: "This client opted out of texts (STOP)." };
  if (consent === "yes") return { ok: true };
  if (lastInboundAt && now - new Date(lastInboundAt).getTime() <= 30 * 86400000) return { ok: true, reason: "reply" };
  if (service && hasBookedJob) return { ok: true, reason: "service" };
  return {
    ok: false,
    why: hasBookedJob
      ? "No text consent on file. Record their consent, or tick “About their booked job” for a service message."
      : "No text consent on file. Record their consent first.",
  };
}

// Twilio request signature: base64(HMAC-SHA1(authToken, url + sorted key+value pairs)).
export async function twilioSignature(authToken, url, params) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  let bin = "";
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function safeEqual(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
