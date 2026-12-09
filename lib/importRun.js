// Settings → Import: reading what's already in Crewly and saving an import (database update 051).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { importKey, matchClient } from "@/lib/importAll";
import { phoneKey } from "@/lib/importClients";

const MISSING = /import_id|import_key|imports|import_finish|import_undo|schema cache|does not exist|Could not find the function/;
export const friendly = (e) => (!e ? null : MISSING.test(e.message || "") ? setupMsg("051") : e.message);
const uid = () => Math.random().toString(36).slice(2, 10);

async function all(table, cols, filter) {
  const out = [];
  for (let from = 0; from < 50000; from += 1000) {
    let q = supabase.from(table).select(cols).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) return { rows: out, error };
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { rows: out, error: null };
}

export async function loadImports() {
  const { data, error } = await supabase.from("imports").select("*").order("created_at", { ascending: false }).limit(50);
  return { list: data || [], error: friendly(error) };
}
export async function undoImport(id) {
  const { data, error } = await supabase.rpc("import_undo", { p_import: id });
  return { result: data, error: friendly(error) };
}

// everything the check step needs to know about what's already here
export async function loadContext(kind) {
  const table = { quotes: "quotes", invoices: "invoices", jobs: "jobs", payments: "payments", expenses: "expenses" }[kind];
  const [cus, keys, extra, team] = await Promise.all([
    all("customers", "id, name, phone, email, address, import_key"),
    table ? all(table, "import_key", (q) => q.not("import_key", "is", null)) : Promise.resolve({ rows: [] }),
    kind === "invoices" || kind === "payments" ? all("invoices", "id, number, total, amount_paid, customer_id") : kind === "quotes" ? Promise.resolve({ rows: [] }) : Promise.resolve({ rows: [] }),
    kind === "jobs" ? supabase.from("profiles").select("id, full_name") : Promise.resolve({ data: [] }),
  ]);
  if (keys.error) return { error: friendly(keys.error) };
  return {
    customers: cus.rows, keys: new Set(keys.rows.map((r) => r.import_key)),
    invoices: extra.rows, team: (team && team.data) || [], error: cus.error ? cus.error.message : null,
  };
}

