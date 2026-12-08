// Settings → Accounting (database update 042): QuickBooks Online (through the `quickbooks` Edge Function)
// or "My accountant" packages. Owners change things; managers can see status and press Sync now.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { toCsv } from "@/lib/financeExport";
import { makeZip } from "@/lib/zip";
import { makePdf } from "@/lib/simplePdf";
import { receiptUrls, CAT_BY_KEY } from "@/lib/expenses";
import { sendEmail } from "@/lib/email";

export const SYNC_SWITCHES = [
  { key: "customers", label: "Clients", hint: "New and changed clients become QuickBooks customers." },
  { key: "invoices", label: "Invoices", hint: "Sent invoices, with line items and HST. Edits and voids update QuickBooks." },
  { key: "payments", label: "Payments", hint: "Payments recorded against an invoice, including partial payments." },
  { key: "expenses", label: "Expenses", hint: "Approved expenses, with the receipt attached." },
  { key: "time", label: "Approved hours", hint: "Approved timesheets, as time per employee per day." },
];
export const METHODS = [["etransfer", "E-transfer"], ["card", "Card"], ["cheque", "Cheque"], ["cash", "Cash"], ["other", "Other"]];

const needs042 = (e) => (e && /accounting|quickbooks|sync_log|schema cache|does not exist|PGRST202/i.test(`${e.message || ""} ${e.code || ""}`) ? setupMsg("042") : e ? e.message : null);

export async function loadAccounting(account) {
  const { data, error } = await supabase.from("accounting_settings").select("*").eq("company_id", account.company.id).maybeSingle();
  if (error) return { error: needs042(error) };
  return { settings: data || { mode: "none", accountant_name: "", accountant_email: "", auto_send: false, last_auto_sent: "", sync: { customers: true, invoices: true, payments: true, expenses: true, time: false }, mappings: {} } };
}
export async function saveAccounting(account, patch) {
  const { error } = await supabase.from("accounting_settings").upsert({ company_id: account.company.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return needs042(error);
}

// the quickbooks Edge Function: -> data, or { error }
export async function qbCall(action, body = {}) {
  try {
    const { data, error } = await supabase.functions.invoke("quickbooks", { body: { action, ...body } });
    if (error) {
      let m = error.message || "";
      try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch { /* not json */ }
      if (error.context && error.context.status === 404) m = "The QuickBooks connection isn't set up in Supabase yet (the quickbooks function).";
      if (/Failed to send|fetch|network/i.test(m)) m = "Couldn't reach Supabase. Check your connection.";
      return { error: m || "Something went wrong." };
    }
    return data || {};
  } catch {
    return { error: "Couldn't reach Supabase. Check your connection." };
  }
}

// "Sync now": keeps going while there's more to send
export async function syncAll({ force = false, onProgress } = {}) {
  let done = 0, errors = 0;
  for (let round = 0; round < 25; round++) {
    const r = await qbCall("sync_all", { force: force && round === 0 });
    if (r.error) return { error: r.error, done, errors };
    done += r.done || 0; errors += r.errors || 0;
    if (onProgress) onProgress({ done, errors });
    if (!r.more) return { done, errors, skipped: r.skipped };
  }
  return { done, errors };
}

export async function syncLog(limit = 50) {
  const { data } = await supabase.from("sync_log").select("*").order("created_at", { ascending: false }).limit(limit);
  return data || [];
}
// which records are in QuickBooks: { invoice: Set(ids), customer: Set(ids), ... }
export async function qbLinks(entity, ids) {
  if (!ids || !ids.length) return new Set();
  const { data, error } = await supabase.from("quickbooks_links").select("record_key").eq("entity", entity).in("record_key", ids.slice(0, 300));
  return error ? new Set() : new Set((data || []).map((l) => l.record_key));
}

// ---------------- accountant package ----------------
const $ = (n) => (Number(n) || 0).toFixed(2);
const money = (n) => `$${(Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateOf = (i) => String(i.sent_at || i.issued_at || i.created_at || "").slice(0, 10);
const safe = (s) => String(s || "").replace(/[^\w.-]+/g, "_").slice(0, 60);

function invoicePdf(inv, company) {
  const lines = (inv.items || []).filter((it) => it.description || Number(it.price));
  const doc = [
    { text: company.name || "", size: 18, bold: true, gap: 2 },
    { text: [company.phone, company.email].filter(Boolean).join(" · "), size: 9, gap: 14 },
    { cells: [{ text: `INVOICE #${inv.number || ""}`, x: 0 }, { text: `Date: ${dateOf(inv)}`, right: true }], size: 13, bold: true, gap: 4 },
    { cells: [{ text: `Bill to: ${inv.client_name || ""}`, x: 0, max: 330 }, { text: inv.due_date ? `Due: ${inv.due_date}` : "", right: true }], gap: 2 },
    ...(inv.address ? [{ text: inv.address, size: 9 }] : []),
    ...(inv.email ? [{ text: inv.email, size: 9 }] : []),
    { rule: true, gap: 14 },
    { cells: [{ text: "Description", x: 0 }, { text: "Qty", x: 330 }, { text: "Price", x: 380 }, { text: "Amount", right: true }], bold: true, size: 9, gap: 2 },
    { rule: true, gap: 10 },
    ...lines.map((it) => ({ cells: [{ text: [it.description, it.details].filter(Boolean).join(" - "), x: 0, max: 320 }, { text: String(it.qty ?? ""), x: 330 }, { text: $(it.price), x: 380 }, { text: $((Number(it.qty) || 0) * (Number(it.price) || 0)), right: true }], size: 9, gap: 4 })),
    { rule: true, gap: 10 },
    { cells: [{ text: "Subtotal", x: 380 }, { text: money(inv.subtotal), right: true }], gap: 2 },
    { cells: [{ text: `HST (${Math.round((Number(inv.tax_rate) || 0) * 100)}%)`, x: 380 }, { text: money(inv.tax), right: true }], gap: 2 },
    { cells: [{ text: "Total", x: 380 }, { text: money(inv.total), right: true }], bold: true, gap: 2 },
    { cells: [{ text: "Paid", x: 380 }, { text: money(inv.amount_paid), right: true }], gap: 2 },
    { cells: [{ text: "Balance", x: 380 }, { text: money((Number(inv.total) || 0) - (Number(inv.amount_paid) || 0)), right: true }], bold: true, gap: 14 },
    ...(inv.notes ? [{ text: inv.notes, size: 9 }] : []),
    { text: `Status: ${inv.status}`, size: 8, gap: 0 },
  ];
  return makePdf(doc);
}

