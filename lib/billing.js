// Billing a client under their company name (customers.company + bill_to_company, attn_contact: update 070).
// Quotes and invoices keep the name they were made with in client_name, plus attn (the "Attn:" line),
// contact_name (the person) and bill_as: '' follows the client, 'person' / 'company' was picked on that one.

export const hasCompany = (c) => !!(c && String(c.company || "").trim() && String(c.company).trim().toLowerCase() !== String(c.name || "").trim().toLowerCase());
export const billsAsCompany = (c) => hasCompany(c) && !!c.bill_to_company;

// the name, Attn line and contact for a new quote / invoice to this client. as: '' (follow the client) | 'person' | 'company'
export function billTo(c, as = "") {
  if (!c) return { client_name: "", attn: "", contact_name: "", bill_as: as };
  const company = hasCompany(c) && (as === "company" || (as === "" && c.bill_to_company));
  return {
    client_name: company ? String(c.company).trim() : c.name || "",
    attn: company && c.attn_contact ? c.name || "" : "",
    contact_name: c.name || "",
    bill_as: as,
  };
}
// "Hi …": the Attn person's first name, else the whole company name, else the person's first name
export function greetName(doc) {
  const attn = String((doc && doc.attn) || "").trim();
  if (attn) return attn.split(" ")[0];
  const name = String((doc && doc.client_name) || "").trim();
  const contact = String((doc && doc.contact_name) || "").trim();
  if (name && contact && name.toLowerCase() !== contact.toLowerCase()) return name; // billed to the company
  return name.split(" ")[0] || "there";
}
// for lists in the app: "Linda Henderson · Maple Ridge Property Management"
export const withCompany = (c) => (hasCompany(c) ? `${c.name} · ${String(c.company).trim()}` : (c && c.name) || "");
// columns that come with update 070 (save without them before it's run)
export const BILL_COLS = ["attn", "contact_name", "bill_as", "bill_to_company", "attn_contact"];
export const needs070 = (msg) => BILL_COLS.some((k) => String(msg || "").includes(`'${k}'`) || String(msg || "").includes(` ${k} `) || String(msg || "").includes(`"${k}"`));
export const without070 = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !BILL_COLS.includes(k)));
// billed to a company (or with an Attn line): show who it's for on the client's page
export const billedTo = (doc) => !!(doc && (String(doc.attn || "").trim() || (doc.contact_name && doc.client_name && doc.contact_name.trim().toLowerCase() !== doc.client_name.trim().toLowerCase())));
