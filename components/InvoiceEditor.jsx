"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Plus, Trash2, Send, User, Phone, MapPin, Mail, Wallet, X, Check, Hammer, CalendarDays, FileText, UserPlus, Pencil, Copy, MessageSquare, Eye, ExternalLink, BellRing } from "lucide-react";
import ClientSearch from "@/components/ClientSearch";
import AddressInput from "@/components/AddressInput";
import SuggestText from "@/components/SuggestText";
import { invoiceNote, itemDetail, paymentNote } from "@/lib/suggestions";
import { emailStatus, sendEmail } from "@/lib/email";
import { mailHref, smsHref } from "@/lib/sales";
import { invoiceLink } from "@/lib/invoicePay";
import { setInvoicePaused } from "@/lib/followups";
import { supabase } from "@/lib/supabase";
import { useAccount } from "@/components/AppShell";
import { StatusPill } from "@/components/ListTools";
import { quoteTotals, lineTotal, money, round2 } from "@/lib/quoteMath";
import { INVOICE_VIEW, invoiceView, invoiceBalance, invoiceNumber, PAYMENT_METHODS, canManageMoney } from "@/lib/clients";
import { todayISO } from "@/lib/dashboard";
import { fireConfetti } from "@/lib/confetti";
import { setupMsg } from "@/lib/dbUpdates";
import { copyText } from "@/lib/copy";
import { billTo, hasCompany, greetName, billedTo, needs070, without070 } from "@/lib/billing";

const uid = () => Math.random().toString(36).slice(2, 10);
const digits = (v) => String(v || "").replace(/\D/g, "");
const inDays = (n) => todayISO(new Date(Date.now() + n * 86400000));
const BLANK = {
  client_name: "", attn: "", contact_name: "", bill_as: "", phone: "", email: "", address: "", items: [], tax_rate: 0.13, notes: "",
  due_date: inDays(14), status: "draft", amount_paid: 0, total: 0,
};