// Everything for one date range, as a .zip Blob. onStep(text) shows progress.
export async function buildPackage(account, from, to, onStep = () => {}) {
  const company = { name: account.company.name, phone: account.company.phone || "", email: account.company.email || "" };
  onStep("Getting invoices and payments…");
  const [inv, pay, exp, pp, cust] = await Promise.all([
    supabase.from("invoices").select("*").neq("status", "draft").order("number"),
    supabase.from("payments").select("*").gte("paid_on", from).lte("paid_on", to).order("paid_on"),
    supabase.from("expenses").select("*").eq("status", "approved").gte("spent_on", from).lte("spent_on", to).order("spent_on"),
    supabase.from("pay_periods").select("*").not("paid_at", "is", null).lte("period_start", to).gte("period_end", from),
    supabase.from("customers").select("id, name, email, phone, address, company"),
  ]);
  if (inv.error) return { error: inv.error.message };
  const invoices = (inv.data || []).filter((i) => dateOf(i) >= from && dateOf(i) <= to);
  const invById = Object.fromEntries((inv.data || []).map((i) => [i.id, i]));
  const payments = pay.data || [];
  const expenses = exp.data || [];
  const periods = pp.error ? [] : pp.data || [];
  const files = [];

  // invoices
  files.push({ name: "invoices/invoices.csv", data: toCsv([
    ["Invoice #", "Date", "Due", "Client", "Email", "Status", "Subtotal", "HST", "Total", "Paid", "Balance"],
    ...invoices.map((i) => [i.number, dateOf(i), i.due_date || "", i.client_name, i.email || "", i.status, $(i.subtotal), $(i.tax), $(i.total), $(i.amount_paid), $((Number(i.total) || 0) - (Number(i.amount_paid) || 0))]),
  ]) });
  onStep(`Making ${invoices.length} invoice PDF${invoices.length === 1 ? "" : "s"}…`);
  for (const i of invoices) files.push({ name: `invoices/pdf/invoice-${i.number || i.id.slice(0, 8)}-${safe(i.client_name)}.pdf`, data: invoicePdf(i, company) });

  // payments
  files.push({ name: "payments.csv", data: toCsv([
    ["Date", "Amount", "Method", "Invoice #", "Client", "Note"],
    ...payments.map((p) => [p.paid_on, $(p.amount), p.method, (invById[p.invoice_id] || {}).number || "", (invById[p.invoice_id] || {}).client_name || "", p.note || ""]),
  ]) });

  // expenses + receipts
  onStep("Adding receipts…");
  const withReceipt = expenses.filter((e) => e.receipt_path);
  const urls = withReceipt.length ? await receiptUrls(withReceipt.map((e) => e.receipt_path), 3600) : {};
  const receiptName = {};
  let bytes = 0;
  for (const e of withReceipt) {
    if (bytes > 80 * 1024 * 1024) break; // keep the package a sensible size
    try {
      const r = await fetch(urls[e.receipt_path]);
      if (!r.ok) continue;
      const data = new Uint8Array(await r.arrayBuffer());
      bytes += data.length;
      const ext = (e.receipt_path.match(/\.(\w+)$/) || [, "jpg"])[1];
      const name = `expenses/receipts/${e.spent_on}-${safe(e.vendor || e.category)}-${e.id.slice(0, 6)}.${ext}`;
      receiptName[e.id] = name.replace("expenses/", "");
      files.push({ name, data });
    } catch { /* skip a receipt that can't be fetched */ }
  }
  files.push({ name: "expenses/expenses.csv", data: toCsv([
    ["Date", "Vendor", "Category", "Subtotal", "HST", "Total", "Submitted by", "Note", "Receipt file"],
    ...expenses.map((e) => [e.spent_on, e.vendor || "", (CAT_BY_KEY[e.category] || {}).label || e.category, e.subtotal ?? "", e.tax ?? "", $(e.amount), e.submitted_by_name || "", e.description || "", receiptName[e.id] || (e.receipt_path ? "(not included)" : "")]),
  ]) });

  // HST
  const collected = invoices.reduce((t, i) => t + (Number(i.tax) || 0), 0);
  const paidHst = expenses.reduce((t, e) => t + (Number(e.tax) || 0), 0);
  const noTax = expenses.filter((e) => e.tax == null).length;
  files.push({ name: "hst-summary.csv", data: toCsv([
    ["From", "To", "HST collected on invoices", "HST paid on expenses (input tax credits)", "Net HST owing", "Expenses with no HST amount"],
    [from, to, $(collected), $(paidHst), $(collected - paidHst), noTax],
  ]) });

  // payroll
  if (periods.length) {
    files.push({ name: "payroll/pay-periods.csv", data: toCsv([
      ["Period start", "Period end", "Paid on", "Employee", "Hours", "Overtime hours", "Bonus", "Gross pay"],
      ...periods.flatMap((p) => ((p.totals && p.totals.people) || []).map((x) => [p.period_start, p.period_end, String(p.paid_at).slice(0, 10), x.name || "", x.hours, x.overtime_hours, $(x.bonus), $(x.total)])),
    ]) });
  }

  // imports for other software
  files.push({ name: "for-import/customers.csv", data: toCsv([
    ["Name", "Company", "Email", "Phone", "Address"],
    ...(cust.data || []).map((c) => [c.name, c.company || "", c.email || "", c.phone || "", c.address || ""]),
  ]) });
  files.push({ name: "for-import/xero-invoices.csv", data: toCsv([
    ["*ContactName", "EmailAddress", "POAddressLine1", "*InvoiceNumber", "*InvoiceDate", "*DueDate", "Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType"],
    ...invoices.flatMap((i) => (i.items || []).filter((it) => Number(it.price)).map((it) => [i.client_name, i.email || "", i.address || "", i.number, dateOf(i), i.due_date || dateOf(i), it.description || "", it.qty, $(it.price), "", Number(i.tax_rate) > 0 ? "HST on Sales" : "Tax Exempt"])),
  ]) });

  // one-page summary
  const revenue = invoices.reduce((t, i) => t + (Number(i.subtotal) || 0), 0);
  const spent = expenses.reduce((t, e) => t + (e.subtotal != null ? Number(e.subtotal) : Number(e.amount) || 0), 0);
  const payroll = periods.reduce((t, p) => t + ((p.totals && Number(p.totals.total)) || 0), 0);
  const received = payments.reduce((t, p) => t + (Number(p.amount) || 0), 0);
  const row = (a, b, bold) => ({ cells: [{ text: a, x: 0 }, { text: b, right: true }], bold, gap: 3 });
  files.push({ name: "summary.pdf", data: makePdf([
    { text: `${company.name} - summary for your accountant`, size: 16, bold: true, gap: 2 },
    { text: `${from} to ${to} · made with Crewly on ${new Date().toISOString().slice(0, 10)}`, size: 9, gap: 16 },
    row("Invoiced (before HST)", money(revenue), true),
    row(`Invoices sent`, String(invoices.length)),
    row("Payments received", money(received)),
    row("Expenses (before HST)", money(spent), true),
    row("Payroll (gross, paid pay periods)", money(payroll)),
    row("Profit (invoiced - expenses - payroll)", money(revenue - spent - payroll), true),
    { rule: true, gap: 12 },
    row("HST collected", money(collected)),
    row("HST paid (input tax credits)", money(paidHst)),
    row("Net HST owing", money(collected - paidHst), true),
    ...(noTax ? [{ text: `${noTax} expense${noTax === 1 ? " has" : "s have"} no HST amount on the receipt.`, size: 9, gap: 12 }] : [{ text: "", gap: 8 }]),
    { text: "In this package: invoices (CSV and a PDF each), payments, expenses with receipts, HST summary, payroll for paid pay periods, and CSV files to import into Xero or QuickBooks.", size: 9 },
  ]) });
  files.push({ name: "README.txt", data: `${company.name} - accountant package, ${from} to ${to}\n\nsummary.pdf ............ one-page summary\ninvoices/ ............... invoices.csv and a PDF of each invoice\npayments.csv ............ payments received\nexpenses/ ............... expenses.csv and receipt images\nhst-summary.csv ......... HST collected vs paid\npayroll/ ................ paid pay periods (if any)\nfor-import/ ............. customers.csv and xero-invoices.csv (AccountCode left blank to fill in)\n\nMade with Crewly.\n` });

  onStep("Zipping…");
  return { blob: makeZip(files), counts: { invoices: invoices.length, payments: payments.length, expenses: expenses.length, receipts: Object.keys(receiptName).length } };
}

