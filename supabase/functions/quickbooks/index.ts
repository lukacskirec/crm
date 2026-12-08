// quickbooks — connect a company's own QuickBooks Online and keep it up to date (database update 042).
// Called with the signed-in person's token. Owners connect/disconnect and change mappings; managers can
// see status and press "Sync now".
//   { action: "status" }                          -> connection (never tokens), settings, which keys are set
//   { action: "connect_url", environment }        -> Intuit sign-in URL (environment: "sandbox" | "production")
//   { action: "callback", code, state, realmId }  -> finishes connecting (called by /accounting/quickbooks)
//   { action: "disconnect" }
//   { action: "lists" }                           -> items, accounts, tax codes, payment methods, employees
//   { action: "qb_customers" }                    -> QuickBooks customers (for "Match clients")
//   { action: "match", pairs: [{customer_id, qb_id}] }
//   { action: "sync_all", force? }                -> sends what's new or changed; { done, errors, more }
//   { action: "retry", entity, key }
// Secrets: QB_CLIENT_ID / QB_CLIENT_SECRET (production keys), QB_DEV_CLIENT_ID / QB_DEV_CLIENT_SECRET
// (development keys, sandbox companies), optional QB_REDIRECT_URI.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json" } });

const API = { sandbox: "https://sandbox-quickbooks.api.intuit.com", production: "https://quickbooks.api.intuit.com" };
const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const MINOR = "75";
const REDIRECT = () => Deno.env.get("QB_REDIRECT_URI") || "https://crm-lb-b1fc.vercel.app/accounting/quickbooks";

type Env = "sandbox" | "production";
const creds = (env: Env) => env === "sandbox"
  ? [Deno.env.get("QB_DEV_CLIENT_ID") || "", Deno.env.get("QB_DEV_CLIENT_SECRET") || ""]
  : [Deno.env.get("QB_CLIENT_ID") || "", Deno.env.get("QB_CLIENT_SECRET") || ""];
const basic = (env: Env) => { const [id, secret] = creds(env); return "Basic " + btoa(`${id}:${secret}`); };

function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const first = Object.values(keys)[0];
    if (typeof first === "string" && first) return first;
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

