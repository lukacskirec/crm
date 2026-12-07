// Signing records (who approved what, when, from where) and team alerts.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const needs030 = (e) => (e && /quote_signatures|app_alerts|quote_signature_status|reopen_signed_quote|schema cache|does not exist/.test(e.message || "") ? setupMsg("030") : e ? e.message : null);

export async function loadSigning(quoteId) {
  const [rec, st] = await Promise.all([
    supabase.from("quote_signatures").select("*").eq("quote_id", quoteId).order("signed_at", { ascending: false }),
    supabase.rpc("quote_signature_status", { p_quote: quoteId }),
  ]);
  return { records: rec.data || [], status: st.data || null, error: needs030(rec.error || st.error) };
}
export async function reopenQuote(quoteId) {
  const { error } = await supabase.rpc("reopen_signed_quote", { p_quote: quoteId });
  return needs030(error);
}

// "iPhone · Safari", "Windows · Chrome"…
export function deviceOf(ua = "") {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ") || (ua ? "Unknown device" : "Not recorded");
}

// ---------- alerts ----------
export async function loadAlerts(limit = 10) {
  const { data, error } = await supabase.from("app_alerts").select("*").is("read_at", null).order("created_at", { ascending: false }).limit(limit);
  return { rows: data || [], error: needs030(error) };
}
export async function markAlertsRead(ids) {
  if (!ids.length) return null;
  const { error } = await supabase.from("app_alerts").update({ read_at: new Date().toISOString() }).in("id", ids);
  return needs030(error);
}
