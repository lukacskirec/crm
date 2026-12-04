"use client";

import { useEffect, useState } from "react";
import { Loader2, Clock, Plus, Trash2, Lock, Unlock, AlertTriangle, TrendingUp, TrendingDown, Receipt, Camera, Download } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { moneyIn } from "@/lib/quoteMath";
import { loadJobProfit, computeJob, invoiceNet, saveEstimate, finalizeJob, addLabour, deleteLabour, importTimeclock, BUCKETS } from "@/lib/profit";
import { CAT_BY_KEY } from "@/lib/expenses";
import { toCsv, downloadText } from "@/lib/financeExport";
import { estimateFromQuote } from "@/lib/quoteCosts";
import AddExpense from "@/components/expenses/AddExpense";

const money = (n) => moneyIn(n, "CAD");
const pct = (n) => `${(Number(n) || 0).toFixed(1)}%`;
const METHOD = { days: "days worked", hours: "labour hours", revenue: "revenue" };

// The Profitability tab inside a job (owners and managers). Recalculates from real records every time
// an expense, invoice or labour entry changes.
export default function JobProfit({ account, jobId }) {
  const [d, setD] = useState(null);
  const [team, setTeam] = useState([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [est, setEst] = useState(null);
  const [lab, setLab] = useState(null);
  const [adding, setAdding] = useState(false);
  const [fromQuote, setFromQuote] = useState(false);

  async function load() {
    const res = await loadJobProfit(account, jobId);
    setD(res);
    // no estimate saved yet: start from the quote's internal costs
    const saved = res.profit && res.profit.estimate && Object.keys(res.profit.estimate).length ? res.profit.estimate : null;
    setEst(saved || estimateFromQuote(res.quote) || {});
    setFromQuote(!saved && !!estimateFromQuote(res.quote));
  }
  useEffect(() => {
    load();
    supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name").then(({ data }) => setTeam(data || []));
    // live: recalculate when this job's labour, expenses or invoices change
    const ch = supabase.channel(`profit-${jobId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "labour_entries", filter: `job_id=eq.${jobId}` }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices", filter: `job_id=eq.${jobId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  if (!d) return <div className="center-pad"><Loader2 className="spin" /></div>;
  if (d.error && !d.job) return <p className="auth-msg">{d.error}</p>;
  const n = computeJob(d);
  const final = d.profit && d.profit.finalized_at ? d.profit : null;
  const shown = final && final.snapshot ? { ...n, ...final.snapshot } : n;
  const done = d.job.status === "done";
  const estTotal = Object.values(est || {}).reduce((t, v) => t + (Number(v) || 0), 0);
  const overBudget = estTotal > 0 && n.direct > estTotal + 0.5;

  async function run(key, fn, ok) {
    setBusy(key);
    setMsg("");
    const r = await fn();
    setBusy("");
    if (r && r.error) return setMsg(r.error);
    if (typeof r === "string") return setMsg(r);
    if (ok) setMsg(typeof ok === "function" ? ok(r) : ok);
    load();
  }

  const rows = [
    ["Quoted revenue", shown.quoted],
    ["Invoiced revenue", shown.invoiced],
    ...BUCKETS.map((b) => [b.label, -shown.buckets[b.key]]),
    ["Gross profit", shown.gross, "sub"],
    [`Overhead (shared by ${METHOD[d.setup.method]})`, -shown.overhead],
    [`Sales commission${shown.salesperson ? ` · ${shown.salesperson}` : ""}`, -shown.commission],
    ["Total job cost", shown.totalCost, "muted"],
    ["Net job profit", shown.net, "total"],
  ];

  function exportCsv() {
    downloadText(`job-profit-${(d.job.customer_name || "job").replace(/\W+/g, "-")}.csv`, toCsv([
      ["Job", `${d.job.customer_name || ""} ${d.job.service || ""}`.trim()], ["Date", d.job.scheduled_on || ""], ["Status", d.job.status], [],
      ["Line", "Amount"], ...rows.map(([l, v]) => [l, Math.abs(v).toFixed(2)]), ["Profit margin", pct(shown.margin)], [],
      ["Estimate vs actual", "Estimate", "Actual"], ...BUCKETS.map((b) => [b.label, Number(est[b.key] || 0).toFixed(2), shown.buckets[b.key].toFixed(2)]), [],
      ["Expenses", "Vendor", "Category", "Status", "Amount on this job"], ...d.allocs.map((a) => [a.spent_on, a.vendor, (CAT_BY_KEY[a.category] || {}).label || a.category, a.status, a.cost.toFixed(2)]), [],
      ["Labour", "Worker", "Hours", "Rate", "Cost"], ...d.labour.map((l) => [l.work_date, l.worker_name, l.hours, l.rate, (l.hours * l.rate).toFixed(2)]),
    ]));
  }

  return (
    <div className="jp">
      {d.error && <p className="auth-msg">{d.error}</p>}
      {msg && <p className="auth-msg">{msg}</p>}

      {/* headline */}
      <div className="cstats jp-head">
        <div><span>Revenue</span><b>{money(shown.revenue)}</b></div>
        <div><span>Net profit</span><b className={shown.net >= 0 ? "good" : "warn"}>{money(shown.net)}</b></div>
        <div><span>Margin</span><b className={shown.margin >= 0 ? "good" : "warn"}>{pct(shown.margin)}</b></div>
      </div>

      {!final && overBudget && (
        <p className="jp-warn"><AlertTriangle size={14} /> Over budget: costs so far are {money(n.direct)}, {money(n.direct - estTotal)} more than the {money(estTotal)} estimate.</p>
      )}
      {final ? (
        <p className="jp-final"><Lock size={14} /> Finalized {new Date(final.finalized_at).toLocaleDateString("en-CA", { dateStyle: "medium" })}{final.commission ? ` · ${money(final.commission)} commission${final.commission_to ? ` to ${final.commission_to}` : ""}` : ""}. Numbers below are locked.</p>
      ) : n.pending.length > 0 ? (
        <p className="jp-warn"><AlertTriangle size={14} /> {n.pending.length} expense{n.pending.length === 1 ? "" : "s"} ({money(n.pendingTotal)}) waiting for approval aren&rsquo;t counted yet.</p>
      ) : null}

      <section className="panel">
        <h2 className="card-label">Profit and loss <small className="muted">· before HST</small></h2>
        <ul className="jp-rows">
          {rows.map(([label, v, kind]) => (
            <li key={label} className={kind || ""}><span>{label}</span><b>{v < 0 ? `−${money(-v)}` : money(v)}</b></li>
          ))}
          <li className="sub"><span>Gross margin</span><b>{pct(shown.grossMargin)}</b></li>
          <li className="total"><span>Profit margin</span><b>{pct(shown.margin)}</b></li>
        </ul>
        {!shown.invoiced && shown.quoted > 0 && <p className="muted small">Not invoiced yet, so the quoted price is used as revenue.</p>}
        {!n.rule && shown.salesperson && <p className="muted small">No commission rule for {shown.salesperson}. Add one in Settings → Finances.</p>}
        {n.mileage > 0 && <p className="muted small">Other job costs include {money(n.mileage)} of mileage.</p>}
        {!d.setup.overhead.length && <p className="muted small">No recurring overhead set up yet (Settings → Finances), so none is shared to this job.</p>}
      </section>

      {/* estimate vs actual */}
      <section className="panel">
        <h2 className="card-label">Estimated vs actual costs</h2>
        {fromQuote && !final && <p className="muted small">Estimate filled in from the quote&rsquo;s internal costs. Change it if you like, then Save estimate.</p>}
        <table className="jp-est">
          <thead><tr><th></th><th>Estimate</th><th>Actual</th><th></th></tr></thead>
          <tbody>
            {BUCKETS.map((b) => {
              const e = Number(est[b.key]) || 0;
              const a = shown.buckets[b.key];
              const diff = a - e;
              return (
                <tr key={b.key}>
                  <td>{b.label}</td>
                  <td>{final ? money(e) : <input type="number" inputMode="decimal" min="0" step="1" value={est[b.key] ?? ""} placeholder="0" onChange={(ev) => setEst({ ...est, [b.key]: ev.target.value })} aria-label={`Estimate for ${b.label}`} />}</td>
                  <td>{money(a)}</td>
                  <td className={e ? (diff > 0 ? "over" : "under") : ""}>{e ? (diff > 0 ? <><TrendingUp size={12} /> {money(diff)}</> : <><TrendingDown size={12} /> {money(-diff)}</>) : ""}</td>
                </tr>
              );
            })}
            <tr className="tot"><td>Total</td><td>{money(Object.values(est).reduce((s, v) => s + (Number(v) || 0), 0))}</td><td>{money(shown.direct)}</td><td /></tr>
          </tbody>
        </table>
        {!final && <div className="row-actions"><button className="ghost-sm" onClick={() => run("est", () => saveEstimate(account, jobId, Object.fromEntries(Object.entries(est).map(([k, v]) => [k, Number(v) || 0]))), "Estimate saved.")} disabled={busy === "est"}>{busy === "est" ? <Loader2 size={15} className="spin" /> : "Save estimate"}</button></div>}
      </section>

      {/* expenses */}
      <section className="panel">
        <div className="sec-head"><h2 className="card-label">Expenses on this job</h2>{!final && <button className="dash-add" onClick={() => setAdding(true)}><Camera size={15} /> Add</button>}</div>
        {d.allocs.length === 0 ? <p className="muted small">No expenses yet.</p> : (
          <ul className="jp-list">
            {d.allocs.map((a) => (
              <li key={a.alloc_id}>
                <Receipt size={15} />
                <span className="grow">{a.vendor || (CAT_BY_KEY[a.category] || {}).label}<small className="muted"> · {(CAT_BY_KEY[a.category] || {}).label} · {a.spent_on}{a.amount !== Number(a.expense_amount) ? ` · split of ${money(a.expense_amount)}` : ""}{a.cost !== a.amount ? ` · ${money(a.amount)} with tax` : ""}</small></span>
                {a.status !== "approved" && <small className={`jp-st ${a.status}`}>{a.status}</small>}
                <b>{money(a.cost)}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* labour */}
      <section className="panel">
        <div className="sec-head">
          <h2 className="card-label">Labour · {n.hours} h</h2>
          {!final && (
            <span className="jp-lab-btns">
              <button className="ghost-sm" disabled={busy === "tc"} onClick={() => run("tc", () => importTimeclock(account, d.job, d.labour, d.setup.rates, team), (r) => `Added ${r.added} from the time clock.${r.missingRates ? ` ${r.missingRates} without a cost rate: set rates in Settings → Finances.` : ""}`)}>
                {busy === "tc" ? <Loader2 size={14} className="spin" /> : <Clock size={14} />} From time clock
              </button>
              <button className="dash-add" onClick={() => setLab({ user_id: "", worker_name: "", work_date: d.job.scheduled_on || new Date().toISOString().slice(0, 10), hours: "", rate: "" })}><Plus size={15} /> Add</button>
            </span>
          )}
        </div>
        {d.labour.length === 0 ? <p className="muted small">No labour yet. Pull hours from the time clock, or add them by hand.</p> : (
          <ul className="jp-list">
            {d.labour.map((l) => (
              <li key={l.id}>
                <Clock size={15} />
                <span className="grow">{l.worker_name || "Worker"}<small className="muted"> · {l.work_date} · {l.hours} h × {money(l.rate)}{l.source === "timeclock" ? " · time clock" : ""}{l.note ? ` · ${l.note}` : ""}</small></span>
                <b>{money(l.hours * l.rate)}</b>
                {!final && <button className="icon-plain" onClick={() => run("del", () => deleteLabour(l.id))} aria-label="Remove labour entry"><Trash2 size={15} /></button>}
              </li>
            ))}
          </ul>
        )}
        {lab && (
          <div className="jp-labform">
            <select className="qb-select" value={lab.user_id} onChange={(e) => { const p = team.find((t) => t.id === e.target.value); setLab({ ...lab, user_id: e.target.value, worker_name: p ? p.full_name || "" : lab.worker_name, rate: e.target.value && d.setup.rates[e.target.value] != null ? d.setup.rates[e.target.value] : lab.rate }); }}>
              <option value="">Someone not on the app</option>
              {team.map((t) => <option key={t.id} value={t.id}>{t.full_name || "Teammate"}</option>)}
            </select>
            {!lab.user_id && <input placeholder="Name" value={lab.worker_name} onChange={(e) => setLab({ ...lab, worker_name: e.target.value })} />}
            <div className="form-2">
              <input type="date" value={lab.work_date} onChange={(e) => setLab({ ...lab, work_date: e.target.value })} aria-label="Date" />
              <input type="number" inputMode="decimal" step="0.25" min="0" placeholder="Hours" value={lab.hours} onChange={(e) => setLab({ ...lab, hours: e.target.value })} />
            </div>
            <input type="number" inputMode="decimal" step="0.5" min="0" placeholder="Cost per hour" value={lab.rate} onChange={(e) => setLab({ ...lab, rate: e.target.value })} />
            <div className="row-actions">
              <button className="ghost-sm" onClick={() => setLab(null)}>Cancel</button>
              <button className="primary-sm" disabled={!(Number(lab.hours) > 0) || busy === "lab"} onClick={() => run("lab", async () => { const e = await addLabour(account, jobId, lab); if (!e) setLab(null); return e; })}>Add labour</button>
            </div>
          </div>
        )}
      </section>

      {/* invoices */}
      <section className="panel">
        <h2 className="card-label">Invoices</h2>
        {d.invoices.length === 0 ? <p className="muted small">No invoices for this job yet.</p> : (
          <ul className="jp-list">{d.invoices.map((i) => <li key={i.id}><Receipt size={15} /><span className="grow">Invoice #{i.number || "—"}<small className="muted"> · {i.status}</small></span><b>{money(invoiceNet(i))}</b></li>)}</ul>
        )}
      </section>

      <div className="row-actions jp-actions">
        <button className="ghost-sm" onClick={exportCsv}><Download size={15} /> Export</button>
        <span className="grow" />
        {final ? (
          <button className="ghost-sm" onClick={() => run("fin", () => finalizeJob(account, jobId, n, true), "Unlocked. Numbers update live again.")}><Unlock size={15} /> Unlock</button>
        ) : (
          <button className="primary-sm" disabled={!done || n.pending.length > 0 || busy === "fin"} title={!done ? "Mark the job Completed first" : n.pending.length ? "Approve or reject its pending expenses first" : ""}
            onClick={() => run("fin", () => finalizeJob(account, jobId, n), `Finalized.${n.commission ? ` ${money(n.commission)} commission recorded${n.salesperson ? ` for ${n.salesperson}` : ""}.` : ""}`)}>
            {busy === "fin" ? <Loader2 size={15} className="spin" /> : <Lock size={15} />} Finalize profit
          </button>
        )}
      </div>
      {!final && (!done || n.pending.length > 0) && <p className="muted small" style={{ textAlign: "right" }}>{!done ? "You can finalize once the job is marked Completed." : "Approve or reject its pending expenses first."}</p>}

      {adding && <AddExpense account={account} presetJobId={jobId} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}