export const packageName = (account, from, to) => `${safe(account.company.name)}-accountant-${from}-to-${to}.zip`;

// Save to private storage and email the accountant a link that works for 30 days
export async function emailPackage(account, settings, blob, from, to) {
  if (!settings.accountant_email) return { error: "Add your accountant's email first." };
  const path = `${account.company.id}/${Date.now()}-${packageName(account, from, to)}`;
  const up = await supabase.storage.from("exports").upload(path, blob, { contentType: "application/zip" });
  if (up.error) return { error: /bucket|not found/i.test(up.error.message) ? setupMsg("042") : up.error.message };
  const { data, error } = await supabase.storage.from("exports").createSignedUrl(path, 30 * 24 * 3600, { download: packageName(account, from, to) });
  if (error || !data) return { error: "Couldn't make the download link." };
  const who = settings.accountant_name ? `Hi ${settings.accountant_name.split(" ")[0]},` : "Hi,";
  return sendEmail({
    to: settings.accountant_email,
    subject: `${account.company.name}: books for ${from} to ${to}`,
    text: `${who}\n\nHere's everything from ${account.company.name} for ${from} to ${to}: invoices, payments, expenses with receipts, the HST summary and payroll.\n\nThe download link works for 30 days.\n\nThanks!`,
    button: { label: "Download the package (.zip)", url: data.signedUrl },
  });
}

export const lastMonth = () => {
  const d = new Date(); const first = new Date(d.getFullYear(), d.getMonth() - 1, 1); const last = new Date(d.getFullYear(), d.getMonth(), 0);
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return { from: iso(first), to: iso(last), key: iso(first).slice(0, 7) };
};