// Sort records into new / already here / problems, and find their clients.
export function checkRecords(kind, recs, ctx, idx, source, { today, services = [] } = {}) {
  const byNum = new Map(ctx.invoices.map((i) => [String(i.number), i]));
  const seen = new Set();
  return recs.map((r) => {
    const key = importKey(source, kind, r);
    const problems = [];
    let state = "new";
    if (key && (ctx.keys.has(key) || seen.has(key))) state = "already";
    if (key) seen.add(key);
    if (kind === "invoices" && r.number && byNum.has(String(r.number)) && state === "new") state = "already";
    let client = null;
    if (["quotes", "invoices", "jobs"].includes(kind)) {
      if (!r.client && !r.email && !r.phone) problems.push("No client name");
      client = matchClient(idx, r, source);
    }
    if (kind === "quotes" || kind === "invoices") {
      if (!r.date) problems.push("Couldn't read the date");
      if (r.total == null || isNaN(r.total)) problems.push("No total");
      if (r.diff && Math.abs(r.diff) > 0.01) problems.push(`Items + tax are $${(r.subtotal + r.tax).toFixed(2)} but the total says $${Number(r.total).toFixed(2)}`);
    }
    if (kind === "jobs" && !r.date && r.status !== "unscheduled") problems.push(`Couldn't read the date "${r.date_raw || ""}"`);
    if (kind === "payments") {
      const inv = byNum.get(String(r.invoice || "").replace(/^#/, ""));
      if (inv) r.invoice_id = inv.id;
      if (r.amount == null || r.amount <= 0) problems.push("No amount");
      if (!inv) problems.push(`No invoice #${r.invoice || "?"} in Crewly (import invoices first)`);
      if (!r.date) problems.push("Couldn't read the date");
    }
    if (kind === "expenses") { if (r.amount == null || r.amount <= 0) problems.push("No amount (refunds and credits are skipped)"); if (!r.date) problems.push("Couldn't read the date"); }
    if (kind === "services" && !r.name) problems.push("No name");
    if (kind === "services" && services.some((s) => s.label.toLowerCase() === String(r.name).toLowerCase()) && state === "new") state = "already";
    return { ...r, client_name: r.client, key, client, problems, state: problems.length && state === "new" ? "problem" : state, skip: false };
  });
}

const svcKey = (services, label) => {
  const l = String(label || "").trim().toLowerCase();
  if (!l) return "";
  const hit = services.find((s) => s.label.toLowerCase() === l || s.key === l) || services.find((s) => l.includes(s.label.toLowerCase()) || s.label.toLowerCase().includes(l));
  return hit ? hit.key : "";
};
const EXP = { fuel: /fuel|gas|petro|esso|shell|diesel/, materials: /material|supplies|parts|home depot|lowe|rona|nursery|soil|mulch/, equipment: /equip|tool|rental|repair|maint/, labour: /labou?r|wage|subcontract|payroll/, insurance: /insur/ };
const METHODS = [["etransfer", /e-?transfer|interac|emt|e transfer/], ["cash", /cash/], ["cheque", /cheque|check|chq/], ["card", /card|visa|master|amex|debit|stripe|square|credit/]];
const payMethod = (m) => { const s = String(m || "").toLowerCase(); for (const [k, re] of METHODS) if (re.test(s)) return k; return "other"; };
const expCat = (c, vendor) => { const s = `${c || ""} ${vendor || ""}`.toLowerCase(); for (const [k, re] of Object.entries(EXP)) if (re.test(s)) return k; return "other"; };

// Save it. onProgress(0..100). Returns { importId, added, clientsAdded, error }.
export async function runImport(account, kind, list, { source, fileName, mapping, createClients, addServices, services, team, remindOld, today, onProgress }) {
  const company_id = account.company.id;
  const me = account.user.id;
  const { data: imp, error: ie } = await supabase.from("imports").insert({ company_id, kind, source, file_name: fileName, mapping: { columns: mapping } }).select("id").single();
  if (ie) return { error: friendly(ie) };
  const importId = imp.id;
  let clientsAdded = 0;

  // 1. clients that aren't in Crewly yet
  if (["quotes", "invoices", "jobs"].includes(kind) && createClients) {
    const need = new Map();
    for (const r of list) {
      if (r.client) continue;
      const k = r.email || phoneKey(r.phone) || `${String(r.client_name || "").toLowerCase()}|${String(r.address || "").toLowerCase()}`;
      if (!need.has(k)) need.set(k, { company_id, created_by: me, name: (r.client_name || r.email || r.phone || "Client").slice(0, 120), phone: r.phone || "", email: r.email || "", address: r.address || "", lead_source: "import", import_id: importId, import_key: r.client_id ? `${source}:client:${r.client_id}` : null });
    }
    const rows = [...need.values()];
    const made = new Map();
    for (let i = 0; i < rows.length; i += 100) {
      const { data, error } = await supabase.from("customers").insert(rows.slice(i, i + 100)).select("id, name, phone, email, address");
      if (error) return { importId, error: friendly(error) };
      for (const c of data || []) made.set(c.email || phoneKey(c.phone) || `${String(c.name).toLowerCase()}|${String(c.address || "").toLowerCase()}`, c);
      clientsAdded += (data || []).length;
    }
    for (const r of list) {
      if (r.client) continue;
      const k = r.email || phoneKey(r.phone) || `${String(r.client_name || "").toLowerCase()}|${String(r.address || "").toLowerCase()}`;
      r.client = made.get(k) || null;
    }
  }

  // 2. new services for jobs
  if (kind === "jobs" && addServices && addServices.length) {
    for (const label of addServices) {
      const { data } = await supabase.from("company_services").insert({ company_id, label: label.slice(0, 40), import_id: importId }).select("id, label").single();
      if (data) services.push({ key: `custom:${data.id}`, label: data.label });
    }
  }

  // services and prices: new service types plus a price in the price book
  if (kind === "services") {
    let added = 0;
    const { data: st } = await supabase.from("company_settings").select("pricing").eq("company_id", company_id).maybeSingle();
    const pricing = (st && st.pricing) || {};
    const book = { ...(pricing.services || {}) };
    for (const r of list) {
      const { data, error } = await supabase.from("company_services").insert({ company_id, label: String(r.name).trim().slice(0, 40), import_id: importId, import_key: r.key }).select("id").single();
      if (error) { if (/duplicate|unique/.test(error.message || "")) continue; return { importId, added, error: friendly(error) }; }
      if (r.price != null) book[`custom:${data.id}`] = { minimum: r.price, description: r.description || "", items: [{ id: uid(), type: "fixed", label: String(r.name).slice(0, 60) + (r.unit ? ` (per ${r.unit})` : ""), price: r.price }], addons: [] };
      added++;
      onProgress && onProgress(Math.round((added / list.length) * 100));
    }
    if (Object.keys(book).length !== Object.keys(pricing.services || {}).length) await supabase.from("company_settings").upsert({ company_id, pricing: { ...pricing, services: book } }, { onConflict: "company_id" });
    await supabase.from("imports").update({ counts: { added } }).eq("id", importId);
    return { importId, added, clientsAdded: 0, error: null };
  }

  // 3. the records
  const base = { company_id, created_by: me, import_id: importId };
  const rows = list.filter((r) => !(["quotes", "invoices", "jobs"].includes(kind) && !r.client)).map((r) => {
    const c = r.client || {};
    if (kind === "quotes") {
      const at = r.date ? `${r.date}T12:00:00` : null;
      return { ...base, import_key: r.key, customer_id: c.id, client_name: c.name || r.client_name, phone: c.phone || r.phone || "", email: c.email || r.email || "", address: r.address || c.address || "",
        title: r.title || (r.number ? `Quote ${r.number}` : "Imported quote"), items: r.items.map((it) => ({ id: uid(), ...it })), subtotal: r.subtotal, tax: r.tax,
        tax_rate: r.subtotal ? Math.round((r.tax / r.subtotal) * 10000) / 10000 : 0, total: r.total, status: r.status, notes: r.notes || "",
        sent_at: r.status === "draft" ? null : at, approved_at: r.status === "accepted" ? at : null, declined_at: r.status === "declined" ? at : null,
        valid_until: r.expires || null, created_at: at || undefined };
    }
    if (kind === "invoices") {
      const at = r.date ? `${r.date}T12:00:00` : null;
      const owing = Math.max(0, r.total - (r.paid || 0));
      const oldOverdue = r.due && r.due < new Date(Date.parse(today) - 60 * 86400000).toISOString().slice(0, 10) && owing > 0;
      return { ...base, import_key: r.key, number: /^\d+$/.test(String(r.number || "")) ? Number(r.number) : undefined, customer_id: c.id, client_name: c.name || r.client_name,
        phone: c.phone || r.phone || "", email: c.email || r.email || "", address: r.address || c.address || "", items: r.items.map((it) => ({ id: uid(), ...it })),
        subtotal: r.subtotal, tax: r.tax, tax_rate: r.subtotal ? Math.round((r.tax / r.subtotal) * 10000) / 10000 : 0, total: r.total, amount_paid: 0,
        status: r.status === "paid" || r.status === "partially_paid" ? "sent" : r.status, notes: [r.notes, r.number && !/^\d+$/.test(r.number) ? `Original invoice #${r.number}` : ""].filter(Boolean).join("\n"),
        issued_at: at, sent_at: r.status === "draft" ? null : at, due_date: r.due || null, reminders_paused: oldOverdue && !remindOld, created_at: at || undefined, _paid: r.paid || 0, _date: r.date };
    }
    if (kind === "jobs") {
      const name = (team.find((t) => String(t.full_name || "").toLowerCase() === String(r.crew || "").trim().toLowerCase()) || team.find((t) => r.crew && String(t.full_name || "").toLowerCase().startsWith(String(r.crew).trim().toLowerCase().split(/[ ,]/)[0])) || null);
      return { ...base, import_key: r.key, customer_id: c.id, customer_name: c.name || r.client_name, address: r.address || c.address || "", service: svcKey(services, r.service) || (r.service ? r.service.slice(0, 80) : ""),
        scheduled_on: r.status === "unscheduled" ? null : r.date, start_time: r.time || null, end_on: r.end && r.end > r.date ? r.end : null, crew_ids: name ? [name.id] : [],
        status: r.status, price: r.price, notes: [r.notes, r.crew && !name ? `Crew: ${r.crew}` : "", r.number ? `Imported job ${r.number}` : ""].filter(Boolean).join("\n"),
        completed_at: r.status === "done" && r.date ? `${r.date}T17:00:00` : null };
    }
    if (kind === "payments") {
      return { ...base, import_key: r.key, invoice_id: r.invoice_id, amount: r.amount, paid_on: r.date, method: payMethod(r.method), note: [r.method && payMethod(r.method) === "other" ? r.method : "", r.reference, "Imported"].filter(Boolean).join(" · ") };
    }
    if (kind === "expenses") {
      const tax = r.tax || 0;
      return { ...base, import_key: r.key, amount: r.amount, subtotal: Math.round((r.amount - tax) * 100) / 100, tax, vendor: (r.vendor || "").slice(0, 120), category: expCat(r.category, r.vendor),
        description: [r.notes, r.category && expCat(r.category, r.vendor) === "other" ? r.category : ""].filter(Boolean).join(" · ").slice(0, 500), spent_on: r.date, status: "approved" };
    }
    return null;
  }).filter(Boolean);

  const table = { quotes: "quotes", invoices: "invoices", jobs: "jobs", payments: "payments", expenses: "expenses" }[kind];
  let added = 0;
  const paidLater = [];
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const clean = chunk.map(({ _paid, _date, ...x }) => x);
    let { data, error } = await supabase.from(table).insert(clean).select("id");
    if (error && kind === "expenses" && /column/.test(error.message || "")) ({ data, error } = await supabase.from(table).insert(clean.map(({ subtotal, tax, vendor, status, ...x }) => x)).select("id"));
    if (error) {
      await supabase.from("imports").update({ counts: { added, clients_added: clientsAdded, stopped: error.message } }).eq("id", importId);
      return { importId, added, clientsAdded, error: `Stopped after ${added}: ${friendly(error)}` };
    }
    // invoices that were already (partly) paid: one "paid before import" payment each, so the balance is right
    if (kind === "invoices") (data || []).forEach((d, j) => { if (chunk[j]._paid > 0) paidLater.push({ ...base, import_key: `${chunk[j].import_key || d.id}:paid`, invoice_id: d.id, amount: chunk[j]._paid, paid_on: chunk[j]._date, method: "other", note: "Paid before import" }); });
    added += (data || []).length;
    onProgress && onProgress(Math.round(((i + chunk.length) / rows.length) * 100));
  }
  for (let i = 0; i < paidLater.length; i += 100) await supabase.from("payments").insert(paidLater.slice(i, i + 100));

  await supabase.rpc("import_finish", { p_import: importId });
  await supabase.from("imports").update({ counts: { added, clients_added: clientsAdded, skipped: list.length - rows.length } }).eq("id", importId);
  return { importId, added, clientsAdded, error: null };
}

// payments replace a "paid before import" lump for the same invoice, so nothing is counted twice
export async function clearPaidBefore(invoiceIds) {
  for (let i = 0; i < invoiceIds.length; i += 100) {
    await supabase.from("payments").delete().in("invoice_id", invoiceIds.slice(i, i + 100)).eq("note", "Paid before import");
  }
}
