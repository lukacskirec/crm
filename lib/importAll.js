// Settings → Import: quotes, invoices, jobs, payments, expenses and services from Jobber, Housecall Pro,
// QuickBooks, Square, Wave, FreshBooks or a spreadsheet. Pure helpers here (tested on their own);
// the screens are in components/ImportCenter.jsx. Clients use the existing importer (lib/importClients.js).
import { parseCsv, parseXlsx, unzip, phoneKey } from "@/lib/importClients";

// ---------- reading files (CSV, Excel, or a ZIP of CSVs like Jobber's export) ----------
export async function readAny(file) {
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".zip")) {
    const zip = await unzip(await file.arrayBuffer());
    const csvs = zip.names.filter((n) => /\.csv$/i.test(n) && !/__MACOSX/.test(n));
    if (!csvs.length) throw new Error("That ZIP has no CSV files in it.");
    return { zip: { names: csvs, read: async (n) => parseCsv(await zip.text(n)) } };
  }
  if (name.endsWith(".xlsx")) return { rows: await parseXlsx(await file.arrayBuffer()) };
  if (name.endsWith(".xls")) throw new Error("That's an old Excel file (.xls). Open it and save as .xlsx or CSV, then upload again.");
  return { rows: parseCsv(await file.text()) };
}
// in a ZIP, the file that most likely holds this kind
export function pickFromZip(names, kind) {
  const want = { quotes: /quote|estimate/i, invoices: /invoice/i, jobs: /job|visit|appointment|work.?order/i, payments: /payment|receipt|transaction/i, expenses: /expense|bill|purchase/i, services: /product|service|item/i }[kind];
  return names.find((n) => want && want.test(n.split("/").pop())) || "";
}

