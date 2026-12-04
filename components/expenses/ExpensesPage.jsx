"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Receipt, Check, X, Pencil, Trash2, DollarSign, AlertTriangle, Camera, Download, Undo2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager } from "@/components/AppShell";
import { StatusPill, SearchBar } from "@/components/ListTools";
import { moneyIn } from "@/lib/quoteMath";
import { EXPENSE_CATS, CAT_BY_KEY, STATUS, loadExpenses, receiptUrls, reviewExpense, markReimbursed, deleteExpense } from "@/lib/expenses";
import { expensesCsv, downloadText, receiptsPrintable } from "@/lib/financeExport";
import AddExpense from "@/components/expenses/AddExpense";
import MileageTab from "@/components/expenses/MileageTab";

const money = (n) => moneyIn(n, "CAD");
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });

export default function ExpensesPage() {
  const account = useAccount();
  const manager = isManager(account);
  const cloud = account && account.mode === "cloud";
  const [tab, setTab] = useState(null);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [jobs, setJobs] = useState({});
  const [customers, setCustomers] = useState({});
  const [urls, setUrls] = useState({});
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(null);
  const [editing, setEditing] = useState(null);
  const [term, setTerm] = useState("");
  const [cat, setCat] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const activeTab = tab || (manager ? "pending" : "mine");
  useEffect(() => {
    const t = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab");
    if (t && manager) setTab(t);
  }, [manager]);

  async function load() {
    if (!cloud) return;
    const res = await loadExpenses({ mine: !manager || activeTab === "mine", from: from || undefined, to: to || undefined }, account);
    if (res.error) { setErr(res.error); setRows([]); return; }
    setErr("");
    setRows(res.rows);
    const jobIds = [...new Set(res.rows.flatMap((e) => (e.expense_allocations || []).map((a) => a.job_id)).filter(Boolean))];
    const custIds = [...new Set(res.rows.map((e) => e.customer_id).filter(Boolean))];
    const [j, c, u] = await Promise.all([
      jobIds.length ? supabase.from("jobs").select("id, customer_name, service, scheduled_on").in("id", jobIds) : { data: [] },
      custIds.length ? supabase.from("customers").select("id, name").in("id", custIds) : { data: [] },
      receiptUrls(res.rows.slice(0, 60).map((e) => e.receipt_path)),
    ]);
    setJobs(Object.fromEntries((j.data || []).map((x) => [x.id, x])));
    setCustomers(Object.fromEntries((c.data || []).map((x) => [x.id, x])));
    setUrls(u);
  }
  useEffect(() => { if (account) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [account, activeTab, from, to]);

  // live: new submissions show up for approvers
  useEffect(() => {
    if (!cloud || !manager) return;
    const ch = supabase.channel("expenses-live").on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, manager]);

  const where = (e) => {
    const a = (e.expense_allocations || []).filter((x) => x.job_id);
    if (e.scope === "job" && a.length) return a.length > 1 ? `Split across ${a.length} jobs` : (jobs[a[0].job_id] ? `${jobs[a[0].job_id].customer_name || "Job"}${jobs[a[0].job_id].service ? ` · ${jobs[a[0].job_id].service}` : ""}` : "Job");
    if (e.scope === "client") return customers[e.customer_id] ? customers[e.customer_id].name : "Client";
    return "Overhead";
  };

  const shown = useMemo(() => (rows || []).filter((e) => {
    if (activeTab === "pending" && e.status !== "pending") return false;
    if (activeTab === "reimburse" && !(e.reimbursable && !e.reimbursed_at && e.status === "approved")) return false;
    if (activeTab === "noreceipt" && e.receipt_path) return false;
    if (cat && e.category !== cat) return false;
    if (term) {
      const t = term.toLowerCase();
      if (![e.vendor, e.description, e.submitted_by_name, where(e), CAT_BY_KEY[e.category] && CAT_BY_KEY[e.category].label].some((v) => (v || "").toLowerCase().includes(t))) return false;
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, activeTab, cat, term, jobs, customers]);

  const count = (fn) => (rows || []).filter(fn).length;
  const tabs = manager ? [
    { key: "pending", label: "Needs approval", n: count((e) => e.status === "pending") },
    { key: "all", label: "All" },
    { key: "reimburse", label: "To reimburse", n: count((e) => e.reimbursable && !e.reimbursed_at && e.status === "approved") },
    { key: "noreceipt", label: "No receipt", n: count((e) => !e.receipt_path) },
    { key: "mine", label: "Mine" },
    { key: "mileage", label: "Mileage" },
  ] : [{ key: "mine", label: "My expenses" }, { key: "mileage", label: "Mileage" }];
  const total = shown.reduce((s, e) => s + Number(e.amount || 0), 0);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><header className="page-top"><h1>Expenses</h1></header><p className="auth-msg">Sign in to track expenses and receipts.</p></div>;

  async function act(fn) {
    const e = await fn();
    if (e) return setErr(e);
    setOpen(null);
    load();
  }

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Expenses</h1>
        {manager && <Link href="/finances" className="ghost-sm">Finances</Link>}
      </header>
      {err && <p className="auth-msg">{err}</p>}

      <div className="qfilters">
        {tabs.map((t) => (
          <button key={t.key} className={activeTab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}{t.n != null && <span>{t.n}</span>}</button>
        ))}
      </div>
      {activeTab === "mileage" ? <MileageTab account={account} /> : (<>
      <SearchBar value={term} onChange={setTerm} />
      <div className="list-tools ex-filters">
        <label className="mini-select"><select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{EXPENSE_CATS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        <label className="mini-select"><span className="muted small">From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="mini-select"><span className="muted small">To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>

      {rows === null ? <div className="center-pad"><Loader2 className="spin" /></div> : (
        <>
          <div className="crow-top">
            <span className="muted small">{shown.length} expense{shown.length === 1 ? "" : "s"} · {money(total)}</span>
            {manager && shown.length > 0 && (
              <span className="ex-export">
                <button className="ghost-sm" onClick={async () => downloadText(`expenses-${new Date().toISOString().slice(0, 10)}.csv`, await expensesCsv(shown, { where }))}><Download size={14} /> CSV</button>
                <button className="ghost-sm" onClick={() => receiptsPrintable(shown.filter((e) => e.receipt_path), { where })}><Receipt size={14} /> Receipts PDF</button>
              </span>
            )}
          </div>
          {shown.length === 0 ? (
            <section className="panel empty-big">
              <div className="empty-icon"><Receipt size={28} /></div>
              <b>{activeTab === "pending" ? "Nothing waiting for approval" : "No expenses here yet"}</b>
              <p className="muted small">Tap the camera button to snap a receipt.</p>
            </section>
          ) : (
            <ul className="ex-list">
              {shown.map((e) => {
                const c = CAT_BY_KEY[e.category] || CAT_BY_KEY.other;
                return (
                  <li key={e.id}>
                    <button type="button" onClick={() => setOpen(e)}>
                      <span className="ex-thumb" style={{ "--c": c.color }}>
                        {urls[e.receipt_path] && !e.receipt_path.endsWith(".pdf") ? <img src={urls[e.receipt_path]} alt="" loading="lazy" /> : <Receipt size={18} />}
                      </span>
                      <span className="grow">
                        <b>{e.vendor || c.label}</b>
                        <span className="muted small">{c.label} · {where(e)}</span>
                        <span className="muted small">{day(e.spent_on)}{e.submitted_by_name ? ` · ${e.submitted_by_name}` : ""}{!e.receipt_path ? " · no receipt" : ""}</span>
                      </span>
                      <span className="ex-right">
                        <b>{money(e.amount)}</b>
                        {e.status !== "approved" && <StatusPill label={STATUS[e.status].label} hue={STATUS[e.status].hue} />}
                        {e.reimbursable && e.status === "approved" && <small className={e.reimbursed_at ? "ex-paid" : "ex-owe"}>{e.reimbursed_at ? "Paid back" : "Owed back"}</small>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <button className="ex-fab" onClick={() => setAdding(true)} aria-label="Add expense"><Camera size={24} /><span>Add expense</span></button>
      </>)}

      {adding && <AddExpense account={account} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {editing && <AddExpense account={account} existing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setOpen(null); load(); }} />}

      {open && (
        <ExpenseSheet e={open} url={urls[open.receipt_path]} where={where(open)} manager={manager} mine={open.submitted_by === account.user.id}
          onClose={() => setOpen(null)}
          onEdit={() => setEditing(open)}
          onApprove={() => act(() => reviewExpense(open.id, "approved"))}
          onReject={(note) => act(() => reviewExpense(open.id, "rejected", note))}
          onReopen={() => act(() => reviewExpense(open.id, "pending"))}
          onReimburse={(yes) => act(() => markReimbursed(open.id, yes))}
          onDelete={() => act(() => deleteExpense(open.id))} />
      )}
    </div>
  );
}

function ExpenseSheet({ e, url, where, manager, mine, onClose, onEdit, onApprove, onReject, onReopen, onReimburse, onDelete }) {
  const [note, setNote] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [armed, setArmed] = useState(false);
  const c = CAT_BY_KEY[e.category] || CAT_BY_KEY.other;
  const canEdit = manager || (mine && e.status === "pending");
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass" onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label="Expense">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{e.vendor || c.label} · {money(e.amount)}</h2>
        {url && (e.receipt_path.endsWith(".pdf")
          ? <a className="ghost-sm" href={url} target="_blank" rel="noreferrer"><Receipt size={15} /> Open receipt (PDF)</a>
          : <a className="ax-receipt" href={url} target="_blank" rel="noreferrer"><img src={url} alt="Receipt" /></a>)}
        {!e.receipt_path && <p className="ax-noreceipt"><AlertTriangle size={15} /> No receipt attached.</p>}
        <dl className="cinfo">
          <dt>Status</dt><dd><StatusPill label={STATUS[e.status].label} hue={STATUS[e.status].hue} />{e.review_note && <span className="muted small"> {e.review_note}</span>}</dd>
          <dt>Date</dt><dd>{day(e.spent_on)}</dd>
          <dt>Category</dt><dd>{c.label}</dd>
          <dt>For</dt><dd>{where}</dd>
          {(e.expense_allocations || []).filter((a) => a.job_id).length > 1 && (<><dt>Split</dt><dd>{e.expense_allocations.filter((a) => a.job_id).map((a) => money(a.amount)).join(" + ")}</dd></>)}
          {e.subtotal != null && <><dt>Subtotal</dt><dd>{money(e.subtotal)}</dd></>}
          {e.tax != null && <><dt>Sales tax</dt><dd>{money(e.tax)}</dd></>}
          {e.description && <><dt>Note</dt><dd>{e.description}</dd></>}
          {e.submitted_by_name && <><dt>Submitted by</dt><dd>{e.submitted_by_name}</dd></>}
          {e.reimbursable && <><dt>Pay back</dt><dd>{e.reimbursed_at ? `Paid back ${new Date(e.reimbursed_at).toLocaleDateString("en-CA")}` : "Yes, they paid personally"}</dd></>}
        </dl>

        {manager && e.status === "pending" && !rejecting && (
          <div className="row-actions">
            <button className="ghost-sm" onClick={() => setRejecting(true)}><X size={15} /> Reject</button>
            <button className="primary-sm" onClick={onApprove}><Check size={15} /> Approve</button>
          </div>
        )}
        {rejecting && (
          <div className="ex-reject">
            <input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Why? (they'll see this)" autoFocus />
            <button className="ghost-sm" onClick={() => setRejecting(false)}>Cancel</button>
            <button className="danger-btn" onClick={() => onReject(note)}>Reject</button>
          </div>
        )}
        {manager && e.status !== "pending" && <button className="link ex-reopen" onClick={onReopen}><Undo2 size={13} /> Move back to Needs approval</button>}
        {manager && e.reimbursable && e.status === "approved" && (
          <button className="ghost-sm" onClick={() => onReimburse(!e.reimbursed_at)}><DollarSign size={15} /> {e.reimbursed_at ? "Mark not paid back" : "Mark paid back"}</button>
        )}
        {canEdit && (
          <div className="row-actions">
            <button className={`danger-btn${armed ? " armed" : ""}`} onClick={() => (armed ? onDelete() : setArmed(true))}><Trash2 size={15} /> {armed ? "Tap again to delete" : "Delete"}</button>
            <span className="grow" />
            <button className="ghost-sm" onClick={onEdit}><Pencil size={15} /> Edit</button>
          </div>
        )}
      </div>
    </div>
  );
}
