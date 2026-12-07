import { supabase } from "@/lib/supabase";

export const TONES = [
  { key: "professional", label: "Professional" },
  { key: "friendly", label: "Friendly" },
  { key: "casual", label: "Casual" },
  { key: "firm", label: "Firm" },
  { key: "shorter", label: "Shorter" },
];

// Is the AI connected? -> { ok, reason }
//   reason: "not_deployed" (the ai-write function isn't on Supabase), "no_key" (deployed, no ANTHROPIC_API_KEY),
//           "signed_out", "offline" (couldn't reach it)
let cached = null;
export async function aiStatus(account, { fresh = false } = {}) {
  if (!supabase || !account || account.mode !== "cloud") return { ok: false, reason: "signed_out" };
  if (cached && !fresh) return cached;
  try {
    const { data, error } = await supabase.functions.invoke("ai-write", { body: { action: "status" } });
    if (error) {
      const status = error.context && error.context.status;
      // a function that was never deployed comes back as 404, or as a blocked request (no CORS on the 404)
      cached = { ok: false, reason: status === 404 || /Failed to send|fetch/i.test(error.message || "") ? "not_deployed" : "offline" };
    } else cached = data && data.configured ? { ok: true } : { ok: false, reason: "no_key" };
  } catch {
    cached = { ok: false, reason: "offline" };
  }
  return cached;
}
export async function aiReady(account) { return (await aiStatus(account)).ok; }

export const AI_REASON = {
  not_deployed: "AI isn't connected yet: the AI service hasn't been added to Supabase.",
  no_key: "AI isn't connected yet: the AI key hasn't been added.",
  signed_out: "Sign in to use AI writing.",
  offline: "Couldn't reach the AI. Check your connection and try again.",
};

// plain-words errors for the person using it
function friendly(msg, status) {
  const m = String(msg || "");
  if (status === 401 || /sign in/i.test(m)) return "Please sign in again, then try once more.";
  if (/isn't set up|not set up|ANTHROPIC/i.test(m)) return AI_REASON.no_key;
  if (/invalid x-api-key|authentication|api key/i.test(m)) return "The AI key isn't working. The owner needs to check it in Settings → AI writing.";
  if (/model/i.test(m) && /not.*found|invalid/i.test(m)) return "The AI model setting is wrong. The owner needs to check it in Settings → AI writing.";
  if (/credit|billing|quota|rate/i.test(m)) return "The AI account is out of credit or busy. Try again in a minute, or check the AI account.";
  if (/Nothing to/i.test(m)) return "There's no text to rewrite yet.";
  if (/Failed to send|fetch|network/i.test(m)) return "Couldn't reach the AI. Try again.";
  return m || "Couldn't reach the AI. Try again.";
}

export async function aiCall(body) {
  try {
    const { data, error } = await supabase.functions.invoke("ai-write", { body });
    if (error) {
      let msg = error.message || "";
      const status = error.context && error.context.status;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch { /* not json */ }
      return { error: friendly(msg, status) };
    }
    if (data && data.error) return { error: friendly(data.error) };
    return { text: (data && data.text) || "" };
  } catch (e) {
    return { error: friendly(e && e.message) };
  }
}
