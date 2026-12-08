// How clients pay an invoice: the company's choices (Settings → Getting paid) and the invoice's link.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

export const PAY_OPTIONS = [
  { key: "card", label: "Credit card", sub: "Visa, Mastercard, Amex, Apple Pay, Google Pay" },
  { key: "etransfer", label: "Interac e-Transfer", sub: "From your bank's app" },
  { key: "cheque", label: "Cheque", sub: "Hand it to the crew or mail it" },
  { key: "cash", label: "Cash", sub: "Pay the crew in person" },
];

// what's switched on: an option needs its details (card needs a payment link, e-Transfer an email)
export function payOptionsOn(p = {}) {
  const on = Array.isArray(p.methods) ? p.methods : ["etransfer", "card", "cheque"];
  return PAY_OPTIONS.filter((o) => on.includes(o.key) && (o.key !== "card" || /^https:\/\//.test(p.card_link || "")) && (o.key !== "etransfer" || !!p.etransfer_email));
}

export const invoiceLink = (token) => (typeof window !== "undefined" ? `${window.location.origin}/i/${token}` : `/i/${token}`);

export async function loadPaySettings(account) {
  const { data, error } = await supabase.from("company_settings").select("payments").eq("company_id", account.company.id).maybeSingle();
  if (error) return { pay: {}, ready: !/payments/.test(error.message || "") };
  return { pay: (data && data.payments) || {}, ready: true };
}
export async function savePaySettings(account, pay) {
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, payments: pay }, { onConflict: "company_id" });
  if (error) return /payments|column/.test(error.message || "") ? setupMsg("035") : error.message;
  return null;
}
