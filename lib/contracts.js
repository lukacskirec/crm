// Contracts: questions the owner answers once per service, contract wording, the owner's
// saved signature, and contracts made when clients approve quotes.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

const needs019 = (e) => (e && /contract|owner_signatures|does not exist|schema cache/.test(e.message || "")
  ? setupMsg("019") : e ? e.message : null);

export const CONTRACT_QUESTIONS = [
  { key: "warranty", label: "Warranty", placeholder: "e.g. 1 year on workmanship, manufacturer warranty on parts. Doesn't cover frost damage, misuse or other contractors' work." },
  { key: "timeline", label: "Timeline", placeholder: "e.g. Most installs take 1–2 days. We'll confirm your start date once the deposit is in." },
  { key: "payment", label: "Payment terms", placeholder: "e.g. Deposit to book. Balance due on completion by e-transfer, cheque or card. 2% per month on balances over 30 days." },
  { key: "cancellation", label: "Cancellations", placeholder: "e.g. Cancel up to 7 days before the start date for a full deposit refund. After that the deposit covers materials ordered." },
  { key: "changes", label: "Changes to the work", placeholder: "e.g. Any changes are agreed in writing (text or email is fine) and may change the price." },
  { key: "access", label: "Access to the property", placeholder: "e.g. Client gives access to the work area, water and power, and marks private lines (invisible fences, lighting)." },
  { key: "weather", label: "Weather delays", placeholder: "e.g. Rain or frozen ground can move the start date. We'll reschedule to the next open day." },
  { key: "cleanup", label: "Cleanup", placeholder: "e.g. We leave the site clean and remove our debris. Lawn will need time to recover where trenched." },
  { key: "other", label: "Anything else", placeholder: "e.g. Locates are booked through Ontario One Call before digging." },
];

// A plain contract built from the answers (used when AI isn't set up or you'd rather write your own).
export function starterContract(answers, serviceLabel) {
  const a = answers || {};
  const sec = [];
  let n = 1;
  const add = (title, text) => { if (text && text.trim()) sec.push(`${n++}. ${title}\n${text.trim()}`); };
  add("The work", `{{company}} will provide the following ${serviceLabel ? serviceLabel.toLowerCase() + " " : ""}work for {{client_name}} at {{job_address}}:\n{{scope}}\n\n{{price_table}}`);
  add("Price", "Total: {{total}} (including HST).\nDeposit: {{deposit}}. Balance: {{balance}}.");
  add("Payment", a.payment);
  add("Schedule", `Planned start date: {{start_date}}.${a.timeline ? "\n" + a.timeline.trim() : ""}`);
  add("Weather and delays", a.weather);
  add("Changes to the work", a.changes);
  add("Access to the property", a.access);
  add("Cleanup", a.cleanup);
  add("Warranty", a.warranty);
  add("Cancellations", a.cancellation);
  add("Other terms", a.other);
  return `SERVICE AGREEMENT\n{{company}} and {{client_name}}, dated {{date}}.\n\n${sec.join("\n\n")}\n\nBy signing below, both parties agree to these terms.`;
}

export async function loadContractTemplates() {
  if (!supabase) return [];
  const { data, error } = await supabase.from("contract_templates").select("*");
  return error ? [] : data || [];
}

export async function saveContractTemplate(account, service, answers, body) {
  const { error } = await supabase.from("contract_templates").upsert(
    { company_id: account.company.id, service: service || "", answers, body, updated_at: new Date().toISOString() },
    { onConflict: "company_id,service" },
  );
  return needs019(error);
}

export async function deleteContractTemplate(id) {
  const { error } = await supabase.from("contract_templates").delete().eq("id", id);
  return needs019(error);
}

export async function loadOwnerSignature(account) {
  if (!supabase || !account || account.mode !== "cloud") return null;
  const { data } = await supabase.from("owner_signatures").select("*").eq("company_id", account.company.id).maybeSingle();
  return data || null;
}

export async function saveOwnerSignature(account, name, title, signature) {
  const { error } = await supabase.from("owner_signatures").upsert(
    { company_id: account.company.id, signer_name: name.trim(), signer_title: (title || "Owner").trim(), signature, signed_by: account.user.id, signed_at: new Date().toISOString() },
    { onConflict: "company_id" },
  );
  return needs019(error);
}

export async function contractsFor({ quoteId, customerId }) {
  if (!supabase) return [];
  let q = supabase.from("contracts").select("id, token, title, status, client_name, client_signed_at, owner_signed_at, created_at, quote_id").order("created_at", { ascending: false });
  q = quoteId ? q.eq("quote_id", quoteId) : q.eq("customer_id", customerId);
  const { data, error } = await q;
  return error ? [] : data || [];
}

export async function makeContract(quoteId) {
  const { data, error } = await supabase.rpc("make_contract", { p_quote: quoteId });
  if (error) return { error: needs019(error) };
  if (!data) return { error: "Set up your contract wording and your signature first (Settings → Contracts)." };
  return { id: data };
}

export const contractUrl = (token) => (typeof window !== "undefined" ? `${window.location.origin}/c/${token}` : `/c/${token}`);
export const hasTemplateFor = (templates, service) => templates.some((t) => t.service === (service || "") && t.body.trim()) || templates.some((t) => t.service === "" && t.body.trim());
