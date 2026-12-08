"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Download, Filter, X, TrendingUp, TrendingDown } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager } from "@/components/AppShell";
import { moneyIn } from "@/lib/quoteMath";
import { EXPENSE_CATS, CAT_BY_KEY } from "@/lib/expenses";
import { loadFinances, summarize } from "@/lib/finances";
import FinanceReminders from "@/components/FinanceReminders";
import { toCsv, downloadText, expensesCsv } from "@/lib/financeExport";

const money = (n) => moneyIn(n, "CAD");
const pct = (n) => (n == null ? "—" : `${Number(n).toFixed(1)}%`);
const iso = (d) => d.toISOString().slice(0, 10);
function preset(key) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (key === "month") return [iso(new Date(y, m, 1)), iso(now)];
  if (key === "last") return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  if (key === "quarter") return [iso(new Date(y, m - 2, 1)), iso(now)];
  if (key === "q") { const qs = Math.floor(m / 3) * 3; return [iso(new Date(y, qs, 1)), iso(new Date(y, qs + 3, 0))]; }
  if (key === "lq") { const qs = Math.floor(m / 3) * 3 - 3; return [iso(new Date(y, qs, 1)), iso(new Date(y, qs + 3, 0))]; }
  if (key === "year") return [`${y}-01-01`, iso(now)];
  return [iso(new Date(y - 1, m + 1, 1)), iso(now)]; // last 12 months
}
const PRESETS = [["month", "This month"], ["last", "Last month"], ["q", "This quarter"], ["lq", "Last quarter"], ["year", "This year"], ["12m", "12 months"]];
const catLabel = (k) => (k === "mileage" ? "Mileage" : (CAT_BY_KEY[k] || {}).label || k);
const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString("en-CA", { month: "short" });
const jobLabel = (j) => `${j.customer_name || "Job"}${j.service ? ` · ${j.service}` : ""}`;

