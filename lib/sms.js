import { supabase } from "@/lib/supabase";

export const STARTER_TEMPLATES = [
  { label: "On my way", body: "Hi {first}, it's {company}. We're on our way and should be there shortly." },
  { label: "Running late", body: "Hi {first}, it's {company}. We're running about 15 minutes late. Sorry for the wait!" },
  { label: "Job done", body: "Hi {first}, your job is all done. Your invoice will follow shortly. Thanks for choosing {company}!" },
];

export const CONSENT_HOW = [
  { key: "verbal", label: "Told us (in person or on the phone)" },
  { key: "written", label: "In writing (signed form, email)" },
  { key: "web_form", label: "Web form" },
  { key: "replied", label: "They texted us first" },
];
export const consentHowLabel = (k) =>
  ({ stop: "Texted STOP", start: "Texted START", ...Object.fromEntries(CONSENT_HOW.map((c) => [c.key, c.label])) })[k] || "";

export const fillTemplate = (body, { client, company }) =>
  body.replace(/\{first\}/g, ((client && client.name) || "there").trim().split(" ")[0])
    .replace(/\{name\}/g, (client && client.name) || "")
    .replace(/\{company\}/g, (company && company.name) || "us");

let statusCache = null;
// Is Twilio set up? (asks the sms-send function; false if it isn't deployed yet)
export async function textingReady(account) {
  if (!account || account.mode !== "cloud") return false;
  if (statusCache !== null) return statusCache;
  try {
    const { data, error } = await supabase.functions.invoke("sms-send", { body: { action: "status" } });
    statusCache = !error && !!(data && data.configured);
  } catch {
    statusCache = false;
  }
  return statusCache;
}

export async function sendText({ customerId, body, to, service }) {
  const { data, error } = await supabase.functions.invoke("sms-send", { body: { customer_id: customerId, body, to, service: !!service } });
  if (error) {
    let msg = error.message || "Couldn't send.";
    try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch {}
    return { error: msg };
  }
  if (data && data.error) return { error: data.error };
  return { message: data.message };
}

export async function loadTemplates(account) {
  if (!account || account.mode !== "cloud") return STARTER_TEMPLATES;
  const { data, error } = await supabase.from("sms_templates").select("id, label, body, sort").order("sort").order("created_at");
  if (error || !data || data.length === 0) return STARTER_TEMPLATES;
  return data;
}
