"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Coffee } from "lucide-react";
import { useAccount } from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { todayISO } from "@/lib/dashboard";
import { periodFor, personPay, dayIn, hoursOf, hhmm, withDefaults } from "@/lib/payrollMath";
import { loadPeriod } from "@/lib/payroll";
import { loadClockSettings } from "@/lib/timeclock";
import PeriodNav from "@/components/payroll/PeriodNav";
import PayRateSheet from "@/components/payroll/PayRateSheet";

const t = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const $ = (n) => `$${(Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Anyone: their own hours for a pay period. Pay only shows when the owner allows it (my_pay()).
export default function MyHours() {
  const account = useAccount();
  const router = useRouter();
  const [settings, setSettings] = useState(null);
  const [period, setPeriod] = useState(null);
  const [raw, setRaw] = useState(null);
  const [pay, setPay] = useState(null);
  const [err, setErr] = useState("");
  const [setting, setSetting] = useState(false); // owner/manager setting their own pay from here
  const [saved, setSaved] = useState("");
  const me = account && account.user ? account.user.id : null;
  const boss = !!(account && account.profile && ["owner", "manager"].includes(account.profile.role));

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    (async () => {
      const cs = await loadClockSettings();
      if (!cs.ready) { setErr("Hours show here once your company switches on the time clock."); setSettings(withDefaults(null)); setPeriod(periodFor(todayISO(), null)); return; }
      const s = withDefaults(cs);
      setSettings(s); setPeriod(periodFor(todayISO(), s));
      const p = await supabase.rpc("my_pay");
      setPay(p.data || null);
    })();
  }, [account]);

  useEffect(() => {
    if (!period || !settings || !me || err) return;
    loadPeriod(account, period, settings, { userId: me }).then((r) => { if (r.error) setErr(r.error); else setRaw(r); });
  }, [period, settings, me, account, err]);

  const sum = useMemo(() => (raw ? personPay({ entries: raw.entries, rate: pay, jobs: raw.jobs, settings, period, tz: raw.tz }) : null), [raw, pay, settings, period]);

  if (!account || !settings || !period) return <div className="auth"><Loader2 className="spin" /></div>;

  const showPay = !!pay && pay.show_pay !== false;
  const byDay = {};
  if (raw) for (const e of raw.entries) { const d = dayIn(e.started_at, raw.tz); if (d >= period.start && d <= period.end) (byDay[d] = byDay[d] || []).push(e); }
  const days = Object.keys(byDay).sort().reverse();

  return (
    <div className="page payroll-page">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.back()} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1 className="grow">My hours</h1>
      </header>
      {!err && (
        <section className="mh-ratecard">
          <span className="mh-ratelabel">Your rate</span>
          {pay ? (
            <>
              <b className="mh-ratevalue">{pay.pay_type === "salary" ? "Salary" : `${$(pay.hourly_wage)}`}{pay.pay_type !== "salary" && <small>/hour</small>}</b>
              {pay.pay_type !== "salary" && Object.entries(pay.job_rates || {}).length > 0 && (
                <ul className="mh-jobrates">{Object.entries(pay.job_rates).map(([k, v]) => <li key={k}>{k} <b>{$(v)}/h</b></li>)}</ul>
              )}
            </>
          ) : boss ? (
            <span className="mh-ratenone mh-ratenone-boss" data-act="mh-noset"><b>Your pay isn&rsquo;t set yet.</b>
              <button className="primary-sm" onClick={() => setSetting(true)} data-act="mh-setpay">Set your pay</button></span>
          ) : <span className="mh-ratenone">Not set yet. Ask your manager to add your pay rate.</span>}
          {saved && <span className="mh-saved" role="status">{saved}</span>}
        </section>
      )}
      {setting && account.profile && (
        <PayRateSheet account={account} person={{ id: me, full_name: account.profile.full_name }} onClose={() => setSetting(false)}
          onSaved={async (m) => { setSetting(false); setSaved(m); const p = await supabase.rpc("my_pay"); setPay(p.data || null); }} />
      )}
      <PeriodNav period={period} settings={settings} onChange={(p) => { setRaw(null); setPeriod(p); }} />
      {err ? <p className="auth-msg">{err}</p> : !raw ? <div className="center-pad"><Loader2 className="spin" /></div> : (
        <>
          <section className="panel mh-sum">
            <div><b>{hhmm(sum.hours)}</b><span className="muted small">hours</span></div>
            <div><b>{hhmm(sum.overtime_hours)}</b><span className="muted small">overtime</span></div>
            <div><b>{hhmm(sum.break_hours)}</b><span className="muted small">breaks</span></div>
            {showPay && pay.pay_type !== "salary" && <div><b>{$(sum.wages + sum.overtime + sum.vacation)}</b><span className="muted small">est. gross</span></div>}
          </section>
          {showPay && pay.pay_type !== "salary" && <p className="muted small">Estimated before deductions, including {settings.vacation_pct}% vacation pay. Your pay stub has the real numbers.</p>}
          {days.length === 0 && <div className="panel"><p className="muted">No time in this pay period yet.</p></div>}
          {days.map((d) => {
            const work = byDay[d].filter((e) => e.kind === "work").reduce((s, e) => s + hoursOf(e), 0);
            return (
              <section key={d} className="panel mh-day">
                <div className="ts-dayhead"><b>{dayName(d)}</b><span>{hhmm(work)} h</span></div>
                <ul>
                  {byDay[d].map((e) => (
                    <li key={e.id} className={`ts-entry ${e.kind}`}>
                      <span className="ts-time">{t(e.started_at)} – {e.ended_at ? t(e.ended_at) : "now"}</span>
                      <span className="grow ts-what">{e.kind === "break" ? <><Coffee size={13} /> Break</> : e.job_id && raw.jobs[e.job_id] ? [raw.jobs[e.job_id].customer_name, raw.jobs[e.job_id].service].filter(Boolean).join(" · ") : e.job_id ? "Job" : "Not on a job"}
                        {e.source !== "clock" && <small className="ts-src">{e.source === "manual" ? "added by manager" : "fixed by manager"}</small>}</span>
                      <span className="ts-h">{hhmm(hoursOf(e))}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <p className="muted small">Something wrong? Tell your manager. They can fix it before the pay period is approved.</p>
        </>
      )}
    </div>
  );
}
