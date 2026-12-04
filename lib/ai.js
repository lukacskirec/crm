import { supabase } from "@/lib/supabase";

export const TONES = [
  { key: "professional", label: "Professional" },
  { key: "friendly", label: "Friendly" },
  { key: "casual", label: "Casual" },
  { key: "firm", label: "Firm" },
  { key: "shorter", label: "Shorter" },
];

let ready = null;
// Is the AI set up? (asks the ai-write function; false if it isn't deployed or has no key)
export async function aiReady(account) {
  if (!supabase || !account || account.mode !== "cloud") return false;
  if (ready !== null) return ready;
  try {
    const { data, error } = await supabase.functions.invoke("ai-write", { body: { action: "status" } });
    ready = !error && !!(data && data.configured);
  } catch {
    ready = false;
  }
  return ready;
}

export async function aiCall(body) {
  const { data, error } = await supabase.functions.invoke("ai-write", { body });
  if (error) {
    let msg = error.message || "AI request failed.";
    try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch {}
    return { error: msg };
  }
  if (data && data.error) return { error: data.error };
  return { text: (data && data.text) || "" };
}
