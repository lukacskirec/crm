"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Loader2, AlertTriangle, Download, FileText, CheckCircle2, Settings2, Undo2 } from "lucide-react";
import { useAccount, isManager } from "@/components/AppShell";
import { todayISO } from "@/lib/dashboard";
import { periodFor, periodLabel, hhmm } from "@/lib/payrollMath";
import { loadPayrollSettings, loadTeam, loadPeriod, computePeriod, markPaid, pastPeriods, wagepointCsv, quickbooksCsv, payrollPrintable } from "@/lib/payroll";
import PeriodNav from "@/components/payroll/PeriodNav";
import PayrollSettings from "@/components/payroll/PayrollSettings";

const $ = (n) => `$${(Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function Payroll() {
  const account = useAccount();
  const router = useRouter();
  const [settings, setSettings] = useState(null);
  const [period, setPeriod] = useState(null);
  const [team, setTeam] = useState([]);
  const [raw, setRaw] = useState(null);
  const [past, setPast] = useState([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [setup, setSetup] = useState(false);
  const manager = account && isManager(account);

  useEffect(() => {
    if (!account) return;
    if (!manager) { router.replace("/hours"); return; }
    (async () => {
      const [s, tm] = await Promise.all([loadPayrollSettings(account), loadTeam(account)]);
      if (s.error) setErr(s.error);
      setSettings(s.settings); setTeam(tm);
      setPeriod(periodFor(todayISO(), s.settings));
      if (!s.saved) setSetup(true);
    })();
  }, [account, manager, router]);

  async function load(p = period) {
    if (!p || !settings) return;
    const [r, ps] = await Promise.all([loadPeriod(account, p, settings), pastPeriods()]);
    if (r.error) { setErr(r.error); setRaw(null); return; }
    setErr(""); setRaw(r); setPast(ps);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [period, settings]);
  const result = useMemo(() => (raw && settings && period ? computePeriod(raw, team, period, settings) : null), [raw, team, period, settings]);

  if (!account || !settings || !period) return <div className="auth"><Loader2 className="spin" /></div>;

  async function paid(undo) {
    if (!undo && result.warnings.length && !window.confirm(`${result.warnings.join("\n")}\n\nMark this pay period as paid anyway?`)) return;
    setBusy("paid"); setMsg("");
    const e = await markPaid(account, period, result, undo);
    setBusy("");
    if (e) setMsg(e); else { setMsg(undo ? "Marked as not paid." : "Marked as paid. Profit now uses these payroll numbers for this period."); load(); }
  }
  const isPaid = raw && raw.paid && raw.paid.paid_at;

  return (
    <div className="page payroll-page">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.push("/team")} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1 className="grow">Payroll</h1>
        <button className="icon-plain" onClick={() => setSetup(true)} aria-label="Payroll settings"><Settings2 size={20} /></button>
      </header>
      <div className="pr-tabs">
        <Link href="/team/timesheets">Timesheets</Link>
        <span className="on">Payroll</span>
      </div>
      <PeriodNav period={period} settings={settings} onChange={setPeriod} />
      {err && <p className="auth-msg">{err}</p>}
      {msg && <p className="auth-msg">{msg}</p>}

      {!raw && !err ? <div className="center-pad"><Loader2 className="spin" /></div> : result && (
        <>
          {isPaid && <p className="pr-paid"><CheckCircle2 size={18} /> Paid {new Date(raw.paid.paid_at).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" })}</p>}
          {result.warnings.map((w) => <p key={w} className="tc-warn"><AlertTriangle size={15} /> <span className="grow">{w}</span></p>)}

          {result.rows.length === 0 ? <div className="panel"><p className="muted">Nobody has time or pay in this period yet.</p></div> : (
            <ul className="pr-people">
              {result.rows.map((x) => (
                <li key={x.person.id} className="panel pr-person">
                  <div className="pr-ptop">
                    <div className="avatar">{(x.person.full_name || "?").slice(0, 1).toUpperCase()}</div>
                    <div className="grow">
                      <b>{x.person.full_name || "No name"}</b>
                      <span className="muted small">{x.salary ? "Salary" : x.rate ? `${$(x.rate.hourly_wage)}/h` : "No pay rate"}{x.approved ? " · approved" : x.hours > 0 ? " · not approved" : ""}</span>
                    </div>
                    <b className="pr-total">{$(x.total)}</b>
                  </div>
                  <dl className="pr-lines">
                    <div><dt>Regular</dt><dd>{hhmm(x.regular)} h</dd><dd>{$(x.wages)}</dd></div>
                    {(x.overtime_hours > 0 || x.overtime > 0) && <div><dt>Overtime</dt><dd>{hhmm(x.overtime_hours)} h</dd><dd>{$(x.overtime)}</dd></div>}
                    {x.commission > 0 && <div><dt>Commission</dt><dd /><dd>{$(x.commission)}</dd></div>}
                    <div><dt>Vacation pay</dt><dd>{settings.vacation_pct}%</dd><dd>{$(x.vacation)}</dd></div>
                    {(x.bonuses || []).map((b, i) => <div key={i} className="pr-bonus"><dt>Bonus: {b.goal_name}</dt><dd /><dd>{$(b.amount)}</dd></div>)}
                  </dl>
                </li>
              ))}
            </ul>
          )}

          {result.rows.length > 0 && (
            <section className="panel pr-totals">
              <h2>Totals</h2>
              <dl className="pr-lines">
                <div><dt>Regular</dt><dd>{hhmm(result.totals.regular)} h</dd><dd>{$(result.totals.wages)}</dd></div>
                <div><dt>Overtime</dt><dd>{hhmm(result.totals.overtime_hours)} h</dd><dd>{$(result.totals.overtime)}</dd></div>
                <div><dt>Commission</dt><dd /><dd>{$(result.totals.commission)}</dd></div>
                <div><dt>Vacation pay</dt><dd /><dd>{$(result.totals.vacation)}</dd></div>
                {result.totals.bonus > 0 && <div><dt>Goal bonuses</dt><dd /><dd>{$(result.totals.bonus)}</dd></div>}
                <div className="grand"><dt>Gross pay</dt><dd /><dd>{$(result.totals.total)}</dd></div>
              </dl>
              <p className="muted small">Gross pay before deductions. Your payroll service works out CPP, EI and income tax, and pays everyone.</p>
              <div className="pr-dl">
                <button className="ghost" onClick={() => wagepointCsv(result, period, settings)}><Download size={16} /> Download for Wagepoint</button>
                <button className="ghost" onClick={() => quickbooksCsv(result, period, raw)}><Download size={16} /> Download for QuickBooks Payroll</button>
                <button className="ghost" onClick={() => { if (!payrollPrintable(result, period, settings, account.company.name)) setMsg("Your browser blocked the new window. Allow pop-ups for Crewly and try again."); }}><FileText size={16} /> Download PDF</button>
              </div>
              <p className="muted small">Wagepoint: type the hours, overtime, vacation and commission into the pay run from the file. QuickBooks: one line per day and job, for QuickBooks import tools or your bookkeeper.</p>
              {isPaid
                ? <button className="ghost-sm" disabled={!!busy} onClick={() => paid(true)}><Undo2 size={15} /> Not paid yet</button>
                : <button className="primary" disabled={!!busy} onClick={() => paid(false)}>{busy === "paid" ? <Loader2 size={18} className="spin" /> : <CheckCircle2 size={18} />} Mark as paid</button>}
            </section>
          )}

          {past.length > 0 && (
            <section className="panel">
              <h2>Past pay periods</h2>
              <ul className="pr-past">
                {past.map((p) => (
                  <li key={p.period_start}>
                    <button onClick={() => setPeriod({ start: p.period_start, end: p.period_end })}>
                      <span className="grow"><b>{periodLabel({ start: p.period_start, end: p.period_end })}</b><span className="muted small">Paid {new Date(p.paid_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })} · {hhmm((p.totals && p.totals.hours) || 0)} h</span></span>
                      <b>{$(p.totals && p.totals.total)}</b>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {setup && <PayrollSettings account={account} settings={settings} first onClose={() => setSetup(false)} onSaved={(s) => { setSettings(s); setSetup(false); setPeriod(periodFor(todayISO(), s)); }} />}
    </div>
  );
}
