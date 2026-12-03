"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Plus, Trash2, Send, User, Phone, MapPin, Mail, Wallet, X, Check, Hammer, CalendarDays } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount } from "@/components/AppShell";
import { StatusPill } from "@/components/ListTools";
import { quoteTotals, lineTotal, money, round2 } from "@/lib/quoteMath";
import { INVOICE_VIEW, invoiceView, invoiceBalance, invoiceNumber, PAYMENT_METHODS, canManageMoney } from "@/lib/clients";
import { todayISO } from "@/lib/dashboard";
import { fireConfetti } from "@/lib/confetti";

const uid = () => Math.random().toString(36).slice(2, 10);
const inDays = (n) => todayISO(new Date(Date.now() + n * 86400000));
const BLANK = {
  client_name: "", phone: "", email: "", address: "", items: [], tax_rate: 0.13, notes: "",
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
  const cloud = account && account.mode === "cloud";
  const allowed = canManageMoney(account);

  async function loadPayments(invoiceId) {
    const { data } = await supabase.from("payments").select("*").eq("invoice_id", invoiceId).order("paid_on");
    setPayments(data || []);
  }

  useEffect(() => {
    if (!account || !cloud || !allowed) return;
    supabase.from("customers").select("id, name, phone, email, address").order("name").then(({ data }) => setCustomers(data || []));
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
            client_name: j.customer_name || (c && c.name) || "", phone: (c && c.phone) || "", email: (c && c.email) || "",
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
          setInv({ ...BLANK, customer_id: c.id, client_name: c.name, phone: c.phone || "", email: c.email || "", address: c.address || "", items: [{ id: uid(), description: "", qty: 1, price: "" }] });
          return;
        }
      }
      setInv({ ...BLANK, items: [{ id: uid(), description: "", qty: 1, price: "" }] });
    })();
  }, [account, cloud, allowed, id, isNew, params]);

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

  async function save(status) {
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
    const row = {
      customer_id: customerId, job_id: inv.job_id || null, property_id: inv.property_id || null,
      client_name: inv.client_name.trim(), phone: inv.phone || "", email: inv.email || "", address: inv.address || "",
      items: inv.items.map(({ id: itemId, description, qty, price, service }) => ({ id: itemId, description, qty, price, service: service || "" })),
      subtotal: totals.subtotal, tax_rate: inv.tax_rate, tax: totals.tax, total: totals.total,
      notes: inv.notes || "", due_date: inv.due_date || null,
      status: status || inv.status,
      ...(status === "sent" && !inv.sent_at ? { sent_at: new Date().toISOString() } : {}),
      updated_at: new Date().toISOString(),
    };
    const res = inv.id
      ? await supabase.from("invoices").update(row).eq("id", inv.id).select("*").single()
      : await supabase.from("invoices").insert({ ...row, company_id: account.company.id, created_by: account.user.id }).select("*").single();
    setBusy(false);
    if (res.error) {
      return setMsg(/column|items|customer_id|number/.test(res.error.message) ? "Run supabase/011_clients.sql in Supabase first." : res.error.message);
    }
    setInv({ ...inv, ...res.data, items: res.data.items || [] });
    setMsg(status === "sent" ? "Marked as sent." : "Saved.");
    if (isNew) router.replace(`/invoices/${res.data.id}`);
  }

  async function addPayment(p) {
    const { error } = await supabase.from("payments").insert({
      company_id: account.company.id, invoice_id: inv.id, created_by: account.user.id,
      amount: p.amount, paid_on: p.paidOn, method: p.method, note: p.note || "",
    });
    if (error) return /payments/.test(error.message) ? "Run supabase/011_clients.sql in Supabase first." : error.message;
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
        </section>
      )}

      {inv.job_id && (
        <p className="muted small inv-link"><Hammer size={14} /> From a job. <Link href={`/jobs?open=${inv.job_id}`}>Open the job</Link></p>
      )}

      <section className="panel">
        <h2>Client</h2>
        <div className="field-grid">
          <label className="field"><span><User size={14} /> Name</span>
            <input list="inv-clients" value={inv.client_name} disabled={!canEdit} placeholder="Client name"
              onChange={(e) => {
                const c = customers.find((x) => x.name === e.target.value);
                set(c ? { client_name: c.name, customer_id: c.id, phone: c.phone || "", email: c.email || "", address: c.address || "" } : { client_name: e.target.value, customer_id: null });
              }} />
            <datalist id="inv-clients">{customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
          </label>
          <label className="field"><span><Phone size={14} /> Phone</span>
            <input type="tel" value={inv.phone || ""} onChange={(e) => set({ phone: e.target.value })} disabled={!canEdit} /></label>
        </div>
        <label className="field"><span><MapPin size={14} /> Address</span>
          <input value={inv.address || ""} onChange={(e) => set({ address: e.target.value })} disabled={!canEdit} /></label>
        <label className="field"><span><Mail size={14} /> Email <em className="opt">optional</em></span>
          <input type="email" value={inv.email || ""} onChange={(e) => set({ email: e.target.value })} disabled={!canEdit} /></label>
      </section>

      <section className="panel">
        <h2>Items</h2>
        <ul className="qitems">
          {inv.items.map((it) => (
            <li key={it.id} className="inv-item">
              <input className="qdesc" value={it.description} onChange={(e) => setItem(it.id, { description: e.target.value })} disabled={!canEdit} placeholder="Description" />
              <label className="qnum"><span>Qty</span>
                <input type="number" inputMode="decimal" min="0" value={it.qty} onChange={(e) => setItem(it.id, { qty: e.target.value })} disabled={!canEdit} /></label>
              <label className="qnum"><span>Price</span>
                <input type="number" inputMode="decimal" min="0" value={it.price} onChange={(e) => setItem(it.id, { price: e.target.value })} disabled={!canEdit} placeholder="0" /></label>
              <b className="qline">{money(lineTotal(it))}</b>
              {canEdit && <button className="icon-plain qdel" onClick={() => set({ items: inv.items.filter((x) => x.id !== it.id) })} aria-label="Remove line"><Trash2 size={17} /></button>}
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
          <textarea rows={3} value={inv.notes || ""} onChange={(e) => set({ notes: e.target.value })} disabled={!canEdit} placeholder="e.g. Thanks for your business! E-transfer to …" /></label>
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
        {inv.status === "draft" && (
          <button className="abtn" onClick={() => save("sent")} disabled={busy}>
            {busy ? <Loader2 size={20} className="spin" /> : <><Send size={18} /> Mark as sent</>}
          </button>
        )}
        {inv.status !== "draft" && balance > 0 && inv.id && (
          <button className="abtn" onClick={() => setPaying(true)}><Wallet size={18} /> Record a payment</button>
        )}
      </div>

      {paying && <PaymentSheet balance={balance} onClose={() => setPaying(false)} onSave={addPayment} />}
    </div>
  );
}

function PaymentSheet({ balance, onClose, onSave }) {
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
        <label className="field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Cheque #1043" /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? <Loader2 size={20} className="spin" /> : "Save payment"}</button>
      </form>
    </div>
  );
}