// Owners and managers: the money picture from real records, with filters.
export default function FinancesPage() {
  const account = useAccount();
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [p, setP] = useState("month");
  const [range, setRange] = useState(preset("month"));
  const [f, setF] = useState({ employee: "", client: "", job: "", category: "" });
  const [raw, setRaw] = useState(null);
  const [rem, setRem] = useState(null);
  const [team, setTeam] = useState([]);
  const [clients, setClients] = useState([]);
  const [showF, setShowF] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name").then(({ data }) => setTeam(data || []));
    supabase.from("customers").select("id, name").order("name").limit(2000).then(({ data }) => setClients(data || []));
  }, [allowed, account]);
  useEffect(() => {
    if (!allowed) return;
    setRaw(null);
    loadFinances(account, { from: range[0], to: range[1] }).then(setRaw);
  }, [allowed, account, range]);

  const filters = { ...f, from: range[0], to: range[1] };
  const s = useMemo(() => (raw && !raw.error ? summarize(raw, filters) : null), [raw, f.employee, f.client, f.job, f.category]); // eslint-disable-line react-hooks/exhaustive-deps
  const jobsInRange = useMemo(() => (raw && raw.jobs ? raw.jobs.filter((j) => j.scheduled_on && j.scheduled_on >= range[0] && j.scheduled_on <= range[1] && (!f.client || j.customer_id === f.client)) : []), [raw, range, f.client]);
  const active = Object.values(f).filter(Boolean).length;

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!allowed) return <div className="page"><h1>Finances</h1><p className="muted">Only owners and managers can see company finances.</p></div>;

  function exportProfit() {
    downloadText(`job-profitability-${range[0]}-${range[1]}.csv`, toCsv([
      ["Job", "Client", "Date", "Revenue", "Direct costs", "Overhead", "Commission", "Commission to", "Net profit", "Margin %"],
      ...s.fin.map((x) => [x.job.service || "", x.job.customer_name || "", x.job.scheduled_on || "", x.revenue, x.direct, x.overhead, x.commission, x.commission_to || "", x.net, x.margin]),
    ]));
  }
  const maxMonth = s ? Math.max(1, ...s.months.map((m) => Math.max(m.revenue, m.expenses))) : 1;
  const cats = s ? Object.entries(s.byCat).sort((a, b) => b[1] - a[1]) : [];
  const maxCat = cats.length ? cats[0][1] : 1;

  return (
    <div className="page fin">
      <div className="page-top"><h1>Finances</h1>
        <button className={`ghost-sm ${active ? "on" : ""}`} onClick={() => setShowF(!showF)}><Filter size={15} /> Filters{active ? ` · ${active}` : ""}</button>
      </div>

      <FinanceReminders onLoad={setRem} />

      {/* dates */}
      <div className="fin-presets" role="group" aria-label="Date range">
        {PRESETS.map(([k, l]) => <button key={k} className={p === k ? "on" : ""} onClick={() => { setP(k); setRange(preset(k)); }}>{l}</button>)}
      </div>
      <div className="form-2 fin-dates">
        <input type="date" value={range[0]} max={range[1]} onChange={(e) => { setP(""); setRange([e.target.value, range[1]]); }} aria-label="From" />
        <input type="date" value={range[1]} min={range[0]} onChange={(e) => { setP(""); setRange([range[0], e.target.value]); }} aria-label="To" />
      </div>

      {showF && (
        <div className="panel fin-filters">
          <select className="qb-select" value={f.employee} onChange={(e) => setF({ ...f, employee: e.target.value })}><option value="">All employees</option>{team.map((t) => <option key={t.id} value={t.id}>{t.full_name || "Teammate"}</option>)}</select>
          <select className="qb-select" value={f.client} onChange={(e) => setF({ ...f, client: e.target.value, job: "" })}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="qb-select" value={f.job} onChange={(e) => setF({ ...f, job: e.target.value })}><option value="">All jobs</option>{jobsInRange.map((j) => <option key={j.id} value={j.id}>{jobLabel(j)} · {j.scheduled_on}</option>)}</select>
          <select className="qb-select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">All categories</option>{EXPENSE_CATS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}<option value="mileage">Mileage</option></select>
          {active > 0 && <button className="ghost-sm" onClick={() => setF({ employee: "", client: "", job: "", category: "" })}><X size={15} /> Clear filters</button>}
        </div>
      )}

      {!raw ? <div className="center-pad"><Loader2 className="spin" /></div> : raw.error ? <p className="auth-msg">{raw.error}</p> : (
        <>
          <div className="fin-tiles">
            <div><span>Revenue</span><b>{money(s.revenue)}</b></div>
            <div><span>Expenses</span><b>{money(s.expenses)}</b></div>
            <div><span>Labour{s.payroll > 0 ? <small className="muted"> (incl. {money(s.payroll)} paid payroll)</small> : null}</span><b>{money(s.labour)}</b></div>
            <div><span>Overhead</span><b>{s.scoped ? "—" : money(s.overhead)}</b></div>
            <div className="wide"><span>Net profit{s.commissions ? ` (after ${money(s.commissions)} commission)` : ""}</span><b className={s.net >= 0 ? "good" : "warn"}>{money(s.net)} <small>{pct(s.margin)}</small></b></div>
            <div><span>Avg job margin</span><b>{pct(s.avgMargin)}</b><small className="muted">{s.finalizedCount} finalized</small></div>
            <Link href="/expenses" className="fin-tile-link"><span>Pending approvals</span><b>{rem ? rem.pending : "…"}</b></Link>
          </div>
          <p className="muted small">All amounts before HST.{s.scoped ? " Overhead is only shown company-wide (no client, job or employee filter)." : " Receipts linked to a recurring overhead item are counted once, in Overhead."}{f.category ? " The category filter only changes Expenses." : ""}</p>

          <section className="panel">
            <h2 className="card-label">Month by month</h2>
            <div className="fin-bars" role="img" aria-label="Revenue and costs by month">
              {s.months.map((m) => (
                <div key={m.month} className="fin-bar" title={`${m.month}: revenue ${money(m.revenue)}, costs ${money(m.expenses)}`}>
                  <div className="fin-bar-pair">
                    <i className="rev" style={{ height: `${(m.revenue / maxMonth) * 100}%` }} />
                    <i className="exp" style={{ height: `${(m.expenses / maxMonth) * 100}%` }} />
                  </div>
                  <small>{monthName(m.month)}</small>
                </div>
              ))}
            </div>
            <p className="fin-legend"><i className="rev" /> Revenue <i className="exp" /> Costs (expenses, labour{s.scoped ? "" : ", overhead"})</p>
          </section>

          <section className="panel">
            <h2 className="card-label">Expenses by category</h2>
            {cats.length === 0 ? <p className="muted small">No approved expenses in this range.</p> : (
              <ul className="fin-cats">
                {cats.map(([k, v]) => (
                  <li key={k}>
                    <span>{catLabel(k)}</span>
                    <div className="fin-cat-bar"><i style={{ width: `${(v / maxCat) * 100}%`, background: (CAT_BY_KEY[k] || {}).color || "var(--muted)" }} /></div>
                    <b>{money(v)}</b>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {s.hst && (
            <section className="panel">
              <div className="sec-head"><h2 className="card-label">HST for your return</h2>
                <button className="ghost-sm" onClick={() => downloadText(`hst-${range[0]}-${range[1]}.csv`, toCsv([
                  ["Period", `${range[0]} to ${range[1]}`], [],
                  ["HST collected on invoices", s.hst.collected.toFixed(2)], ["HST paid on expenses (input tax credits)", s.hst.paid.toFixed(2)], ["Net (owing if positive, refund if negative)", s.hst.owing.toFixed(2)], [],
                  ["Invoice #", "Date", "Subtotal", "HST", "Total"], ...raw.invoices.map((i) => [i.number || "", String(i.sent_at || i.issued_at || i.created_at || "").slice(0, 10), i.subtotal, i.tax, i.total]), [],
                  ["Expense date", "Vendor", "Category", "Subtotal", "HST", "Total"], ...raw.expenses.map((e) => [e.spent_on, e.vendor || "", catLabel(e.category), e.subtotal ?? "", e.tax ?? "", e.amount]),
                ]))}><Download size={14} /> For accountant</button>
              </div>
              <ul className="jp-rows">
                <li><span>Collected on invoices</span><b>{money(s.hst.collected)}</b></li>
                <li><span>Paid on expenses (input tax credits)</span><b>−{money(s.hst.paid)}</b></li>
                <li className="total"><span>{s.hst.owing >= 0 ? "Net HST owing" : "Net HST refund"}</span><b>{money(Math.abs(s.hst.owing))}</b></li>
              </ul>
              <p className="muted small">Counts invoices when they&rsquo;re sent and approved receipts by their date. {s.hst.noTax > 0 ? `${s.hst.noTax} receipt${s.hst.noTax === 1 ? " has" : "s have"} no tax amount entered, so ${s.hst.noTax === 1 ? "it isn't" : "they aren't"} counted. ` : ""}Check with your accountant before filing.</p>
            </section>
          )}

          <section className="panel">
            <h2 className="card-label">Most profitable jobs</h2>
            {s.best.length === 0 ? <p className="muted small">Finalize completed jobs (Profitability tab in each job) to rank them here.</p> : <JobList rows={s.best} up />}
            {s.worst.length > 0 && <><h2 className="card-label" style={{ marginTop: 14 }}>Least profitable jobs</h2><JobList rows={s.worst} /></>}
          </section>

          <div className="row-actions fin-exports">
            <button className="ghost-sm" onClick={async () => downloadText(`expenses-${range[0]}-${range[1]}.csv`, await expensesCsv(s.expRows, { where: (e) => {
              const js = (e.expense_allocations || []).map((x) => raw.jobs.find((j) => j.id === x.job_id)).filter(Boolean);
              return js.length ? js.map(jobLabel).join("; ") : e.scope === "client" ? ((clients.find((c) => c.id === e.customer_id) || {}).name || "Client") : "Overhead";
            } }))}><Download size={15} /> Expenses CSV</button>
            <button className="ghost-sm" disabled={!s.fin.length} onClick={exportProfit}><Download size={15} /> Job profit CSV</button>
          </div>
        </>
      )}
    </div>
  );
}

function JobList({ rows, up }) {
  return (
    <ul className="jp-list">
      {rows.map((x) => (
        <li key={x.job.id}>
          {up ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
          <Link href={`/jobs/${x.job.id}#profit`} className="grow">{jobLabel(x.job)}<small className="muted"> · {money(x.revenue)}</small></Link>
          <b className={x.net >= 0 ? "good" : "warn"}>{money(x.net)}</b>
          <small className="fin-m">{pct(x.margin)}</small>
        </li>
      ))}
    </ul>
  );
}