class Plain extends Error {}   // an error that's already in plain words for the person
const q = (s: string) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const money = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const day = (s: unknown) => String(s || "").slice(0, 10);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let input: Record<string, any> = {};
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: u } = await asUser.auth.getUser();
  if (!u || !u.user) return json({ error: "Please sign in again." }, 401);
  const admin = createClient(url, adminKey(), { auth: { persistSession: false } });
  const { data: me } = await admin.from("profiles").select("id, company_id, role, full_name").eq("id", u.user.id).maybeSingle();
  if (!me || !me.company_id) return json({ error: "No company on this account." }, 403);
  const cid: string = me.company_id;
  const owner = me.role === "owner";
  const manager = owner || me.role === "manager";
  if (!manager) return json({ error: "Only owners and managers can use accounting." }, 403);

  const action = String(input.action || "");
  const ownerOnly = ["connect_url", "callback", "disconnect", "match"];
  if (ownerOnly.includes(action) && !owner) return json({ error: "Only the owner can do that." }, 403);

  // ---------- settings & connection ----------
  async function settings() {
    const { data } = await admin.from("accounting_settings").select("*").eq("company_id", cid).maybeSingle();
    return data || { company_id: cid, mode: "none", sync: { customers: true, invoices: true, payments: true, expenses: true, time: false }, mappings: {} };
  }
  async function connection() {
    const { data } = await admin.from("quickbooks_connections").select("*").eq("company_id", cid).maybeSingle();
    return data;
  }

  async function refresh(c: any) {
    const r = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { Authorization: basic(c.environment), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: c.refresh_token }),
    });
    const t = await r.json().catch(() => ({}));
    if (!r.ok || !t.access_token) {
      await admin.from("quickbooks_connections").update({ last_error: "QuickBooks needs to be connected again (the sign-in expired)." }).eq("company_id", cid);
      throw new Plain("QuickBooks needs to be connected again. Tap Connect to QuickBooks.");
    }
    const patch = {
      access_token: t.access_token, refresh_token: t.refresh_token || c.refresh_token,
      access_expires_at: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString(),
      refresh_expires_at: t.x_refresh_token_expires_in ? new Date(Date.now() + Number(t.x_refresh_token_expires_in) * 1000).toISOString() : c.refresh_expires_at,
      last_error: "",
    };
    await admin.from("quickbooks_connections").update(patch).eq("company_id", cid);
    return { ...c, ...patch };
  }

  let conn: any = null;
  // one QuickBooks API call; refreshes the sign-in when needed, turns QuickBooks errors into plain words
  async function qb(method: string, path: string, body?: unknown, raw?: BodyInit, contentType?: string): Promise<any> {
    if (!conn) throw new Plain("QuickBooks isn't connected.");
    if (new Date(conn.access_expires_at).getTime() < Date.now() + 5 * 60 * 1000) conn = await refresh(conn);
    for (let attempt = 0; attempt < 2; attempt++) {
      const sep = path.includes("?") ? "&" : "?";
      const r = await fetch(`${API[conn.environment as Env]}/v3/company/${conn.realm_id}/${path}${sep}minorversion=${MINOR}`, {
        method,
        headers: { Authorization: `Bearer ${conn.access_token}`, Accept: "application/json", ...(raw ? (contentType ? { "Content-Type": contentType } : {}) : { "Content-Type": "application/json" }) },
        body: raw || (body ? JSON.stringify(body) : undefined),
      });
      if (r.status === 401 && attempt === 0) { conn = await refresh(conn); continue; }
      const data = await r.json().catch(() => ({}));
      if (r.ok && !data.Fault) return data;
      const e = (data.Fault && data.Fault.Error && data.Fault.Error[0]) || {};
      const err = new Plain(plainError(String(e.code || r.status), String(e.Message || ""), String(e.Detail || "")));
      (err as any).code = String(e.code || r.status);
      throw err;
    }
    throw new Plain("QuickBooks didn't answer. Try again.");
  }
  const query = async (sql: string) => (await qb("GET", `query?query=${encodeURIComponent(sql)}`)).QueryResponse || {};

  function plainError(code: string, msg: string, detail: string): string {
    if (code === "6240") return "QuickBooks already has someone with that name.";
    if (code === "610") return "That record was deleted in QuickBooks.";
    if (code === "5010") return "It was changed in QuickBooks at the same time. Retrying fixes it.";
    if (code === "3200" || code === "401") return "QuickBooks needs to be connected again.";
    if (code === "3100" || code === "403") return "This QuickBooks user isn't allowed to do that. The person who connected needs to be a QuickBooks admin.";
    if (code === "6000" && /inactive/i.test(detail)) return "QuickBooks says that customer or item is inactive. Make it active in QuickBooks.";
    if (code === "6000" && /tax/i.test(detail)) return "QuickBooks didn't accept the tax code. Check the HST tax codes in Settings → Accounting.";
    const d = (detail || msg).replace(/\s+/g, " ").trim();
    return d ? `QuickBooks says: ${d.slice(0, 220)}` : "QuickBooks refused it.";
  }

  // ---------- links & log ----------
  async function links(entity: string) {
    const { data } = await admin.from("quickbooks_links").select("record_key, qb_id, sync_token, synced_at").eq("company_id", cid).eq("entity", entity);
    return new Map((data || []).map((l: any) => [l.record_key, l]));
  }
  async function link(entity: string, key: string, qbId: string, syncToken = "0") {
    await admin.from("quickbooks_links").upsert({ company_id: cid, entity, record_key: key, qb_id: String(qbId), sync_token: String(syncToken), realm_id: conn.realm_id, synced_at: new Date().toISOString() }, { onConflict: "company_id,entity,record_key" });
  }
  async function unlink(entity: string, key: string) {
    await admin.from("quickbooks_links").delete().eq("company_id", cid).eq("entity", entity).eq("record_key", key);
  }
  async function log(entity: string, key: string, label: string, act: string, status: "ok" | "error", qbId = "", message = "") {
    let attempts = 1;
    if (status === "error") {
      const { data } = await admin.from("sync_log").select("attempts, status").eq("company_id", cid).eq("entity", entity).eq("record_key", key).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (data && data.status === "error") attempts = (data.attempts || 1) + 1;
    }
    await admin.from("sync_log").insert({ company_id: cid, entity, record_key: key, label: label.slice(0, 120), action: act, status, qb_id: qbId, message: message.slice(0, 300), attempts });
  }
  // skip records that failed in the last 10 minutes (unless "Sync now" / "Retry")
  async function recentErrors() {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data } = await admin.from("sync_log").select("entity, record_key, status, created_at").eq("company_id", cid).gte("created_at", since).order("created_at", { ascending: false }).limit(500);
    const latest = new Map<string, string>();
    for (const r of data || []) { const k = `${r.entity}:${r.record_key}`; if (!latest.has(k)) latest.set(k, r.status); }
    return new Set([...latest].filter(([, s]) => s === "error").map(([k]) => k));
  }

  // ---------- customers ----------
  async function customerBody(c: { name: string; email?: string; phone?: string; address?: string; company?: string }) {
    const b: any = { DisplayName: (c.name || "Client").trim().slice(0, 100) };
    if (c.company) b.CompanyName = String(c.company).slice(0, 100);
    if (c.email) b.PrimaryEmailAddr = { Address: String(c.email).trim() };
    if (c.phone) b.PrimaryPhone = { FreeFormNumber: String(c.phone).slice(0, 30) };
    if (c.address) b.BillAddr = { Line1: String(c.address).slice(0, 500) };
    return b;
  }
  // create or update one customer; finds an existing QuickBooks customer with the same name instead of duplicating
  async function pushCustomer(key: string, c: any, existing?: any): Promise<string> {
    const body = await customerBody(c);
    if (existing) {
      try {
        const cur = (await qb("GET", `customer/${existing.qb_id}`)).Customer;
        const res = (await qb("POST", "customer", { ...body, Id: cur.Id, SyncToken: cur.SyncToken, sparse: true })).Customer;
        await link("customer", key, res.Id, res.SyncToken);
        return res.Id;
      } catch (e) {
        if ((e as any).code !== "610") throw e;
        await unlink("customer", key); // deleted in QuickBooks: make it again
      }
    }
    try {
      const res = (await qb("POST", "customer", body)).Customer;
      await link("customer", key, res.Id, res.SyncToken);
      return res.Id;
    } catch (e) {
      if ((e as any).code !== "6240") throw e;
      const found = (await query(`select Id, SyncToken from Customer where DisplayName = '${q(body.DisplayName)}'`)).Customer;
      if (found && found[0]) { await link("customer", key, found[0].Id, found[0].SyncToken); return found[0].Id; }
      // the name belongs to a vendor or employee in QuickBooks
      const res = (await qb("POST", "customer", { ...body, DisplayName: `${body.DisplayName} (client)` })).Customer;
      await link("customer", key, res.Id, res.SyncToken);
      return res.Id;
    }
  }
  async function customerForInvoice(inv: any, cLinks: Map<string, any>): Promise<string> {
    if (inv.customer_id) {
      const l = cLinks.get(inv.customer_id);
      if (l) return l.qb_id;
      const { data: c } = await admin.from("customers").select("*").eq("id", inv.customer_id).maybeSingle();
      if (c) { const id = await pushCustomer(c.id, c); cLinks.set(c.id, { qb_id: id }); return id; }
    }
    const key = `name:${String(inv.client_name || "Client").trim().toLowerCase()}`;
    const l = cLinks.get(key);
    if (l) return l.qb_id;
    const id = await pushCustomer(key, { name: inv.client_name || "Client", email: inv.email, phone: inv.phone, address: inv.address });
    cLinks.set(key, { qb_id: id });
    return id;
  }

  // ---------- invoices ----------
  function itemFor(desc: string, jobService: string, m: any): string {
    const map = (m.items || {}) as Record<string, string>;
    const d = String(desc || "").toLowerCase();
    for (const [svc, id] of Object.entries(map)) if (svc && id && d.includes(svc.toLowerCase())) return id;
    if (jobService && map[jobService]) return map[jobService];
    if (m.default_item) return m.default_item;
    throw new Plain("Pick a default QuickBooks product/service in Settings → Accounting → Mappings.");
  }
  function taxCode(taxable: boolean, m: any, purchase = false): string {
    const code = taxable ? (purchase ? m.purchase_tax_code || m.tax_code : m.tax_code) : m.exempt_tax_code;
    if (!code) throw new Plain(taxable ? "Pick your HST tax code in Settings → Accounting → Mappings." : "Pick a tax-exempt code in Settings → Accounting → Mappings.");
    return code;
  }
  async function pushInvoice(inv: any, existing: any, m: any, cLinks: Map<string, any>): Promise<string | null> {
    const label = `Invoice #${inv.number || ""} · ${inv.client_name || ""}`;
    if (inv.status === "void") {
      if (!existing) return null;
      const cur = (await qb("GET", `invoice/${existing.qb_id}`)).Invoice;
      const res = (await qb("POST", "invoice?operation=void", { Id: cur.Id, SyncToken: cur.SyncToken })).Invoice;
      await link("invoice", inv.id, res.Id, res.SyncToken);
      await log("invoice", inv.id, label, "void", "ok", res.Id);
      return res.Id;
    }
    let jobService = "";
    if (inv.job_id) { const { data: j } = await admin.from("jobs").select("service").eq("id", inv.job_id).maybeSingle(); jobService = (j && j.service) || ""; }
    const taxable = Number(inv.tax_rate) > 0;
    const code = taxCode(taxable, m);
    const Line: any[] = [];
    for (const it of Array.isArray(inv.items) ? inv.items : []) {
      const qty = Number(it.qty) || 0, price = Number(it.price) || 0, amount = money(qty * price);
      const desc = [it.description, it.details].filter(Boolean).join("\n").slice(0, 4000);
      if (!amount) { if (desc) Line.push({ DetailType: "DescriptionOnly", Description: desc, Amount: 0, DescriptionLineDetail: {} }); continue; }
      Line.push({ DetailType: "SalesItemLineDetail", Amount: amount, Description: desc, SalesItemLineDetail: { ItemRef: { value: itemFor(it.description, jobService, m) }, Qty: qty, UnitPrice: price, TaxCodeRef: { value: code } } });
    }
    if (!Line.some((l) => l.DetailType === "SalesItemLineDetail")) throw new Plain("This invoice has no lines with a price.");
    const body: any = {
      CustomerRef: { value: await customerForInvoice(inv, cLinks) }, Line, GlobalTaxCalculation: "TaxExcluded",
      TxnDate: day(inv.sent_at || inv.issued_at || inv.created_at), PrivateNote: "From Crewly",
    };
    if (inv.number) body.DocNumber = String(inv.number);
    if (inv.due_date) body.DueDate = day(inv.due_date);
    if (inv.email) body.BillEmail = { Address: String(inv.email).trim() };
    if (inv.notes) body.CustomerMemo = { value: String(inv.notes).slice(0, 1000) };
    if (existing) {
      try {
        const cur = (await qb("GET", `invoice/${existing.qb_id}`)).Invoice;
        const res = (await qb("POST", "invoice", { ...body, Id: cur.Id, SyncToken: cur.SyncToken, sparse: true })).Invoice;
        await link("invoice", inv.id, res.Id, res.SyncToken);
        await log("invoice", inv.id, label, "update", "ok", res.Id);
        return res.Id;
      } catch (e) {
        if ((e as any).code !== "610") throw e;
        await unlink("invoice", inv.id);
      }
    }
    const res = (await qb("POST", "invoice", body)).Invoice;
    await link("invoice", inv.id, res.Id, res.SyncToken);
    await log("invoice", inv.id, label, "create", "ok", res.Id);
    return res.Id;
  }

  // ---------- payments ----------
  async function pushPayment(p: any, m: any, iLinks: Map<string, any>, cLinks: Map<string, any>) {
    const { data: inv } = await admin.from("invoices").select("*").eq("id", p.invoice_id).maybeSingle();
    if (!inv) throw new Plain("The invoice for this payment is gone.");
    let invId = iLinks.get(inv.id) && iLinks.get(inv.id).qb_id;
    if (!invId) {
      invId = await pushInvoice(inv, null, m, cLinks);
      if (!invId) throw new Plain("The invoice was voided, so the payment can't be added.");
      iLinks.set(inv.id, { qb_id: invId });
    }
    const body: any = {
      CustomerRef: { value: await customerForInvoice(inv, cLinks) }, TotalAmt: money(p.amount), TxnDate: day(p.paid_on),
      Line: [{ Amount: money(p.amount), LinkedTxn: [{ TxnId: invId, TxnType: "Invoice" }] }],
      PrivateNote: [`${p.method || ""} payment from Crewly`, p.note].filter(Boolean).join(" · ").slice(0, 4000),
    };
    const pm = (m.payment_methods || {})[p.method];
    if (pm) body.PaymentMethodRef = { value: pm };
    if (m.deposit_account) body.DepositToAccountRef = { value: m.deposit_account };
    const res = (await qb("POST", "payment", body)).Payment;
    await link("payment", p.id, res.Id, res.SyncToken);
    await log("payment", p.id, `Payment ${money(p.amount).toFixed(2)} · Invoice #${inv.number || ""}`, "create", "ok", res.Id);
  }

  // ---------- expenses ----------
  async function pushExpense(e: any, m: any) {
    const paid = m.paid_from || {};
    if (!paid.id) throw new Plain("Pick the bank or credit card account expenses are paid from in Settings → Accounting → Mappings.");
    const acct = (m.accounts || {})[e.category] || m.default_expense_account;
    if (!acct) throw new Plain("Pick a QuickBooks expense account in Settings → Accounting → Mappings.");
    const hasTax = e.subtotal != null && Number(e.tax) > 0;
    const base = e.subtotal != null ? money(e.subtotal) : money(e.amount);
    const desc = [e.vendor, e.description].filter(Boolean).join(" · ").slice(0, 4000) || "Expense";
    const body: any = {
      PaymentType: paid.type === "Credit Card" ? "CreditCard" : "Cash", AccountRef: { value: paid.id }, TxnDate: day(e.spent_on),
      GlobalTaxCalculation: "TaxExcluded", PrivateNote: `${desc} · From Crewly`.slice(0, 4000),
      Line: [{ DetailType: "AccountBasedExpenseLineDetail", Amount: base, Description: desc,
        AccountBasedExpenseLineDetail: { AccountRef: { value: acct }, TaxCodeRef: { value: taxCode(hasTax, m, true) } } }],
    };
    const res = (await qb("POST", "purchase", body)).Purchase;
    await link("expense", e.id, res.Id, res.SyncToken);
    let note = "";
    if (e.receipt_path) {
      try {
        const { data: file } = await admin.storage.from("receipts").download(e.receipt_path);
        if (file) {
          const name = e.receipt_path.split("/").pop() || "receipt.jpg";
          const type = /\.pdf$/i.test(name) ? "application/pdf" : "image/jpeg";
          const form = new FormData();
          form.append("file_metadata_01", new Blob([JSON.stringify({ AttachableRef: [{ EntityRef: { type: "Purchase", value: res.Id } }], FileName: name, ContentType: type })], { type: "application/json" }), "meta.json");
          form.append("file_content_01", new Blob([await file.arrayBuffer()], { type }), name);
          await qb("POST", "upload", undefined, form);
        }
      } catch { note = " (receipt couldn't be attached)"; }
    }
    await log("expense", e.id, `Expense ${money(e.amount).toFixed(2)} · ${e.vendor || e.category}${note}`, "create", "ok", res.Id);
  }

  // ---------- approved hours ----------
  async function pendingTime(m: any, tLinks: Map<string, any>, since: string) {
    const emp = (m.employees || {}) as Record<string, string>;
    const { data: appr } = await admin.from("timesheet_approvals").select("user_id, period_start, period_end").eq("company_id", cid).gte("period_end", since);
    if (!appr || !appr.length) return [];
    const { data: st } = await admin.from("company_settings").select("payroll").eq("company_id", cid).maybeSingle();
    const tz = (st && st.payroll && st.payroll.tz) || "America/Toronto";
    const dayIn = (ts: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
    const out: any[] = [];
    for (const a of appr) {
      const from = new Date(new Date(`${a.period_start}T00:00:00Z`).getTime() - 86400000).toISOString();
      const to = new Date(new Date(`${a.period_end}T00:00:00Z`).getTime() + 2 * 86400000).toISOString();
      const { data: ents } = await admin.from("time_entries").select("started_at, ended_at, kind").eq("company_id", cid).eq("user_id", a.user_id)
        .eq("kind", "work").not("ended_at", "is", null).gte("started_at", from).lte("started_at", to);
      const byDay: Record<string, number> = {};
      for (const e of ents || []) {
        const d = dayIn(e.started_at);
        if (d < a.period_start || d > a.period_end || d < since) continue;
        byDay[d] = (byDay[d] || 0) + (new Date(e.ended_at).getTime() - new Date(e.started_at).getTime()) / 60000;
      }
      for (const [d, mins] of Object.entries(byDay)) {
        const key = `${a.user_id}:${d}`;
        if (!tLinks.has(key) && mins >= 1) out.push({ key, user_id: a.user_id, day: d, mins: Math.round(mins), employee: emp[a.user_id] || "" });
      }
    }
    return out;
  }
  async function pushTime(t: any, name: string) {
    if (!t.employee) throw new Plain(`Match ${name || "this person"} to a QuickBooks employee in Settings → Accounting → Mappings.`);
    const res = (await qb("POST", "timeactivity", {
      NameOf: "Employee", EmployeeRef: { value: t.employee }, TxnDate: t.day, Hours: Math.floor(t.mins / 60), Minutes: t.mins % 60,
      Description: "Crewly time clock (approved)", BillableStatus: "NotBillable",
    })).TimeActivity;
    await link("time", t.key, res.Id, res.SyncToken);
    await log("time", t.key, `Hours ${Math.floor(t.mins / 60)}:${String(t.mins % 60).padStart(2, "0")} · ${name} · ${t.day}`, "create", "ok", res.Id);
  }

  // ---------- run ----------
  try {
    if (action === "status") {
      const c = await connection();
      return json({
        settings: await settings(),
        connection: c ? { connected: true, company_name: c.company_name, environment: c.environment, realm_id: c.realm_id, connected_at: c.connected_at, last_sync_at: c.last_sync_at, last_error: c.last_error } : null,
        keys: { sandbox: !!creds("sandbox")[0], production: !!creds("production")[0] }, redirect_uri: REDIRECT(),
      });
    }

    if (action === "connect_url") {
      const env: Env = input.environment === "sandbox" ? "sandbox" : "production";
      const [id] = creds(env);
      if (!id) return json({ error: env === "sandbox" ? "The QuickBooks test keys (QB_DEV_CLIENT_ID and QB_DEV_CLIENT_SECRET) aren't in Supabase yet." : "The QuickBooks keys (QB_CLIENT_ID and QB_CLIENT_SECRET) aren't in Supabase yet." }, 400);
      const state = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
      await admin.from("quickbooks_oauth_states").delete().lt("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
      await admin.from("quickbooks_oauth_states").insert({ state, company_id: cid, user_id: me.id, environment: env });
      const p = new URLSearchParams({ client_id: id, response_type: "code", scope: "com.intuit.quickbooks.accounting", redirect_uri: REDIRECT(), state });
      return json({ url: `${AUTH_URL}?${p}` });
    }

    if (action === "callback") {
      const { data: st } = await admin.from("quickbooks_oauth_states").select("*").eq("state", String(input.state || "")).maybeSingle();
      if (!st || st.company_id !== cid || st.user_id !== me.id || Date.now() - new Date(st.created_at).getTime() > 10 * 60 * 1000) {
        return json({ error: "That QuickBooks sign-in expired. Tap Connect to QuickBooks again." }, 400);
      }
      await admin.from("quickbooks_oauth_states").delete().eq("state", st.state);
      const env = st.environment as Env;
      const r = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { Authorization: basic(env), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: String(input.code || ""), redirect_uri: REDIRECT() }),
      });
      const t = await r.json().catch(() => ({}));
      if (!r.ok || !t.access_token) return json({ error: "QuickBooks didn't accept the sign-in. Try connecting again." }, 400);
      const realm = String(input.realmId || "");
      conn = {
        company_id: cid, realm_id: realm, environment: env, access_token: t.access_token, refresh_token: t.refresh_token,
        access_expires_at: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString(),
        refresh_expires_at: t.x_refresh_token_expires_in ? new Date(Date.now() + Number(t.x_refresh_token_expires_in) * 1000).toISOString() : null,
        connected_by: me.id, connected_at: new Date().toISOString(), last_error: "", company_name: "",
      };
      try { conn.company_name = (await qb("GET", `companyinfo/${realm}`)).CompanyInfo.CompanyName || ""; } catch { /* name is optional */ }
      const { error } = await admin.from("quickbooks_connections").upsert(conn, { onConflict: "company_id" });
      if (error) return json({ error: "Couldn't save the connection. Is database update 042 run?" }, 500);
      // a different QuickBooks company than before: start the links and mappings fresh
      const { data: old } = await admin.from("quickbooks_links").select("realm_id").eq("company_id", cid).neq("realm_id", realm).limit(1);
      const s = await settings();
      const fresh = old && old.length;
      if (fresh) await admin.from("quickbooks_links").delete().eq("company_id", cid).neq("realm_id", realm);
      await admin.from("accounting_settings").upsert({
        company_id: cid, mode: "quickbooks", sync: s.sync, mappings: fresh || !(s.mappings && s.mappings.start_date) ? { start_date: new Date().toISOString().slice(0, 10), ...(fresh ? {} : s.mappings || {}) } : s.mappings,
        updated_at: new Date().toISOString(),
      }, { onConflict: "company_id" });
      return json({ ok: true, company_name: conn.company_name, environment: env });
    }

    conn = await connection();

    if (action === "disconnect") {
      if (conn) {
        await fetch(REVOKE_URL, { method: "POST", headers: { Authorization: basic(conn.environment), Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ token: conn.refresh_token }) }).catch(() => null);
        await admin.from("quickbooks_connections").delete().eq("company_id", cid);
      }
      return json({ ok: true });
    }

    if (!conn) return json({ error: "QuickBooks isn't connected." }, 400);

    if (action === "lists") {
      const [items, accounts, taxes, methods, employees] = await Promise.all([
        query("select Id, Name, Type, Active from Item where Active = true maxresults 1000"),
        query("select Id, Name, AccountType, AccountSubType, Active from Account where Active = true maxresults 1000"),
        query("select Id, Name, Active, Taxable from TaxCode where Active = true maxresults 200").catch(() => ({})),
        query("select Id, Name from PaymentMethod where Active = true maxresults 200").catch(() => ({})),
        query("select Id, DisplayName, PrimaryEmailAddr from Employee where Active = true maxresults 500").catch(() => ({})),
      ]);
      const acc = accounts.Account || [];
      return json({
        items: (items.Item || []).filter((i: any) => i.Type !== "Category").map((i: any) => ({ id: i.Id, name: i.Name })),
        income: acc.filter((a: any) => a.AccountType === "Income").map((a: any) => ({ id: a.Id, name: a.Name })),
        expense: acc.filter((a: any) => ["Expense", "Cost of Goods Sold", "Other Expense"].includes(a.AccountType)).map((a: any) => ({ id: a.Id, name: a.Name, type: a.AccountType })),
        paid_from: acc.filter((a: any) => ["Bank", "Credit Card"].includes(a.AccountType)).map((a: any) => ({ id: a.Id, name: a.Name, type: a.AccountType })),
        deposit: acc.filter((a: any) => a.AccountType === "Bank" || a.AccountSubType === "UndepositedFunds").map((a: any) => ({ id: a.Id, name: a.Name })),
        tax_codes: (taxes.TaxCode || []).map((t: any) => ({ id: t.Id, name: t.Name, taxable: !!t.Taxable })),
        payment_methods: (methods.PaymentMethod || []).map((p: any) => ({ id: p.Id, name: p.Name })),
        employees: (employees.Employee || []).map((e: any) => ({ id: e.Id, name: e.DisplayName, email: (e.PrimaryEmailAddr && e.PrimaryEmailAddr.Address) || "" })),
      });
    }

    if (action === "qb_customers") {
      const out: any[] = [];
      for (let start = 1; start < 5000; start += 1000) {
        const r = await query(`select Id, DisplayName, PrimaryEmailAddr from Customer where Active = true startposition ${start} maxresults 1000`);
        const list = r.Customer || [];
        out.push(...list.map((c: any) => ({ id: c.Id, name: c.DisplayName, email: (c.PrimaryEmailAddr && c.PrimaryEmailAddr.Address) || "" })));
        if (list.length < 1000) break;
      }
      return json({ customers: out });
    }

    if (action === "match") {
      const pairs = Array.isArray(input.pairs) ? input.pairs : [];
      for (const p of pairs.slice(0, 2000)) {
        if (!p || !p.customer_id) continue;
        if (p.qb_id) await link("customer", String(p.customer_id), String(p.qb_id));
        else await unlink("customer", String(p.customer_id));
      }
      return json({ ok: true, matched: pairs.filter((p: any) => p && p.qb_id).length });
    }

    if (action === "sync_all" || action === "retry") {
      const s = await settings();
      if (s.mode !== "quickbooks") return json({ done: 0, errors: 0, more: false, skipped: "QuickBooks isn't turned on in Settings → Accounting." });
      const sync = s.sync || {};
      const m = s.mappings || {};
      const since = m.start_date || "2000-01-01";
      const force = !!input.force || action === "retry";
      const skip = force ? new Set<string>() : await recentErrors();
      const only = action === "retry" ? `${input.entity}:${input.key}` : "";
      const want = (entity: string, key: string) => (only ? only === `${entity}:${key}` : !skip.has(`${entity}:${key}`));
      const started = Date.now();
      const budget = () => done + errors < 40 && Date.now() - started < 40000;
      let done = 0, errors = 0, more = false;
      const run = async (entity: string, key: string, label: string, fn: () => Promise<unknown>) => {
        if (!budget()) { more = true; return; }
        try { await fn(); done++; } catch (e) {
          errors++;
          await log(entity, key, label, "create", "error", "", e instanceof Plain ? e.message : "Something went wrong sending this.");
          if (e instanceof Plain && /connected again/.test(e.message)) throw e;
        }
      };

      const cLinks = await links("customer");
      const iLinks = await links("invoice");
      if (sync.customers) {
        const { data: cs } = await admin.from("customers").select("*").eq("company_id", cid).gte("updated_at", `${since}T00:00:00Z`).order("created_at").limit(2000);
        for (const c of cs || []) {
          const l = cLinks.get(c.id);
          if (l && new Date(c.updated_at) <= new Date(l.synced_at)) continue;
          if (!want("customer", c.id)) continue;
          await run("customer", c.id, `Client · ${c.name}`, async () => { const id = await pushCustomer(c.id, c, l); cLinks.set(c.id, { qb_id: id }); await log("customer", c.id, `Client · ${c.name}`, l ? "update" : "create", "ok", id); });
        }
      }
      if (sync.invoices) {
        const { data: invs } = await admin.from("invoices").select("*").eq("company_id", cid).neq("status", "draft").or(`sent_at.gte.${since}T00:00:00Z,issued_at.gte.${since}T00:00:00Z,created_at.gte.${since}T00:00:00Z`).order("created_at").limit(2000);
        for (const inv of invs || []) {
          const l = iLinks.get(inv.id);
          if (!l && inv.status === "void") continue;
          if (l && new Date(inv.updated_at) <= new Date(l.synced_at)) continue;
          if (!want("invoice", inv.id)) continue;
          await run("invoice", inv.id, `Invoice #${inv.number || ""} · ${inv.client_name || ""}`, async () => { const id = await pushInvoice(inv, l, m, cLinks); if (id) iLinks.set(inv.id, { qb_id: id }); });
        }
      }
      if (sync.payments) {
        const pLinks = await links("payment");
        const { data: ps } = await admin.from("payments").select("*").eq("company_id", cid).gte("paid_on", since).order("paid_on").limit(2000);
        for (const p of ps || []) {
          if (pLinks.has(p.id) || !want("payment", p.id)) continue;
          await run("payment", p.id, `Payment ${money(p.amount).toFixed(2)}`, () => pushPayment(p, m, iLinks, cLinks));
        }
      }
      if (sync.expenses) {
        const eLinks = await links("expense");
        const { data: es } = await admin.from("expenses").select("*").eq("company_id", cid).eq("status", "approved").gte("spent_on", since).order("spent_on").limit(2000);
        for (const e of es || []) {
          if (eLinks.has(e.id) || !want("expense", e.id)) continue;
          await run("expense", e.id, `Expense ${money(e.amount).toFixed(2)} · ${e.vendor || e.category}`, () => pushExpense(e, m));
        }
      }
      if (sync.time) {
        const tLinks = await links("time");
        const list = await pendingTime(m, tLinks, since).catch(() => []);
        const { data: people } = await admin.from("profiles").select("id, full_name").eq("company_id", cid);
        const nm = Object.fromEntries((people || []).map((p: any) => [p.id, p.full_name || ""]));
        for (const t of list) {
          if (!want("time", t.key)) continue;
          await run("time", t.key, `Hours · ${nm[t.user_id] || ""} · ${t.day}`, () => pushTime(t, nm[t.user_id] || ""));
        }
      }
      await admin.from("quickbooks_connections").update({ last_sync_at: new Date().toISOString(), last_error: "" }).eq("company_id", cid);
      return json({ done, errors, more });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    if (e instanceof Plain) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Something went wrong talking to QuickBooks. Try again." }, 500);
  }
});