export default function InvoiceEditor({ id }) {
  const account = useAccount();
  const router = useRouter();
  const params = useSearchParams();
  const isNew = id === "new";
  const [inv, setInv] = useState(null);
  const [payments, setPayments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [paying, setPaying] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [changing, setChanging] = useState(false); // picking a different client
  const [newClient, setNewClient] = useState(null); // quick "New client" form: { name, phone, email, address }
  const [editDetails, setEditDetails] = useState(false);
  const [billFor, setBillFor] = useState(null); // un-invoiced jobs and approved quotes for the picked client
  const [added, setAdded] = useState([]);
  const [sending, setSending] = useState(false); // the Send sheet
  const cloud = account && account.mode === "cloud";
  const allowed = canManageMoney(account);

  async function loadPayments(invoiceId) {
    const { data } = await supabase.from("payments").select("*").eq("invoice_id", invoiceId).order("paid_on");
    setPayments(data || []);
  }

  useEffect(() => {
    if (!account || !cloud || !allowed) return;
    supabase.from("customers").select("id, name, company, phone, email, address").order("name").then(({ data }) => setCustomers(data || []));
    (async () => {
      if (!isNew) {
        const { data, error } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
        if (error || !data) return setMsg("Couldn't find that invoice.");
        setInv({ ...BLANK, ...data, items: Array.isArray(data.items) ? data.items : [] });
        loadPayments(id);
        return;
      }
      // From a completed job: /invoices/new?job=<id>
      const jobId = params.get("job");
      if (jobId) {
        const { data: j } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
        if (j) {
          let c = null;
          if (j.customer_id) ({ data: c } = await supabase.from("customers").select("*").eq("id", j.customer_id).maybeSingle());
          const items = Array.isArray(j.items) && j.items.length
            ? j.items.map((it) => ({ ...it, id: it.id || uid() }))
            : [{ id: uid(), description: j.service || j.notes || "Job", qty: 1, price: j.price != null ? Number(j.price) : "" }];
          setInv({
            ...BLANK, job_id: j.id, customer_id: j.customer_id || null, property_id: j.property_id || null,
            ...(c ? billTo(c) : { client_name: j.customer_name || "" }), phone: (c && c.phone) || "", email: (c && c.email) || "",
            address: j.address || (c && c.address) || "", items,
          });
          return;
        }
      }
      // From a client page: /invoices/new?customer=<id>
      const custId = params.get("customer");
      if (custId) {
        const { data: c } = await supabase.from("customers").select("*").eq("id", custId).maybeSingle();
        if (c) {
          setInv({ ...BLANK, customer_id: c.id, ...billTo(c), phone: c.phone || "", email: c.email || "", address: c.address || "", items: [{ id: uid(), description: "", qty: 1, price: "" }] });
          return;
        }
      }
      setInv({ ...BLANK, items: [{ id: uid(), description: "", qty: 1, price: "" }] });
    })();
  }, [account, cloud, allowed, id, isNew, params]);

  // "Bill for:" this client's jobs that haven't been invoiced and approved quotes not billed yet
  const pickedId = inv && inv.customer_id;
  useEffect(() => {
    if (!cloud || !pickedId || !isNew) { setBillFor(null); return; }
    let live = true;
    (async () => {
      const [jr, qr, ir] = await Promise.all([
        supabase.from("jobs").select("id, quote_id, service, notes, price, items, status, scheduled_on, completed_at").eq("customer_id", pickedId).neq("status", "cancelled").order("scheduled_on", { ascending: false, nullsFirst: false }).limit(20),
        supabase.from("quotes").select("id, title, items, chosen_optional, total, approved_at, status").eq("customer_id", pickedId).eq("status", "accepted").order("approved_at", { ascending: false }).limit(10),
        supabase.from("invoices").select("job_id").eq("customer_id", pickedId).not("job_id", "is", null),
      ]);
      if (!live) return;
      const billed = new Set((ir.data || []).map((x) => x.job_id));
      const jobs = (jr.data || []).filter((j) => !billed.has(j.id));
      const billedQuotes = new Set((jr.data || []).filter((j) => billed.has(j.id) && j.quote_id).map((j) => j.quote_id));
      const shownQuotes = new Set(jobs.map((j) => j.quote_id).filter(Boolean)); // the job already covers its quote
      const quotes = (qr.data || []).filter((q) => !billedQuotes.has(q.id) && !shownQuotes.has(q.id));
      setBillFor([...jobs.slice(0, 6).map((j) => ({ kind: "job", ...j })), ...quotes.slice(0, 4).map((q) => ({ kind: "quote", ...q }))]);
    })();
    return () => { live = false; };
  }, [cloud, pickedId, isNew]);

  const totals = useMemo(() => (inv ? quoteTotals(inv.items, inv.tax_rate, 0) : null), [inv]);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><p className="auth-msg">Sign in to make invoices.</p></div>;
  if (!allowed) return <div className="page"><p className="auth-msg">Only owners and managers can see invoices.</p></div>;
  if (!inv) return <div className="page">{msg ? <p className="auth-msg">{msg}</p> : <div className="auth"><Loader2 className="spin" /></div>}</div>;

  const view = invoiceView({ ...inv, total: isNew ? totals.total : inv.total });
  const st = INVOICE_VIEW[view];
  const hasPayments = payments.length > 0;
  const canEdit = !hasPayments && inv.status !== "paid" && inv.status !== "void";
  const set = (patch) => setInv((cur) => ({ ...cur, ...patch }));
  const setItem = (itemId, patch) => set({ items: inv.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) });
  const balance = invoiceBalance({ total: inv.id ? inv.total : totals.total, amount_paid: inv.amount_paid });

  function pickClient(c) {
    set({ customer_id: c.id, ...billTo(c), phone: c.phone || "", email: c.email || "", address: c.address || "", property_id: null });
    setChanging(false); setNewClient(null); setAdded([]); setMsg("");
  }
  function startNew(text) {
    const t = String(text || "").trim();
    const isEmail = /@/.test(t);
    const isPhone = !isEmail && digits(t).length >= 7 && /^[\d\s()+.-]+$/.test(t);
    setNewClient({ name: isEmail || isPhone ? "" : t, phone: isPhone ? t : "", email: isEmail ? t : "", address: "" });
  }
  async function saveNewClient() {
    const n = newClient;
    if (!n.name.trim()) { setMsg("Add the new client's name."); return; }
    setBusy(true); setMsg("");
    const { data, error } = await supabase.from("customers")
      .insert({ company_id: account.company.id, created_by: account.user.id, name: n.name.trim(), phone: n.phone.trim(), email: n.email.trim(), address: n.address.trim() })
      .select("id, name, company, phone, email, address").single();
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setCustomers((l) => [...l, data].sort((a, b) => String(a.name).localeCompare(String(b.name))));
    pickClient(data);
  }
  // one tap: copy a job's or approved quote's lines onto this invoice
  function addFrom(src) {
    let lines;
    if (src.kind === "job") {
      lines = Array.isArray(src.items) && src.items.length
        ? src.items.filter((it) => !it.optional).map((it) => ({ id: uid(), description: it.description || "", details: it.details || "", qty: it.qty ?? 1, price: it.price ?? "", service: it.service || "" }))
        : [{ id: uid(), description: src.service || src.notes || "Job", qty: 1, price: src.price != null ? Number(src.price) : "" }];
    } else {
      const chosen = src.chosen_optional || [];
      lines = (src.items || []).filter((it) => !it.optional || chosen.includes(it.id))
        .map((it) => ({ id: uid(), description: it.description || "", details: it.details || "", qty: it.qty ?? 1, price: it.price ?? "", service: it.service || "" }));
    }
    const keep = inv.items.filter((it) => String(it.description || "").trim() || Number(it.price) > 0); // drop the empty starter line
    set({ items: [...keep, ...lines], ...(src.kind === "job" && !inv.job_id ? { job_id: src.id } : {}) });
    setAdded((a) => [...a, src.id]);
  }
  const showSearch = canEdit && (changing || (!inv.customer_id && !inv.client_name));

  async function save(status, opts = {}) {
    if (!inv.client_name.trim()) return setMsg("Add the client's name first.");
    if (status === "sent" && !inv.items.some((it) => lineTotal(it) > 0)) return setMsg("Add at least one line with a price.");
    setBusy(true);
    setMsg("");
    let customerId = inv.customer_id || null;
    if (!customerId) {
      const same = customers.find((c) => c.name.trim().toLowerCase() === inv.client_name.trim().toLowerCase());
      if (same) customerId = same.id;
      else {
        const { data: nc } = await supabase
          .from("customers")
          .insert({ company_id: account.company.id, created_by: account.user.id, name: inv.client_name.trim(), phone: inv.phone || "", email: inv.email || "", address: inv.address || "" })
          .select("id").single();
        if (nc) customerId = nc.id;
      }
    }
    // sending (again) an invoice that isn't paid and follows the client's setting: use the client's current setting
    const linked = customers.find((c) => c.id === customerId) || null;
    let bill = { client_name: inv.client_name.trim(), attn: inv.attn || "", contact_name: inv.contact_name || "", bill_as: inv.bill_as || "" };
    if (linked && status === "sent" && !inv.bill_as && inv.status !== "paid") bill = billTo(linked, "");
    const row = {
      customer_id: customerId, job_id: inv.job_id || null, property_id: inv.property_id || null,
      client_name: bill.client_name || inv.client_name.trim(),
      ...(bill.attn || bill.bill_as || (bill.contact_name && bill.contact_name !== bill.client_name) || inv.attn || inv.bill_as ? { attn: bill.attn, contact_name: bill.contact_name, bill_as: bill.bill_as } : {}), phone: inv.phone || "", email: inv.email || "", address: inv.address || "",
      items: inv.items.map(({ id: itemId, description, details, qty, price, service }) => ({ id: itemId, description, details: details || "", qty, price, service: service || "" })),
      subtotal: totals.subtotal, tax_rate: inv.tax_rate, tax: totals.tax, total: totals.total,
      notes: inv.notes || "", due_date: inv.due_date || null,
      status: status || inv.status,
      ...(status === "sent" && !inv.sent_at ? { sent_at: new Date().toISOString() } : {}),
      updated_at: new Date().toISOString(),
    };
    const put = (r) => (inv.id
      ? supabase.from("invoices").update(r).eq("id", inv.id).select("*").single()
      : supabase.from("invoices").insert({ ...r, company_id: account.company.id, created_by: account.user.id }).select("*").single());
    let res = await put(row);
    if (res.error && needs070(res.error.message)) res = await put(without070(row));
    setBusy(false);
    if (res.error) {
      return setMsg(/column|items|customer_id|number/.test(res.error.message) ? setupMsg("011") : res.error.message);
    }
    setInv({ ...inv, ...res.data, items: res.data.items || [] });
    if (opts.stay) return res.data;
    // saved: back to the invoice list
    router.push(`/invoices?saved=${status === "sent" ? "sent" : "1"}`);
    return res.data;
  }

  async function addPayment(p) {
    const { error } = await supabase.from("payments").insert({
      company_id: account.company.id, invoice_id: inv.id, created_by: account.user.id,
      amount: p.amount, paid_on: p.paidOn, method: p.method, note: p.note || "",
    });
    if (error) return /payments/.test(error.message) ? setupMsg("011") : error.message;
    const { data } = await supabase.from("invoices").select("*").eq("id", inv.id).single();
    if (data) setInv({ ...inv, ...data, items: data.items || [] });
    await loadPayments(inv.id);
    setPaying(false);
    if (data && invoiceBalance(data) <= 0) {
      fireConfetti({ count: 160 });
      setMsg("Paid in full! 🎉");
    } else setMsg("Payment recorded.");
    return null;
  }

  async function removePayment(p) {
    await supabase.from("payments").delete().eq("id", p.id);
    const { data } = await supabase.from("invoices").select("*").eq("id", inv.id).single();
    if (data) setInv({ ...inv, ...data, items: data.items || [] });
    loadPayments(inv.id);
  }

  async function deleteInvoice() {
    if (!confirmDel) return setConfirmDel(true);
    await supabase.from("invoices").delete().eq("id", inv.id);
    router.replace("/invoices");
  }

  return (
    <div className="page qedit">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.push("/invoices")} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1 className="grow">{isNew ? "New invoice" : `${invoiceNumber(inv)}`}</h1>
        <StatusPill label={st.label} hue={st.hue} />
      </header>

      {inv.id && inv.status !== "draft" && (
        <section className={`panel inv-balance ${view}`}>
          <div>
            <span className="muted small">Balance owing</span>
            <b>{money(balance)}</b>
          </div>
          <div className="inv-paid">
            <span className="muted small">Paid</span>
            <b>{money(inv.amount_paid)} of {money(inv.total)}</b>
          </div>
          <div className="inv-bar"><i style={{ width: `${Math.min(100, (Number(inv.amount_paid) / Math.max(1, Number(inv.total))) * 100)}%` }} /></div>
          {balance > 0 && (
            <button className="abtn" onClick={() => setPaying(true)}><Wallet size={18} /> Record a payment</button>
          )}
          {balance > 0 && inv.id && inv.reminders_paused !== undefined && (
            <label className="toggle-row fu-toggle"><input type="checkbox" checked={!!inv.reminders_paused}
              onChange={async (e) => { const v = e.target.checked; const er = await setInvoicePaused(inv.id, v); if (er) setMsg(er); else setInv((x) => ({ ...x, reminders_paused: v })); }} /> Pause automatic reminders (payment plan, dispute)</label>
          )}
        </section>
      )}

      {inv.client_paid_at && inv.status !== "paid" && (
        <section className="panel inv-claim">
          <BellRing size={18} />
          <div className="grow">
            <b>{inv.client_name || "The client"} says they paid by {{ card: "card", etransfer: "e-Transfer", cheque: "cheque", cash: "cash" }[inv.client_paid_method] || "another way"}</b>
            <span className="muted small">{new Date(inv.client_paid_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{inv.client_paid_note ? ` · “${inv.client_paid_note}”` : ""}. Check it arrived, then record it.</span>
          </div>
          {balance > 0 && <button className="primary-sm" onClick={() => setPaying(true)}><Wallet size={15} /> Record</button>}
        </section>
      )}
      {inv.id && inv.status !== "draft" && (inv.viewed_at || inv.token) && (
        <p className="muted small inv-link">
          {inv.viewed_at ? <><Eye size={14} /> Client opened it {new Date(inv.viewed_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}. </> : "Not opened yet. "}
          {inv.token && <a href={invoiceLink(inv.token)} target="_blank" rel="noreferrer">See what they see <ExternalLink size={12} /></a>}
        </p>
      )}

      {inv.job_id && (
        <p className="muted small inv-link"><Hammer size={14} /> From a job. <Link href={`/jobs?open=${inv.job_id}`}>Open the job</Link></p>
      )}

      <section className="panel inv-client">
        <h2>Client</h2>
        {newClient ? (
          <div className="qb-new">
            <div className="inv-newhead"><UserPlus size={18} /><b className="grow">New client</b>
              <button type="button" className="ghost-sm" onClick={() => setNewClient(null)}>Cancel</button></div>
            <label className="field"><span><User size={14} /> Name</span><input value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} autoFocus /></label>
            <div className="form-2 qd-pair">
              <label className="field"><span><Phone size={14} /> Phone</span><input type="tel" inputMode="tel" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} /></label>
              <label className="field"><span><Mail size={14} /> Email</span><input type="email" inputMode="email" value={newClient.email} onChange={(e) => setNewClient({ ...newClient, email: e.target.value })} /></label>
            </div>
            <div className="field"><span><MapPin size={14} /> Address</span><AddressInput value={newClient.address} onChange={(v) => setNewClient({ ...newClient, address: v })} /></div>
            <button type="button" className="abtn" onClick={saveNewClient} disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <Check size={18} />} Save client and use them</button>
          </div>
        ) : showSearch ? (
          <>
            <ClientSearch customers={customers} onPick={pickClient} onNew={startNew} autoFocus={isNew || changing} />
            {changing && <button type="button" className="ghost-sm inv-cancel-change" onClick={() => setChanging(false)}>Keep {inv.client_name || "the current client"}</button>}
          </>
        ) : (
          <>
            <div className="qb-card">
              <div className="avatar">{(inv.client_name || "?").slice(0, 1).toUpperCase()}</div>
              <div className="grow">
                <b data-act="inv-billto-name">{inv.client_name || "No client yet"}</b>
                {inv.attn && <span className="attn-line" data-act="inv-billto-attn">Attn: {inv.attn}</span>}
                {inv.phone && <span className="muted small"><Phone size={12} /> {inv.phone}</span>}
                {inv.email && <span className="muted small"><Mail size={12} /> {inv.email}</span>}
                {inv.address && <span className="muted small"><MapPin size={12} /> {inv.address}</span>}
              </div>
              {canEdit && <button type="button" className="ghost-sm" onClick={() => setChanging(true)}>Change</button>}
            </div>
            {(() => {
              const cl = customers.find((c) => c.id === inv.customer_id);
              if (!cl || !hasCompany(cl)) return null;
              return (
                <div className="billto-seg" role="group" aria-label="Bill to" data-act="inv-billto">
                  <span>Bill to:</span>
                  {[["person", cl.name], ["company", cl.company]].map(([k, l]) => (
                    <button type="button" key={k} className={inv.client_name === billTo(cl, k).client_name ? "on" : ""} disabled={!canEdit}
                      onClick={() => set(billTo(cl, k))} data-act={`inv-billto-${k}`}>{l}</button>
                  ))}
                </div>
              );
            })()}
            {canEdit && (
              <button type="button" className="link-btn inv-editdetails" onClick={() => setEditDetails(!editDetails)}><Pencil size={13} /> {editDetails ? "Done editing" : "Edit phone, email or address for this invoice"}</button>
            )}
            {canEdit && editDetails && (
              <div className="inv-details">
                <label className="field"><span><Phone size={14} /> Phone</span><input type="tel" value={inv.phone || ""} onChange={(e) => set({ phone: e.target.value })} /></label>
                <label className="field"><span><MapPin size={14} /> Address</span><input value={inv.address || ""} onChange={(e) => set({ address: e.target.value })} /></label>
                <label className="field"><span><Mail size={14} /> Email <em className="opt">optional</em></span><input type="email" value={inv.email || ""} onChange={(e) => set({ email: e.target.value })} /></label>
              </div>
            )}
            {canEdit && billFor && billFor.filter((b) => b.id !== inv.job_id).length > 0 && (
              <div className="inv-billfor">
                <span className="csearch-label">Bill for:</span>
                <div className="inv-billfor-list">
                  {billFor.filter((b) => b.id !== inv.job_id).map((b) => {
                    const done = added.includes(b.id);
                    const when = b.kind === "job" ? (b.completed_at || b.scheduled_on) : b.approved_at;
                    return (
                      <button type="button" key={b.kind + b.id} className={`inv-bf${done ? " on" : ""}`} onClick={() => !done && addFrom(b)} disabled={done}>
                        {b.kind === "job" ? <Hammer size={16} /> : <FileText size={16} />}
                        <span className="grow">
                          <b>{b.kind === "job" ? (b.service || b.notes || "Job") : (b.title || "Approved quote")}</b>
                          <small className="muted">{b.kind === "job" ? `Job${b.status === "done" ? " · done" : ""}` : "Approved quote"}{when ? ` · ${new Date(String(when).length === 10 ? `${when}T12:00:00` : when).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : ""}{b.kind === "quote" && Number(b.total) ? ` · ${money(b.total)}` : ""}</small>
                        </span>
                        {done ? <><Check size={16} /> Added</> : <><Plus size={16} /> Add lines</>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="panel">
        <h2>Items</h2>
        <ul className="qitems">
          {inv.items.map((it, n) => (
            <li key={it.id} className="inv-item inv-line">
              <label className="inv-l-item"><span>Item {inv.items.length > 1 ? n + 1 : ""}</span>
                <input value={it.description} onChange={(e) => setItem(it.id, { description: e.target.value })} disabled={!canEdit} placeholder="e.g. Sprinkler start-up" /></label>
              <label className="inv-l-desc"><span>Description <em className="opt">optional</em></span>
                <SuggestText multiline autoGrow rows={1} chip="focus" value={it.details || ""} onChange={(e) => setItem(it.id, { details: e.target.value })}
                  disabled={!canEdit} suggestion={canEdit ? itemDetail(it.description) : ""} /></label>
              <div className="inv-l-nums">
                <label className="qnum"><span>Qty</span>
                  <input type="number" inputMode="decimal" min="0" value={it.qty} onChange={(e) => setItem(it.id, { qty: e.target.value })} disabled={!canEdit} /></label>
                <label className="qnum"><span>Price</span>
                  <input type="number" inputMode="decimal" min="0" value={it.price} onChange={(e) => setItem(it.id, { price: e.target.value })} disabled={!canEdit} placeholder="0.00" /></label>
                <span className="qnum inv-l-total"><span>Total</span><b>{money(lineTotal(it))}</b></span>
                {canEdit && <button className="icon-plain qdel" onClick={() => set({ items: inv.items.filter((x) => x.id !== it.id) })} aria-label="Remove line"><Trash2 size={17} /></button>}
              </div>
            </li>
          ))}
        </ul>
        {canEdit && <button className="qadd" onClick={() => set({ items: [...inv.items, { id: uid(), description: "", qty: 1, price: "" }] })}><Plus size={17} /> Add a line</button>}
      </section>

      <section className="panel qtotals">
        <div className="qrow"><span>Subtotal</span><b>{money(totals.subtotal)}</b></div>
        <div className="qrow">
          <span>
            HST{" "}
            {canEdit && (
              <button className={`qtoggle ${Number(inv.tax_rate) > 0 ? "on" : ""}`} onClick={() => set({ tax_rate: Number(inv.tax_rate) > 0 ? 0 : 0.13 })} role="switch" aria-checked={Number(inv.tax_rate) > 0}>
                <span />
              </button>
            )}
            <small className="muted"> {Number(inv.tax_rate) > 0 ? `${Math.round(inv.tax_rate * 100)}%` : "off"}</small>
          </span>
          <b>{money(totals.tax)}</b>
        </div>
        <div className="qrow qgrand"><span>Total</span><b>{money(totals.total)}</b></div>
        <label className="field"><span><CalendarDays size={14} /> Due date</span>
          <input type="date" value={inv.due_date || ""} onChange={(e) => set({ due_date: e.target.value })} disabled={inv.status === "paid"} /></label>
        {canEdit && (
          <div className="resched-quick">
            {[["On receipt", 0], ["7 days", 7], ["14 days", 14], ["30 days", 30]].map(([label, n]) => (
              <button type="button" key={label} onClick={() => set({ due_date: inDays(n) })}>{label}</button>
            ))}
          </div>
        )}
        <label className="field"><span>Note to the client <em className="opt">optional</em></span>
          <SuggestText multiline rows={3} value={inv.notes || ""} onChange={(e) => set({ notes: e.target.value })} disabled={!canEdit} suggestion={invoiceNote(account, inv.due_date)} /></label>
      </section>

      {hasPayments && (
        <section className="panel">
          <h2>Payments</h2>
          <ul className="rel-list">
            {payments.map((p) => (
              <li key={p.id}>
                <div className="pay-row">
                  <Check size={16} className="pay-check" />
                  <div className="grow">
                    <b>{money(p.amount)}</b>
                    <span className="muted small">
                      {(PAYMENT_METHODS.find((m) => m.key === p.method) || { label: p.method }).label} ·{" "}
                      {new Date(`${p.paid_on}T12:00:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
                      {p.note ? ` · ${p.note}` : ""}
                    </span>
                  </div>
                  <button className="icon-plain" onClick={() => removePayment(p)} aria-label="Remove payment"><Trash2 size={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {inv.id && inv.status === "draft" && !hasPayments && (
        <button className={`danger-btn${confirmDel ? " armed" : ""}`} style={{ marginTop: 6 }} onClick={deleteInvoice}>
          <Trash2 size={15} /> {confirmDel ? "Tap again to delete this draft" : "Delete draft"}
        </button>
      )}

      {msg && <p className={`auth-msg ${/saved|sent|recorded|paid/i.test(msg) ? "ok" : ""}`}>{msg}</p>}

      <div className="qbar">
        {canEdit && <button className="ghost" onClick={() => save()} disabled={busy}>Save</button>}
        {inv.status !== "void" && (inv.status === "draft" || balance > 0) && (
          <button className={inv.status === "draft" ? "abtn" : "ghost"} onClick={() => { setMsg(""); setSending(true); }} disabled={busy}>
            {busy ? <Loader2 size={20} className="spin" /> : <><Send size={18} /> {inv.status === "draft" ? "Send" : "Send again"}</>}
          </button>
        )}
        {inv.status !== "draft" && balance > 0 && inv.id && (
          <button className="abtn" onClick={() => setPaying(true)}><Wallet size={18} /> Record a payment</button>
        )}
      </div>

      {sending && <SendSheet account={account} inv={inv} totals={totals} onClose={() => setSending(false)} save={save}
        onDone={() => { setSending(false); router.push("/invoices?saved=sent"); }} />}
      {paying && <PaymentSheet balance={balance} first={!hasPayments} onClose={() => setPaying(false)} onSave={addPayment} />}
    </div>
  );
}

function PaymentSheet({ balance, first, onClose, onSave }) {
  const [amount, setAmount] = useState(String(round2(balance)));
  const [paidOn, setPaidOn] = useState(todayISO());
  const [method, setMethod] = useState("etransfer");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e) {
    e.preventDefault();
    const amt = round2(parseFloat(String(amount).replace(/[$,\s]/g, "")));
    if (!(amt > 0)) return setErr("Enter an amount above $0.");
    setBusy(true);
    const problem = await onSave({ amount: amt, paidOn, method, note });
    if (problem) {
      setErr(problem);
      setBusy(false);
    }
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Record a payment">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Record a payment</h2>
        <label className="field">
          <span>Amount</span>
          <div className="exp-amount">
            <b>$</b>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
          </div>
        </label>
        <p className="muted small">Balance owing: {money(balance)}</p>
        <div className="field">
          <span>Method</span>
          <div className="exp-cats two">
            {PAYMENT_METHODS.map((m) => (
              <button type="button" key={m.key} className={method === m.key ? "on" : ""} onClick={() => setMethod(m.key)}>{m.label}</button>
            ))}
          </div>
        </div>
        <label className="field"><span>Date paid</span><input type="date" value={paidOn} max={todayISO()} onChange={(e) => setPaidOn(e.target.value)} required /></label>
        <label className="field"><span>Description <em className="opt">optional</em></span>
          <SuggestText value={note} onChange={(e) => setNote(e.target.value)} suggestion={paymentNote(method, first)} maxLength={140} /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? <Loader2 size={20} className="spin" /> : "Save payment"}</button>
      </form>
    </div>
  );
}

// Send the invoice: email it from the app (or the Mail app / a text when email isn't connected), then mark it sent.
function SendSheet({ account, inv, totals, onClose, save, onDone }) {
  const [to, setTo] = useState(inv.email || "");
  const [mail, setMail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { emailStatus(account).then(setMail); }, [account]);
  const linkReady = "token" in inv || !inv.id; // after database update 035
  const company = (account.company && account.company.name) || "us";
  const first = greetName(inv);
  const validTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());
  const due = inv.due_date ? new Date(`${inv.due_date}T12:00:00`).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" }) : "";

  function compose(row) {
    const items = (row.items || inv.items).filter((it) => String(it.description || "").trim() || lineTotal(it) > 0);
    const lines = items.map((it) => {
      const q = Number(it.qty) || 0;
      return `• ${it.description || "Item"}${q !== 1 ? ` × ${q}` : ""}: ${money(lineTotal(it))}${it.details ? `\n   ${it.details}` : ""}`;
    });
    const paid = Number(row.amount_paid || inv.amount_paid) || 0;
    return [
      `Hi ${first},`, "",
      `Here's your invoice ${invoiceNumber(row)} from ${company}.`, "",
      ...lines, "",
      `Subtotal: ${money(totals.subtotal)}`,
      ...(totals.tax > 0 ? [`HST: ${money(totals.tax)}`] : []),
      `Total: ${money(totals.total)}`,
      ...(paid > 0 ? [`Paid so far: ${money(paid)}`, `Balance owing: ${money(round2(totals.total - paid))}`] : []),
      ...(due ? [`Due: ${due}`] : []),
      ...(inv.notes ? ["", inv.notes] : []),
      "", "Thank you!", company,
    ].join("\n");
  }

  async function go(how) {
    setErr("");
    if (how === "email" && !validTo) { setErr("Add the client's email address."); return; }
    setBusy(true);
    const row = await save("sent", { stay: true }); // saves the latest changes and gives the invoice its number
    if (!row) { setBusy(false); setErr("Couldn't save the invoice. Close this and check the message on the page."); return; }
    const subject = `Invoice ${invoiceNumber(row)}${billedTo(row) ? ` for ${row.client_name}` : ""} from ${company}${due ? ` – due ${due}` : ""}`;
    const url = row.token ? invoiceLink(row.token) : "";
    const text = compose(row) + (url && how !== "email" ? `\n\nView and pay online: ${url}` : "");
    if (how === "email") {
      const r = await sendEmail({ to: to.trim(), subject, text, button: url ? { label: "View & pay invoice", url } : undefined });
      setBusy(false);
      if (r.error) { setErr(r.error); return; }
      onDone();
    } else if (how === "mailapp") {
      setBusy(false);
      window.location.href = mailHref(to.trim(), subject, text);
      setTimeout(onDone, 600);
    } else if (how === "text") {
      setBusy(false);
      window.location.href = smsHref(inv.phone || "", `Hi ${first}, here's your invoice ${invoiceNumber(row)} from ${company} for ${money(totals.total)}${due ? `, due ${due}` : ""}. View and pay: ${url}`);
      setTimeout(onDone, 600);
    } else if (how === "copy") {
      setBusy(false);
      if (await copyText(url)) setCopied(true); else setErr("Couldn't copy here. Open the invoice and copy the link from there.");
    } else { setBusy(false); onDone(); }
  }

  const connected = mail && mail.ok;
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass inv-send" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Send invoice">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Send invoice</h2>
        <p className="muted small">{inv.client_name} · {money(totals.total)}{due ? ` · due ${due}` : ""}</p>
        <label className="field"><span><Mail size={14} /> Email to</span>
          <input type="email" inputMode="email" autoComplete="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@example.com" /></label>
        {err && <p className="auth-msg">{err}</p>}
        <div className="inv-send-btns">
          {connected
            ? <button className="abtn" disabled={busy || !validTo} onClick={() => go("email")}>{busy ? <Loader2 size={18} className="spin" /> : <Send size={18} />} Send invoice</button>
            : <button className="abtn" disabled={busy || !validTo || mail === null} onClick={() => go("mailapp")}>{busy ? <Loader2 size={18} className="spin" /> : <Mail size={18} />} Open in Mail and send</button>}
          {linkReady && (
            <div className="inv-send-more">
              {inv.phone && <button className="ghost-sm" disabled={busy} onClick={() => go("text")}><MessageSquare size={15} /> Text it</button>}
              <button className="ghost-sm" disabled={busy} onClick={() => go("copy")}>{copied ? <><Check size={15} /> Link copied</> : <><Copy size={15} /> Copy link</>}</button>
            </div>
          )}
          {copied && <button className="primary-sm" onClick={onDone}>Done</button>}
          <button className="link-btn inv-send-skip" disabled={busy} onClick={() => go("mark")}>Mark as sent without emailing</button>
        </div>
        <p className="muted small">{connected ? "They get the invoice by email with a View & pay invoice button. It opens a page with the invoice and How would you like to pay? (card, e-Transfer, cheque, set in Settings → Getting paid)." : "Email isn't connected yet, so your Mail app opens with the invoice and its link filled in. Connect email in Settings → Setup to send straight from the app."}</p>
        {!linkReady && <p className="muted small">The View &amp; pay link: {setupMsg("035")} Until then the email has the invoice without it.</p>}
      </div>
    </div>
  );
}
