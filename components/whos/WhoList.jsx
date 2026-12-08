"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { loadPayrollSettings, loadPeriod } from "@/lib/payroll";
import { periodFor, personPay, hhmm, periodLabel } from "@/lib/payrollMath";
import { todayISO } from "@/lib/dashboard";
import PayRateSheet from "@/components/payroll/PayRateSheet";
import Link from "next/link";
import { ArrowLeft, Phone, Briefcase, Navigation, ClipboardList, Coffee, LogIn, LogOut, ChevronRight, DollarSign, Wallet } from "lucide-react";
import { hm } from "@/lib/payrollMath";

const time = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const ROLE = { owner: "Owner", manager: "Manager", rep: "Sales rep", crew: "Crew" };
const jobName = (j) => (j ? [j.customer_name, j.service].filter(Boolean).join(" · ") || "Job" : "Not on a job");
const GROUPS = [
  { key: "in", label: "On the clock" },
  { key: "break", label: "On break" },
  { key: "out", label: "Not clocked in" },
];

// The live team list (summary, three groups) and one person's day. Used by the sheet and the pull-down.
export default function WhoList({ data, startWith = null, onNavigate, account }) {
  const [who, setWho] = useState(startWith);
  const row = who && data.rows.find((x) => x.p.id === who);

  if (row) return <PersonDay row={row} jobs={data.jobs} onBack={() => setWho(null)} onNavigate={onNavigate} account={account} />;

  return (
    <div className="who">
      <div className="who-sum">
        <span><i className="tc-dot in" /> <b>{data.working}</b> working</span>
        <span><i className="tc-dot break" /> <b>{data.onBreak}</b> on break</span>
        <span><i className="tc-dot out" /> <b>{data.off}</b> off</span>
        <span className="who-total">{hm(data.teamMs)} on the clock today</span>
      </div>
      {GROUPS.map((g) => {
        const list = data.rows.filter((x) => x.st.state === g.key);
        if (!list.length) return null;
        return (
          <section key={g.key} className="who-group">
            <h3>{g.label} <span className="muted">{list.length}</span></h3>
            <ul>
              {list.map((x) => (
                <li key={`${x.p.id}-${x.st.state}`} className={`who-row st-${x.st.state}`}>
                  <button onClick={() => setWho(x.p.id)} aria-label={`${x.p.full_name || "Teammate"}: open their day`}>
                    <span className={`tc-dot ${x.st.state}`} aria-hidden />
                    <span className="grow who-main">
                      <b>{x.p.full_name || "No name"} <small className="muted">{ROLE[x.p.role] || ""}</small></b>
                      <span className="muted small">
                        {x.st.state === "in" && <>{jobName(x.job)} · in at {time(x.st.shiftStart)}</>}
                        {x.st.state === "break" && <>On break {hm(Date.now() - new Date(x.st.open.started_at).getTime())} · in at {time(x.st.shiftStart)}</>}
                        {x.st.state === "out" && (x.workMs > 0 && x.last ? `Clocked out ${time(x.last.ended_at)} · ${hm(x.workMs)} today` : "Not clocked in today")}
                      </span>
                      {x.st.state !== "out" && x.breakMs > 60000 && <span className="muted small">{hm(x.breakMs)} break today</span>}
                    </span>
                    {x.st.state !== "out" && <span className="ww-time">{hm(x.st.workedMs)}</span>}
                    <ChevronRight size={16} className="muted" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {data.rows.length <= 1 && <p className="muted small">Invite your crew from Team &amp; invites to see them here.</p>}
    </div>
  );
}

function PersonDay({ row, jobs, onBack, onNavigate, account }) {
  const { p, st, todays } = row;
  const tel = p.phone ? `tel:${String(p.phone).replace(/[^\d+]/g, "")}` : "";
  const steps = [];
  for (let i = 0; i < todays.length; i++) {
    const e = todays[i];
    const prev = todays[i - 1];
    if (!prev || !prev.ended_at || Math.abs(new Date(prev.ended_at) - new Date(e.started_at)) > 60000) steps.push({ k: `in-${e.id}`, icon: LogIn, text: `Clocked in ${time(e.started_at)}` });
    steps.push({
      k: e.id, icon: e.kind === "break" ? Coffee : Briefcase, now: !e.ended_at,
      text: `${e.kind === "break" ? "Break" : jobName(jobs[e.job_id])} ${time(e.started_at)}–${e.ended_at ? time(e.ended_at) : "now"}`,
    });
    const next = todays[i + 1];
    if (e.ended_at && (!next || Math.abs(new Date(next.started_at) - new Date(e.ended_at)) > 60000)) steps.push({ k: `out-${e.id}`, icon: LogOut, text: `Clocked out ${time(e.ended_at)}` });
  }
  const go = () => onNavigate && onNavigate();
  return (
    <div className="who who-person">
      <button className="ghost-sm who-back" onClick={onBack}><ArrowLeft size={15} /> Everyone</button>
      <div className="who-phead">
        <div className="avatar">{(p.full_name || "?").slice(0, 1).toUpperCase()}</div>
        <div className="grow">
          <b>{p.full_name || "No name"}</b>
          <span className="muted small">{ROLE[p.role] || ""} · {st.state === "in" ? "On the clock" : st.state === "break" ? "On break" : "Not clocked in"}</span>
        </div>
        {st.state !== "out" && <span className="ww-time">{hm(st.workedMs)}</span>}
      </div>
      <p className="muted small">Today: {hm(row.workMs)} worked{row.breakMs > 60000 ? ` · ${hm(row.breakMs)} break` : ""}</p>
      {steps.length === 0 ? <p className="muted">No time today.</p> : (
        <ol className="who-steps">
          {steps.map((s) => { const I = s.icon; return <li key={s.k} className={s.now ? "now" : ""}><I size={15} /> <span>{s.text}</span></li>; })}
        </ol>
      )}
      {account && ["owner", "manager"].includes(account.profile && account.profile.role) && <PayBox account={account} person={p} onNavigate={go} />}
      <div className="who-acts">
        {tel && <a className="ct-btn" href={tel}><Phone size={17} /> Call</a>}
        {row.job && st.open && <Link className="ct-btn" href={`/jobs/${st.open.job_id}`} onClick={go}><Briefcase size={17} /> Open job</Link>}
        {row.sharing && st.state !== "out" && <Link className="ct-btn" href="/live-map" onClick={go}><Navigation size={17} /> Live map</Link>}
        <Link className="ct-btn" href="/team/timesheets" onClick={go}><ClipboardList size={17} /> Timesheet</Link>
      </div>
    </div>
  );
}

const $ = (n) => `$${(Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Owners/managers: this person's pay rate (change it here) and what they've earned so far this pay period.
function PayBox({ account, person, onNavigate }) {
  const [rate, setRate] = useState(undefined);   // undefined loading, null none
  const [earned, setEarned] = useState(null);
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState("");

  async function load() {
    const { data, error } = await supabase.from("pay_rates").select("*").eq("user_id", person.id).maybeSingle();
    const r = error ? null : data || null;
    setRate(r);
    const st = await loadPayrollSettings(account);
    const period = periodFor(todayISO(), st.settings);
    const raw = await loadPeriod(account, period, st.settings, { userId: person.id });
    if (!raw.error) setEarned({ period, ...personPay({ entries: raw.entries, rate: r, jobs: raw.jobs, settings: st.settings, period, tz: raw.tz }) });
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [person.id]);

  if (rate === undefined) return <div className="who-pay muted small">Loading pay…</div>;
  const jr = rate && rate.job_rates ? Object.entries(rate.job_rates) : [];
  return (
    <div className="who-pay">
      <div className="who-pay-top">
        <DollarSign size={16} />
        <span className="grow">
          {!rate ? <span className="muted">No pay rate yet</span>
            : rate.pay_type === "salary" ? <b>{$(rate.salary_per_period)} per pay period</b>
            : <b>{$(rate.hourly_wage)}/h</b>}
          {rate && rate.pay_type !== "salary" && jr.map(([k, v]) => <span key={k} className="muted small who-jr">{k} {$(v)}/h</span>)}
        </span>
        <button className="ghost-sm" onClick={() => setEdit(true)}>{rate ? "Change pay" : "Set pay"}</button>
      </div>
      {earned && (
        <Link className="who-earned" href="/team/payroll" onClick={onNavigate}>
          <Wallet size={14} /> <span className="grow">{hhmm(earned.hours)} h{rate ? ` · est. ${$(earned.wages + earned.overtime + earned.vacation)} gross` : ""}</span>
          <span className="muted small">{periodLabel(earned.period)}</span> <ChevronRight size={14} />
        </Link>
      )}
      {msg && <p className="muted small">{msg}</p>}
      {edit && <PayRateSheet account={account} person={person} onClose={() => setEdit(false)} onSaved={(m) => { setEdit(false); setMsg(m); load(); }} />}
    </div>
  );
}
