// Sending email from inside the app (the email-send Supabase function, through Resend).
import { supabase } from "@/lib/supabase";

// -> { ok, reason }  reason: "not_deployed" | "no_key" | "signed_out" | "offline"
let cached = null;
export async function emailStatus(account, { fresh = false } = {}) {
  if (!supabase || !account || account.mode !== "cloud") return { ok: false, reason: "signed_out" };
  if (cached && !fresh) return cached;
  try {
    const { data, error } = await supabase.functions.invoke("email-send", { body: { action: "status" } });
    if (error) {
      const status = error.context && error.context.status;
      cached = { ok: false, reason: status === 404 || /Failed to send|fetch/i.test(error.message || "") ? "not_deployed" : "offline" };
    } else cached = data && data.configured ? { ok: true, domain: !!data.from_set } : { ok: false, reason: "no_key" };
  } catch {
    cached = { ok: false, reason: "offline" };
  }
  return cached;
}

export const EMAIL_REASON = {
  not_deployed: "Email isn't connected yet: the email service hasn't been added to Supabase.",
  no_key: "Email isn't connected yet: the Resend key hasn't been added.",
  signed_out: "Sign in to send email.",
  offline: "Couldn't reach the email service. Check your connection and try again.",
};

// { to, subject, text, button?: { label, url }, logo?, color?, test? } -> { ok } | { error, code }
export async function sendEmail(msg) {
  try {
    const { data, error } = await supabase.functions.invoke("email-send", { body: { action: "send", ...msg } });
    if (error) {
      let m = error.message || "Couldn't send the email.";
      let code = "";
      try { const j = await error.context.json(); if (j && j.error) { m = j.error; code = j.code || ""; } } catch { /* not json */ }
      if (/Failed to send|fetch|network/i.test(m)) m = "Couldn't reach the email service. Try again.";
      return { error: m, code };
    }
    if (data && data.error) return { error: data.error, code: data.code || "" };
    return { ok: true };
  } catch {
    return { error: "Couldn't reach the email service. Try again." };
  }
}