// ---------- which app it came from (just for labels and import keys) ----------
export function detectSource(headers) {
  const h = headers.map((x) => String(x || "").toLowerCase()).join("|");
  if (/jobber|client first name|visit|j-?id/.test(h)) return "jobber";
  if (/housecall|hcp|job #/.test(h)) return "housecall";
  if (/qbo|quickbooks|customer:job|txn|transaction type|memo\/description|product\/service|invoice no\b|open balance/.test(h)) return "quickbooks";
  if (/square|itemization|gross sales/.test(h)) return "square";
  if (/wave|invoice number.*customer|account name/.test(h)) return "wave";
  if (/freshbooks|client name.*invoice #/.test(h)) return "freshbooks";
  return "spreadsheet";
}
export const SOURCES = { jobber: "Jobber", housecall: "Housecall Pro", quickbooks: "QuickBooks", square: "Square", wave: "Wave", freshbooks: "FreshBooks", spreadsheet: "Spreadsheet" };

// ---------- columns for each kind ----------
const CLIENT_FIELDS = [
  ["client_id", "Client ID (from the other app)", /^(client|customer) ?(id|#|number)$|^(client|customer)_id$/],
  ["client", "Client name", /^(client|customer|client name|customer name|bill to|billed to|name|contact|customer:job|display name)$/],
  ["email", "Client email", /e-?mail/],
  ["phone", "Client phone", /(phone|mobile|cell)/],
  ["address", "Address", /(service address|property address|job address|^address|street|location)/],
];
export const KINDS = {
  quotes: {
    label: "Quotes", one: "quote", template: "quote_number,date,client_name,client_email,client_phone,address,title,item,quantity,unit_price,tax,total,status,expires,notes",
    example: "EXAMPLE,2026-03-01,Mary Smith,mary@example.com,905-555-0100,12 Elm St Aurora,Spring start-up,Sprinkler start-up,1,89,11.57,100.57,approved,2026-03-31,",
    fields: [["number", "Quote number", /^(quote|estimate) ?(#|no|number|num)$|^(quote|estimate)$|^#$|^number$|^doc ?(number|#)$/], ["date", "Date", /^(date|created|created at|issued|issue date|quote date|estimate date|sent)$/],
      ...CLIENT_FIELDS, ["title", "Title / job", /^(title|job title|subject|project|summary|description)$/],
      ["item", "Line item", /(line item|item|product|service|line description|^name$)/], ["qty", "Quantity", /^(qty|quantity|units?)$/], ["price", "Unit price", /(unit price|rate|unit cost|^price$)/], ["line_total", "Line total", /(line total|line amount|^amount$)/],
      ["subtotal", "Subtotal", /subtotal/], ["tax", "Tax", /^(tax|hst|gst|sales tax|tax amount)$/], ["total", "Total", /^(total|quote total|estimate total|grand total|amount due)$/],
      ["status", "Status", /status|stage/], ["expires", "Expires", /(expir|valid until)/], ["notes", "Notes", /(note|message|memo|comment)/]],
    required: ["client", "total"],
  },
  invoices: {
    label: "Invoices", one: "invoice", template: "invoice_number,issue_date,due_date,client_name,client_email,client_phone,address,item,quantity,unit_price,tax,total,amount_paid,status,quote_number,notes",
    example: "EXAMPLE,2026-03-05,2026-03-19,Mary Smith,mary@example.com,905-555-0100,12 Elm St Aurora,Sprinkler start-up,1,89,11.57,100.57,0,sent,,",
    fields: [["number", "Invoice number", /^(invoice|inv) ?(#|no|number|num)$|^(invoice|inv)$|^#$|^number$|^doc ?(number|#)$|^num$/], ["date", "Issue date", /^(date|issue date|issued|invoice date|created|created at|sent|txn date)$/],
      ["due", "Due date", /(due date|^due$|due on)/], ...CLIENT_FIELDS,
      ["item", "Line item", /(line item|item|product|service|line description|^name$)/], ["qty", "Quantity", /^(qty|quantity|units?)$/], ["price", "Unit price", /(unit price|rate|unit cost|^price$)/], ["line_total", "Line total", /(line total|line amount|^amount$)/],
      ["subtotal", "Subtotal", /subtotal/], ["tax", "Tax", /^(tax|hst|gst|sales tax|tax amount)$/], ["total", "Total", /^(total|invoice total|grand total|total amount)$/],
      ["paid", "Amount paid", /(amount paid|^paid$|payments?$|total paid)/], ["balance", "Balance owing", /(balance|amount due|open balance|outstanding)/],
      ["status", "Status", /status/], ["quote_number", "Quote number", /(quote|estimate) ?(#|no|number)/], ["notes", "Notes", /(note|message|memo|comment)/]],
    required: ["client", "total"],
  },
  jobs: {
    label: "Jobs and visits", one: "job", template: "job_number,date,start_time,end_date,client_name,client_email,client_phone,address,service,crew,status,price,notes",
    example: "EXAMPLE,2026-04-12,09:00,,Mary Smith,mary@example.com,905-555-0100,12 Elm St Aurora,Sprinkler start-up,Derek,done,89,",
    fields: [["number", "Job number", /^(job|visit|work order|wo) ?(#|no|number|id)$|^(job|visit)$|^#$|^number$|^id$/], ["date", "Date", /^(date|start date|visit date|scheduled|scheduled date|start|starts|job date|completed)$/],
      ["time", "Start time", /(start time|^time$|arrival)/], ["end", "End date", /(end date|^end$|ends|finish)/], ...CLIENT_FIELDS,
      ["service", "Service", /(service|job type|type|title|line item|description)/], ["crew", "Crew", /(crew|assigned|team|technician|employee)/],
      ["status", "Status", /status|stage/], ["price", "Price", /^(price|total|amount|job total|revenue)$/], ["notes", "Notes", /(note|instruction|comment)/]],
    required: ["client", "date"],
  },
  payments: {
    label: "Payments", one: "payment", template: "date,amount,method,invoice_number,reference,client_name",
    example: "EXAMPLE,2026-03-20,100.57,e-transfer,1042,REF123,Mary Smith",
    fields: [["date", "Date", /^(date|paid on|payment date|received|txn date|created)$/], ["amount", "Amount", /^(amount|payment|paid|total|payment amount|amount paid)$/],
      ["method", "Method", /(method|type|payment type|tender)/], ["invoice", "Invoice number", /(invoice|inv) ?(#|no|number)?/], ["reference", "Reference", /(reference|ref|memo|note|cheque|check|confirmation)/],
      ["client", "Client name", /^(client|customer|client name|customer name|name|received from)$/]],
    required: ["amount", "invoice"],
  },
  expenses: {
    label: "Expenses", one: "expense", template: "date,vendor,category,amount,tax,notes",
    example: "EXAMPLE,2026-03-02,Home Depot,materials,113.00,13.00,Valves and fittings",
    fields: [["date", "Date", /^(date|txn date|spent|purchase date|created)$/], ["vendor", "Vendor", /(vendor|payee|supplier|merchant|store|name)/],
      ["category", "Category", /(category|account|type|expense type)/], ["amount", "Amount (with tax)", /^(amount|total|total amount|amount paid|cost)$/],
      ["tax", "Tax", /^(tax|hst|gst|sales tax)$/], ["notes", "Notes", /(note|memo|description|details)/]],
    required: ["amount"],
  },
  services: {
    label: "Services and prices", one: "service", template: "name,price,unit,description",
    example: "EXAMPLE,Sprinkler start-up,89,visit,Turn on and test each zone",
    fields: [["name", "Service name", /^(name|item|product|service|item name|product\/service)$/], ["price", "Price", /(price|rate|sales price|amount)/],
      ["unit", "Unit", /^(unit|per|uom)$/], ["description", "Description", /(description|details|sales description)/]],
    required: ["name"],
  },
};

export function guessColumns(kind, headers) {
  const used = new Set();
  return headers.map((h) => {
    const k = String(h || "").trim().toLowerCase().replace(/[_.]+/g, " ").replace(/\s+/g, " ");
    for (const [f, , re] of KINDS[kind].fields) {
      if (!used.has(f) && re.test(k)) { used.add(f); return f; }
    }
    return "";
  });
}
const mapKey = (kind, headers) => `import_map_${kind}_${headers.map((h) => String(h || "").trim().toLowerCase()).join("|").slice(0, 300)}`;
export function rememberedColumns(kind, headers) {
  try { const v = JSON.parse(localStorage.getItem(mapKey(kind, headers)) || "null"); return Array.isArray(v) && v.length === headers.length ? v : null; } catch { return null; }
}
export function rememberColumns(kind, headers, mapping) {
  try { localStorage.setItem(mapKey(kind, headers), JSON.stringify(mapping)); } catch { /* private mode */ }
}

// ---------- values ----------
export function money(v) {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/[$\s]/g, ""));
  s = s.replace(/[^\d.,]/g, "");
  // 1.234,50 or 12,50 (comma for cents) → 1234.50; otherwise commas are thousands
  if (s.lastIndexOf(",") > s.lastIndexOf(".") && /,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!s || isNaN(Number(s))) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return neg ? -n : n;
}
const MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, "0");
const ok = (y, m, d) => (y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null);
const yr = (y) => (y < 100 ? 2000 + y : y);
// Excel stores dates as days since 1899-12-30
const excelDay = (n) => { const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return ok(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };

// How slash dates are written in this file: "mdy", "dmy", or "ask" when every one could be either.
export function dateOrder(values) {
  let mdy = false; let dmy = false; let any = false;
  for (const v of values) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(String(v || "").trim());
    if (!m) continue;
    any = true;
    if (Number(m[1]) > 12) dmy = true;
    if (Number(m[2]) > 12) mdy = true;
  }
  if (!any) return "mdy";
  if (dmy && !mdy) return "dmy";
  if (mdy && !dmy) return "mdy";
  return mdy && dmy ? "mdy" : "ask";
}
export function parseDate(v, order = "mdy") {
  const s = String(v || "").trim();
  if (!s) return null;
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return ok(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(s))) return ok(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s))) return order === "dmy" ? ok(yr(+m[3]), +m[2], +m[1]) : ok(yr(+m[3]), +m[1], +m[2]);
  if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(s)) && MONTH[m[1].slice(0, 4).toLowerCase().replace(/t$/, "")] ) return ok(+m[3], MONTH[m[1].slice(0, 3).toLowerCase()], +m[2]);
  if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(s)) && MONTH[m[1].slice(0, 3).toLowerCase()]) return ok(+m[3], MONTH[m[1].slice(0, 3).toLowerCase()], +m[2]);
  if ((m = /^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})/i.exec(s)) && MONTH[m[2].slice(0, 3).toLowerCase()]) return ok(+m[3], MONTH[m[2].slice(0, 3).toLowerCase()], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return excelDay(Math.floor(Number(s)));
  return null;
}
export function parseTime(v) {
  const s = String(v || "").trim().toLowerCase();
  const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/.exec(s);
  if (!m || !s) return null;
  let h = Number(m[1]); const min = Number(m[2] || 0);
  if (m[3] && m[3].startsWith("p") && h < 12) h += 12;
  if (m[3] && m[3].startsWith("a") && h === 12) h = 0;
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}

export function quoteStatus(v) {
  const s = String(v || "").toLowerCase();
  if (/approv|accept|won|convert|sold|signed/.test(s)) return "accepted";
  if (/declin|reject|lost|archiv|cancel/.test(s)) return "declined";
  if (/draft|new|open|not sent/.test(s)) return "draft";
  return "sent";
}
export function jobStatus(v, date, today) {
  const s = String(v || "").toLowerCase();
  if (/complete|done|finish|closed|invoiced|paid/.test(s)) return "done";
  if (/cancel/.test(s)) return "cancelled";
  if (/progress|started|active/.test(s)) return "in_progress";
  if (/hold/.test(s)) return "on_hold";
  if (/unsched|to be scheduled|requires/.test(s)) return "unscheduled";
  if (!s && date && date < today) return "done";
  return date ? "scheduled" : "unscheduled";
}
export function invoiceStatus(v, total, paid, due, today) {
  const s = String(v || "").toLowerCase();
  if (/void|cancel/.test(s)) return "void";
  if (/draft/.test(s)) return "draft";
  if (total > 0 && paid >= total - 0.005) return "paid";
  if (paid > 0) return "partially_paid";
  if (due && due < today) return "overdue";
  return "sent";
}

// ---------- rows → records ----------
const isExample = (r) => r.some((v) => String(v || "").trim().toUpperCase() === "EXAMPLE");
const getter = (row, mapping) => (f) => mapping.map((m, j) => (m === f ? String(row[j] ?? "").trim() : "")).filter(Boolean).join(" ").trim();

// Turn the file into records for one kind. Quotes and invoices with one row per line item are grouped by number.
export function buildRecords(kind, rows, mapping, { order = "mdy", today = new Date().toISOString().slice(0, 10) } = {}) {
  const body = rows.slice(1).map((r, i) => ({ r, n: i + 2 })).filter(({ r }) => !isExample(r) && r.some((v) => String(v || "").trim()));
  const out = [];
  if (kind === "quotes" || kind === "invoices") {
    const byNum = new Map();
    for (const { r, n } of body) {
      const g = getter(r, mapping);
      const num = g("number");
      const key = num || `row${n}`;
      let rec = byNum.get(key);
      if (!rec) {
        rec = { rows: [n], number: num, date: parseDate(g("date"), order), due: parseDate(g("due"), order), expires: parseDate(g("expires"), order),
          client_id: g("client_id"), client: g("client"), email: g("email").toLowerCase(), phone: g("phone"), address: g("address"), title: g("title"),
          status_raw: g("status"), quote_number: g("quote_number"), notes: g("notes"), items: [],
          subtotal: money(g("subtotal")), tax: money(g("tax")), total: money(g("total")), paid: money(g("paid")), balance: money(g("balance")) };
        byNum.set(key, rec);
        out.push(rec);
      } else {
        rec.rows.push(n);
        for (const f of ["subtotal", "tax", "total", "paid", "balance"]) if (rec[f] == null) rec[f] = money(g(f));
      }
      // one row per line item: remember every total and tax seen, to work out the real ones below
      (rec.totals = rec.totals || []).push(money(g("total")));
      (rec.taxes = rec.taxes || []).push(money(g("tax")));
      (rec.balances = rec.balances || []).push(money(g("balance")));
      const item = g("item");
      const qty = money(g("qty"));
      const price = money(g("price"));
      const lt = money(g("line_total"));
      if (item || price != null || lt != null) {
        const q = qty == null || qty === 0 ? 1 : qty;
        const p = price != null ? price : lt != null ? Math.round((lt / q) * 100) / 100 : 0;
        rec.items.push({ description: item || "Item", qty: q, price: p });
      }
    }
    for (const rec of out) {
      const itemsSum = Math.round(rec.items.reduce((s, it) => s + it.qty * it.price, 0) * 100) / 100;
      if (rec.rows.length > 1) {
        // totals either repeat on every line (use it) or add up line by line (use the biggest); tax follows
        const tots = (rec.totals || []).filter((x) => x != null);
        const taxes = (rec.taxes || []).filter((x) => x != null);
        const bals = (rec.balances || []).filter((x) => x != null);
        if (tots.length) rec.total = Math.max(...tots);
        if (bals.length) rec.balance = new Set(bals).size === 1 ? bals[0] : Math.max(...bals);
        if (rec.subtotal == null && itemsSum) rec.subtotal = itemsSum;
        if (taxes.length && new Set(taxes).size === 1 && rec.subtotal != null && Math.abs(rec.subtotal + taxes[0] - rec.total) < 0.011) rec.tax = taxes[0];
        else if (taxes.length && rec.subtotal != null && Math.abs(rec.subtotal + taxes.reduce((a, b) => a + b, 0) - rec.total) < 0.011) rec.tax = Math.round(taxes.reduce((a, b) => a + b, 0) * 100) / 100;
        else if (rec.subtotal != null && rec.total != null) rec.tax = Math.max(0, Math.round((rec.total - rec.subtotal) * 100) / 100);
      }
      delete rec.totals; delete rec.taxes; delete rec.balances;
      if (!rec.items.length) rec.items = [{ description: rec.title || "Imported total", qty: 1, price: rec.subtotal != null ? rec.subtotal : rec.total != null ? Math.round(((rec.total || 0) - (rec.tax || 0)) * 100) / 100 : 0 }];
      if (rec.subtotal == null) rec.subtotal = rec.items.length && itemsSum ? itemsSum : rec.total != null ? Math.round(((rec.total || 0) - (rec.tax || 0)) * 100) / 100 : 0;
      if (rec.tax == null) rec.tax = rec.total != null ? Math.max(0, Math.round((rec.total - rec.subtotal) * 100) / 100) : 0;
      if (rec.total == null) rec.total = Math.round((rec.subtotal + rec.tax) * 100) / 100;
      // money check: items + tax should equal the total (within a cent)
      rec.diff = Math.round((rec.subtotal + rec.tax - rec.total) * 100) / 100;
      if (kind === "invoices") {
        if (rec.paid == null && rec.balance != null) rec.paid = Math.max(0, Math.round((rec.total - rec.balance) * 100) / 100);
        if (rec.paid == null) rec.paid = 0;
        rec.status = invoiceStatus(rec.status_raw, rec.total, rec.paid, rec.due, today);
      } else rec.status = quoteStatus(rec.status_raw);
    }
    return out;
  }
  for (const { r, n } of body) {
    const g = getter(r, mapping);
    if (kind === "jobs") {
      const date = parseDate(g("date"), order);
      out.push({ rows: [n], number: g("number"), date, time: parseTime(g("time")), end: parseDate(g("end"), order), client_id: g("client_id"), client: g("client"),
        email: g("email").toLowerCase(), phone: g("phone"), address: g("address"), service: g("service"), crew: g("crew"), status: jobStatus(g("status"), date, today),
        price: money(g("price")), notes: g("notes"), date_raw: g("date") });
    } else if (kind === "payments") {
      out.push({ rows: [n], date: parseDate(g("date"), order), amount: money(g("amount")), method: g("method"), invoice: g("invoice").replace(/^#/, ""), reference: g("reference"), client: g("client") });
    } else if (kind === "expenses") {
      out.push({ rows: [n], date: parseDate(g("date"), order), vendor: g("vendor"), category: g("category"), amount: money(g("amount")), tax: money(g("tax")), notes: g("notes") });
    } else if (kind === "services") {
      out.push({ rows: [n], name: g("name"), price: money(g("price")), unit: g("unit"), description: g("description") });
    }
  }
  return out;
}

// ---------- matching clients ----------
export function clientIndex(customers) {
  const byKey = new Map(); const byEmail = new Map(); const byPhone = new Map(); const byNameAddr = new Map(); const byName = new Map();
  for (const c of customers) {
    if (c.import_key) byKey.set(c.import_key, c);
    if (c.email) byEmail.set(String(c.email).toLowerCase(), c);
    if (phoneKey(c.phone).length >= 10) byPhone.set(phoneKey(c.phone), c);
    const nm = String(c.name || "").trim().toLowerCase();
    if (nm) {
      byNameAddr.set(`${nm}|${String(c.address || "").trim().toLowerCase()}`, c);
      byName.set(nm, byName.has(nm) ? null : c); // only when the name is unique
    }
  }
  return { byKey, byEmail, byPhone, byNameAddr, byName };
}
// client ID from the same app → email → phone → exact name + address (→ exact name when it's the only one)
export function matchClient(idx, rec, source) {
  if (rec.client_id && idx.byKey.has(`${source}:client:${rec.client_id}`)) return idx.byKey.get(`${source}:client:${rec.client_id}`);
  if (rec.email && idx.byEmail.has(rec.email)) return idx.byEmail.get(rec.email);
  if (phoneKey(rec.phone).length >= 10 && idx.byPhone.has(phoneKey(rec.phone))) return idx.byPhone.get(phoneKey(rec.phone));
  const nm = String(rec.client || "").trim().toLowerCase();
  if (nm && idx.byNameAddr.has(`${nm}|${String(rec.address || "").trim().toLowerCase()}`)) return idx.byNameAddr.get(`${nm}|${String(rec.address || "").trim().toLowerCase()}`);
  if (nm && !rec.address && idx.byName.get(nm)) return idx.byName.get(nm);
  return null;
}

export const importKey = (source, kind, rec) => {
  const k = { quotes: "quote", invoices: "invoice", jobs: "job", payments: "payment", expenses: "expense", services: "service" }[kind];
  if (kind === "payments") return `${source}:payment:${rec.invoice}|${rec.date}|${rec.amount}|${rec.reference || ""}`;
  if (kind === "expenses") return `${source}:expense:${rec.date}|${rec.vendor}|${rec.amount}`;
  if (kind === "services") return `${source}:service:${String(rec.name || "").toLowerCase()}`;
  if (kind === "jobs" && !rec.number) return `${source}:job:${rec.client}|${rec.date}|${rec.time || ""}|${rec.service}`.toLowerCase();
  return rec.number ? `${source}:${k}:${rec.number}` : null;
};

// a CSV template for a kind (with one EXAMPLE row the importer skips)
export const templateCsv = (kind) => `${KINDS[kind].template}\n${KINDS[kind].example}\n`;
