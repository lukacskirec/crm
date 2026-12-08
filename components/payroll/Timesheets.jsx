"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Loader2, Check, Lock, Unlock, Plus, MapPin, ChevronDown, Pencil, History, Coffee, Wallet, Settings2 } from "lucide-react";
import { useAccount, isManager } from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { todayISO } from "@/lib/dashboard";
import { periodFor, dayIn, hoursOf, hhmm, r2 } from "@/lib/payrollMath";
import { loadPayrollSettings, loadTeam, loadPeriod, computePeriod, approve, unlock, editEntry, addEntry, deleteEntry } from "@/lib/payroll";
import PeriodNav from "@/components/payroll/PeriodNav";
import PayrollSettings from "@/components/payroll/PayrollSettings";

const t = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
// <input type="datetime-local"> wants local "YYYY-MM-DDTHH:mm"
const toLocal = (ts) => { if (!ts) return ""; const d = new Date(ts); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromLocal = (v) => (v ? new Date(v).toISOString() : null);
const mapLink = (lat, lng) => `https://maps.google.com/?q=${lat},${lng}`;

export default function Timesheets() {
  const account = useAccount();
  const router = useRouter();
  const [settings, setSettings] = useState(null);
  const [period, setPeriod] = useState(null);
  const [team, setTeam] = useState([]);
  const [raw, setRaw] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState("");
  const [edit, setEdit] = useState(null);   // { entry } or { user, add: true }
  const [busy, setBusy] = useState("");
  const [showLog, setShowLog] = useState(false);
  const [setup, setSetup] = useState(false);
  const [jobs, setJobs] = useState([]);

  const manager = account && isManager(account);
  const owner = account && account.profile && account.profile.role === "owner";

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
    const r = await loadPeriod(account, p, settings);
    if (r.error) { setErr(r.error); setRaw(null); return; }
    setErr(""); setRaw(r);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [period, settings]);
  useEffect(() => {
    if (!period) return;
    supabase.from("jobs").select("id, customer_name, service, scheduled_on").gte("scheduled_on", period.start).lte("scheduled_on", period.end).neq("status", "cancelled").order("scheduled_on").limit(300)
      .then(({ data }) => setJobs(data || []));
  }, [period]);

  const result = useMemo(() => (raw && settings && period ? computePeriod(raw, team, period, settings) : null), [raw, team, period, settings]);

  if (!account || !settings || !period) return <div className="auth"><Loader2 className="spin" /></div>;

  const pending = result ? result.rows.filter((x) => !x.approved && x.hours > 0) : [];
  async function doApprove(ids) {
    setBusy("approve"); setMsg("");
    const e = await approve(account, ids, period);
    setBusy(""); if (e) setMsg(e); else { setMsg(ids.length > 1 ? "All timesheets approved and locked." : "Approved and locked."); load(); }
  }
  async function doUnlock(id) {
    setBusy("unlock" + id); setMsg("");
    const e = await unlock(account, id, period);
    setBusy(""); if (e) setMsg(e); else { setMsg("Unlocked. You can change it again."); load(); }
  }

  const jobById = { ...(raw ? raw.jobs : {}), ...Object.fromEntries(jobs.map((j) => [j.id, j])) };
  const name = (id) => (team.find((p) => p.id === id) || {}).full_name || "Someone";

  return (
    <div className="page payroll-page">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.push("/team")} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1 className="grow">Timesheets</h1>
        <button className="icon-plain" onClick={() => setSetup(true)} aria-label="Payroll settings"><Settings2 size={20} /></button>
      </header>
      <div className="pr-tabs">
        <span className="on">Timesheets</span>
        <Link href="/team/payroll">Payroll</Link>
      </div>
      <PeriodNav period={period} settings={settings} onChange={setPeriod} />
      {err && <p className="auth-msg">{err}</p>}
      {msg && <p className="auth-msg">{msg}</p>}

      {!raw && !err ? <div className="center-pad"><Loader2 className="spin" /></div> : result && (
        <>
          {pending.length > 1 && (
            <button className="primary pr-approve-all" disabled={!!busy} onClick={() => doApprove(pending.map((x) => x.person.id))}>
              {busy === "approve" ? <Loader2 size={18} className="spin" /> : <Check size={18} />} Approve all ({pending.length})
            </button>
          )}
          {result.rows.length === 0 && <div className="panel"><p className="muted">No time in this pay period yet. Hours show up here when people clock in.</p></div>}
          <ul className="ts-people">
            {result.rows.map((x) => {
              const isOpen = open === x.person.id;
              const byDay = {};
              for (const e of x.entries) (byDay[dayIn(e.started_at, raw.tz)] = byDay[dayIn(e.started_at, raw.tz)] || []).push(e);
              const days = Object.keys(byDay).sort();
              const otDay = Object.fromEntries(x.days.map((d) => [d.day, d]));
              return (
                <li key={x.person.id} className={`panel ts-person${x.approved ? " approved" : ""}`}>
                  <button className="ts-top" onClick={() => setOpen(isOpen ? "" : x.person.id)} aria-expanded={isOpen}>
                    <div className="avatar">{(x.person.full_name || "?").slice(0, 1).toUpperCase()}</div>
                    <span className="grow">
                      <b>{x.person.full_name || "No name"}</b>
                      <span className="muted small">{hhmm(x.hours)} h{x.overtime_hours > 0 ? ` · ${hhmm(x.overtime_hours)} overtime` : ""}{x.break_hours > 0 ? ` · ${hhmm(x.break_hours)} breaks` : ""}</span>
                    </span>
                    {x.open ? <span className="qpill" style={{ "--h": "#f59e0b" }}>On the clock</span> : x.approved ? <span className="qpill" style={{ "--h": "#22c55e" }}><Lock size={12} /> Approved</span> : <span className="qpill" style={{ "--h": "#60a5fa" }}>To approve</span>}
                    <ChevronDown size={18} className={`ct-chev${isOpen ? " up" : ""}`} />
                  </button>
                  {isOpen && (
                    <div className="ts-body">
                      {days.map((d) => (
                        <div key={d} className="ts-day">
                          <div className="ts-dayhead"><b>{dayName(d)}</b><span className="muted small">{hhmm((otDay[d] || {}).hours || 0)} h{(otDay[d] || {}).ot ? ` · ${hhmm(otDay[d].ot)} OT` : ""}</span></div>
                          <ul>
                            {byDay[d].map((e) => (
                              <li key={e.id} className={`ts-entry ${e.kind}`}>
                                <button disabled={!!x.approved} onClick={() => setEdit({ entry: e, user: x.person.id })}>
                                  <span className="ts-time">{t(e.started_at)} – {e.ended_at ? t(e.ended_at) : "now"}</span>
                                  <span className="grow ts-what">{e.kind === "break" ? <><Coffee size={13} /> Break</> : e.job_id ? [jobById[e.job_id] && jobById[e.job_id].customer_name, jobById[e.job_id] && jobById[e.job_id].service].filter(Boolean).join(" · ") || "Job" : "Not on a job"}
                                    {e.source !== "clock" && <small className="ts-src">{e.source === "manual" ? "added" : "edited"}</small>}
                                    {e.note && <small className="muted"> · {e.note}</small>}
                                  </span>
                                  <span className="ts-h">{hhmm(hoursOf(e))}</span>
                                  {!x.approved && <Pencil size={14} className="muted" />}
                                </button>
                                {(e.start_lat != null || e.end_lat != null) && (
                                  <span className="ts-gps">
                                    {e.start_lat != null && <a href={mapLink(e.start_lat, e.start_lng)} target="_blank" rel="noreferrer"><MapPin size={12} /> In</a>}
                                    {e.end_lat != null && <a href={mapLink(e.end_lat, e.end_lng)} target="_blank" rel="noreferrer"><MapPin size={12} /> Out</a>}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      <div className="btn-row">
                        {!x.approved && <button className="ghost-sm" onClick={() => setEdit({ user: x.person.id, add: true })}><Plus size={15} /> Add time</button>}
                        {!x.approved && x.hours > 0 && <button className="primary slim" disabled={!!busy || !!x.open} onClick={() => doApprove([x.person.id])}><Check size={16} /> Approve</button>}
                        {x.approved && owner && <button className="ghost-sm" disabled={!!busy} onClick={() => doUnlock(x.person.id)}>{busy === "unlock" + x.person.id ? <Loader2 size={15} className="spin" /> : <Unlock size={15} />} Unlock</button>}
                        {x.approved && !owner && <span className="muted small">Approved and locked. Only an owner can unlock it.</span>}
                      </div>
                      {x.open > 0 && <p className="muted small">Still clocked in. Approve once they clock out, or fix the end time.</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="btn-row">
            <button className="ghost-sm" onClick={() => setEdit({ add: true, pickUser: true })}><Plus size={15} /> Add time for someone</button>
            <button className="ghost-sm" onClick={() => setShowLog(!showLog)}><History size={15} /> {showLog ? "Hide changes" : "Changes"}</button>
            <Link className="ghost-sm" href="/team/payroll"><Wallet size={15} /> Payroll summary</Link>
          </div>
          {showLog && (
            <section className="panel">
              <h2>Changes to timesheets</h2>
              {raw.edits.length === 0 ? <p className="muted small">No changes. Every fix shows here: who changed it, when, and the original time.</p> : (
                <ul className="ts-log">
                  {raw.edits.map((l) => (
                    <li key={l.id}>
                      <b>{name(l.edited_by)}</b> {l.action === "add" ? "added time for" : l.action === "delete" ? "deleted time for" : "changed time for"} <b>{name(l.worker_id)}</b>
                      <span className="muted small"> · {new Date(l.edited_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                      {l.before && <div className="muted small">Was {t(l.before.started_at)} – {l.before.ended_at ? t(l.before.ended_at) : "open"} on {dayName(dayIn(l.before.started_at, raw.tz))}</div>}
                      {l.after && <div className="muted small">Now {t(l.after.started_at)} – {l.after.ended_at ? t(l.after.ended_at) : "open"} on {dayName(dayIn(l.after.started_at, raw.tz))}</div>}
                      {l.reason && <div className="small">“{l.reason}”</div>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      {edit && <EntrySheet edit={edit} team={team} jobs={jobs} jobById={jobById} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); setMsg(m); load(); }} />}
      {setup && <PayrollSettings account={account} settings={settings} first={!raw || !raw.entries.length} onClose={() => setSetup(false)} onSaved={(s) => { setSettings(s); setSetup(false); setPeriod(periodFor(todayISO(), s)); }} />}
    </div>
  );
}

function EntrySheet({ edit, team, jobs, jobById, onClose, onSaved }) {
  const e = edit.entry || null;
  const [user, setUser] = useState(edit.user || (team[0] && team[0].id) || "");
  const [start, setStart] = useState(e ? toLocal(e.started_at) : `${todayISO()}T08:00`);
  const [end, setEnd] = useState(e ? toLocal(e.ended_at) : `${todayISO()}T16:00`);
  const [kind, setKind] = useState(e ? e.kind : "work");
  const [job, setJob] = useState(e ? e.job_id || "" : "");
  const [note, setNote] = useState(e ? e.note || "" : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);

  const opts = [...jobs];
  if (job && !opts.some((j) => j.id === job) && jobById[job]) opts.unshift(jobById[job]);
  const hrs = start && end ? r2((new Date(end) - new Date(start)) / 3600000) : 0;

  async function save() {
    setBusy("save"); setErr("");
    const f = { start: fromLocal(start), end: fromLocal(end), job: kind === "work" ? job || null : null, kind, note, reason };
    const x = e ? await editEntry(e.id, f) : await addEntry(user, f);
    setBusy("");
    if (x) setErr(x); else onSaved(e ? "Time fixed. The change is saved in the log." : "Time added.");
  }
  async function del() {
    if (!sure) { setSure(true); return; }
    setBusy("del");
    const x = await deleteEntry(e.id, reason);
    setBusy("");
    if (x) setErr(x); else onSaved("Deleted. It's kept in the change log.");
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass ts-sheet" onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label={e ? "Fix time" : "Add time"}>
        <div className="grab" />
        <h2>{e ? "Fix time" : "Add time"}</h2>
        {edit.pickUser && (
          <label className="field pr-field"><span>Who</span>
            <select value={user} onChange={(ev) => setUser(ev.target.value)}>{team.map((p) => <option key={p.id} value={p.id}>{p.full_name || "No name"}</option>)}</select>
          </label>
        )}
        <div className="pr-seg">
          <button className={kind === "work" ? "on" : ""} onClick={() => setKind("work")}>Work</button>
          <button className={kind === "break" ? "on" : ""} onClick={() => setKind("break")}>Break</button>
        </div>
        <label className="field"><span>Start</span><input type="datetime-local" value={start} onChange={(ev) => setStart(ev.target.value)} /></label>
        <label className="field"><span>End</span><input type="datetime-local" value={end} onChange={(ev) => setEnd(ev.target.value)} /></label>
        {hrs > 0 && <p className="muted small">{hhmm(hrs)} hours</p>}
        {kind === "work" && (
          <label className="field pr-field"><span>Job</span>
            <select value={job} onChange={(ev) => setJob(ev.target.value)}>
              <option value="">Not on a job (travel, shop, yard)</option>
              {opts.map((j) => <option key={j.id} value={j.id}>{[j.scheduled_on, j.customer_name, j.service].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>Note (optional)</span><input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="e.g. Picked up parts" /></label>
        <label className="field"><span>Why the change (kept in the log)</span><input value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="e.g. Forgot to clock out" /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={!!busy || !start || !end} onClick={save}>{busy === "save" ? <Loader2 size={18} className="spin" /> : null} {e ? "Save" : "Add time"}</button>
        {e && <button className={`delete${sure ? " confirm" : ""}`} disabled={!!busy} onClick={del}>{sure ? "Tap again to delete" : "Delete this time"}</button>}
      </div>
    </div>
  );
}
