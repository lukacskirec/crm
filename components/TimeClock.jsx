"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, LogIn, LogOut, Coffee, Play, MapPin, CloudOff, AlertTriangle, Briefcase, ChevronDown, ChevronRight, Timer } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { todayISO } from "@/lib/dashboard";
import { clock, flushQueue, loadClockSettings, myEntries, readQueue, applyQueue, where, CLOCK_EVENT } from "@/lib/timeclock";
import { clockStatus, hm, dayIn } from "@/lib/payrollMath";
import { readPack } from "@/lib/offline";

// offline mode: the last clock entries loaded with signal, so opening the app in a dead zone still shows "on the clock"
const ENTRIES = (me) => `clock_entries_v1:${me}`;
const savedEntries = (me) => { try { return JSON.parse(localStorage.getItem(ENTRIES(me)) || "null"); } catch { return null; } };
import { hasSeenConsent, markConsentSeen, askPermission, clearMyLocation } from "@/lib/crewLocation";

const time = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const DISMISS = "clock_still_ok_v1";

// Shared clock state for any screen (Today, dashboard, crew job cards). `ready` is false until 039 is run.
export function useClock(account) {
  const me = account && account.user ? account.user.id : null;
  const cloud = account && account.mode === "cloud";
  const [settings, setSettings] = useState(null);
  const [entries, setEntries] = useState([]);
  const [queue, setQueue] = useState([]);
  const [, tick] = useState(0);

  const refresh = useCallback(async () => {
    if (!cloud || !me) { setSettings({ ready: false }); return; }
    const s = await loadClockSettings();
    setSettings(s);
    if (!s.ready) return;
    const { data, error } = await myEntries(me);
    if (!error) { setEntries(data); try { localStorage.setItem(ENTRIES(me), JSON.stringify(data)); } catch { /* full */ } }
    else { const saved = savedEntries(me); if (saved) setEntries(saved); }
    setQueue(readQueue());
  }, [cloud, me]);

  useEffect(() => {
    refresh();
    const onClock = () => refresh();
    const onBack = () => { if (document.visibilityState === "visible") flushQueue().then(refresh); };
    const onOnline = () => flushQueue().then(refresh);
    window.addEventListener(CLOCK_EVENT, onClock);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onBack);
    const t = setInterval(() => tick((n) => n + 1), 30000);
    if (readQueue().length) flushQueue();
    return () => { window.removeEventListener(CLOCK_EVENT, onClock); window.removeEventListener("online", onOnline); document.removeEventListener("visibilitychange", onBack); clearInterval(t); };
  }, [refresh]);

  const shown = useMemo(() => applyQueue(entries, queue), [entries, queue]);
  const status = clockStatus(shown);

  async function act(kind, { job = null } = {}) {
    const needPos = settings && settings.gps && settings.gps !== "off" && kind !== "break";
    const pos = needPos ? await where() : null;
    const r = await clock(kind, { job, pos });
    if (r.ok && kind === "out" && me) clearMyLocation(me);
    await refresh();
    return r;
  }

  return { ready: !!(settings && settings.ready), settings, entries: shown, status, queued: queue.length, act, refresh, me };
}

// Jobs someone can put time on today (their own first)
function useTodayJobs(account, enabled) {
  const [jobs, setJobs] = useState([]);
  const me = account && account.user ? account.user.id : null;
  useEffect(() => {
    if (!enabled || !me) return;
    const day = todayISO();
    supabase.from("jobs").select("id, customer_name, service, scheduled_on, end_on, crew_ids, status")
      .lte("scheduled_on", day).neq("status", "cancelled").order("start_time", { nullsFirst: false }).limit(200)
      .then(async ({ data, error }) => {
        if (error) { const pack = await readPack(account); data = pack ? pack.jobs.filter((j) => j.scheduled_on <= day) : []; } // no signal: the saved copy
        const today = (data || []).filter((j) => (j.end_on || j.scheduled_on) >= day);
        const mine = today.filter((j) => (j.crew_ids || []).includes(me));
        const crew = account.profile && account.profile.role === "crew";
        setJobs(crew ? mine : [...mine, ...today.filter((j) => !(j.crew_ids || []).includes(me))]);
      });
  }, [enabled, me, account]);
  return jobs;
}

export function jobLabel(j) { return j ? [j.customer_name, j.service].filter(Boolean).join(" · ") || "Job" : "Not on a job"; }

export function LocationConsent({ onOk, onClose }) {
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass loc-consent" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Location sharing">
        <div className="grab" />
        <div className="loc-consent-icon">📍</div>
        <h2>Location while you&rsquo;re on the clock</h2>
        <p>While you&rsquo;re clocked in, Crewly shares your location with your managers so they can see where the crew is. It stops when you clock out.</p>
        <ul className="loc-consent-list">
          <li>Only while you&rsquo;re clocked in, never after hours</li>
          <li>Paused while you&rsquo;re on a break</li>
          <li>Only your latest spot is kept, not a trail</li>
          <li>You&rsquo;ll see a 📍 pill at the top whenever it&rsquo;s on</li>
        </ul>
        <p className="muted small">Your phone will ask for permission next. If you say no, you can still clock in.</p>
        <button className="primary" onClick={onOk}>Got it, clock me in</button>
      </div>
    </div>
  );
}

// The clock card. `fallback` shows instead until database update 039 is run (the app keeps working as before).
export default function TimeClock({ account, compact = false, fallback = null }) {
  const c = useClock(account);
  const jobs = useTodayJobs(account, c.ready);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [consent, setConsent] = useState(false);
  const [pick, setPick] = useState(false);
  const [okUntil, setOkUntil] = useState(() => { try { return Number(localStorage.getItem(DISMISS) || 0); } catch { return 0; } });

  if (!c.settings) return compact ? null : <section className="panel tclock"><Loader2 className="spin" /></section>;
  if (!c.ready) return fallback;

  const st = c.status;
  const jobById = Object.fromEntries(jobs.map((j) => [j.id, j]));
  const onJob = st.open && st.open.job_id ? jobById[st.open.job_id] || { customer_name: "A job" } : null;
  const remindMs = (Number(c.settings.remind_hours) || 10) * 3600000;
  const tooLong = st.state !== "out" && st.workedMs + st.breakMs >= remindMs && Date.now() > okUntil;
  const overnight = st.state !== "out" && st.shiftStart && dayIn(st.shiftStart) < todayISO();

  async function go(kind, opts) {
    if (kind === "in" && !hasSeenConsent()) { setConsent(true); return; }
    setBusy(kind); setMsg("");
    const r = await c.act(kind, opts);
    setBusy("");
    if (!r.ok) setMsg(r.error);
    else if (r.queued) setMsg("No signal: saved on this phone. It sends by itself when you're back online.");
    setPick(false);
  }
  function stillWorking() { const t = Date.now() + 3600000; setOkUntil(t); try { localStorage.setItem(DISMISS, String(t)); } catch { /* ignore */ } }

  const label = st.state === "in" ? "On the clock" : st.state === "break" ? "On break" : "Not clocked in";

  return (
    <section data-tour={compact ? undefined : "clock"} className={`panel tclock st-${st.state}${compact ? " compact" : ""}`}>
      <div className="tc-head">
        <span className={`tc-dot ${st.state}`} aria-hidden />
        <div className="grow">
          <b className="tc-state">{label}{st.state !== "out" && <> · {hm(st.state === "break" ? Date.now() - new Date(st.open.started_at).getTime() : st.workedMs)}</>}</b>
          <span className="muted small">
            {st.state === "out" ? "Tap Clock in when you start work." : <>Since {time(st.shiftStart)}{st.breakMs > 60000 ? ` · ${hm(st.breakMs)} break` : ""}</>}
          </span>
        </div>
        {c.settings.gps !== "off" && <span className="tc-gps" title="Location is saved when you clock in and out"><MapPin size={14} /> GPS</span>}
      </div>

      {st.state === "in" && (
        <button className="tc-job" onClick={() => setPick(!pick)} aria-expanded={pick}>
          <Briefcase size={16} /> <span className="grow">{onJob ? jobLabel(onJob) : "Not on a job"}</span> <span className="muted small">Change</span> <ChevronDown size={16} />
        </button>
      )}
      {pick && st.state === "in" && (
        <ul className="tc-jobs">
          {jobs.length === 0 && <li className="muted small">No jobs today.</li>}
          {jobs.map((j) => (
            <li key={j.id}><button disabled={!!busy} className={st.open.job_id === j.id ? "on" : ""} onClick={() => go("job", { job: j.id })}>{jobLabel(j)}</button></li>
          ))}
          {st.open.job_id && <li><button disabled={!!busy} onClick={() => go("job", { job: null })}>Not on a job (travel, shop, yard)</button></li>}
        </ul>
      )}

      {overnight && <p className="tc-warn"><AlertTriangle size={15} /> You&rsquo;ve been clocked in since {new Date(st.shiftStart).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}. Clock out now, and tell your manager the real finish time so they can fix it.</p>}
      {!overnight && tooLong && (
        <div className="tc-warn">
          <AlertTriangle size={15} /> <span className="grow">Still on the clock? It&rsquo;s been {hm(st.workedMs + st.breakMs)}.</span>
          <button className="ghost-sm" onClick={stillWorking}>Yes, still working</button>
        </div>
      )}

      <div className="tc-btns">
        {st.state === "out" && <button className="tc-btn go big" disabled={!!busy} onClick={() => go("in")}>{busy === "in" ? <Loader2 className="spin" size={22} /> : <LogIn size={22} />} Clock in</button>}
        {st.state === "in" && <>
          <button className="tc-btn brk" disabled={!!busy} onClick={() => go("break")}>{busy === "break" ? <Loader2 className="spin" size={20} /> : <Coffee size={20} />} Start break</button>
          <button className="tc-btn stop" disabled={!!busy} onClick={() => go("out")}>{busy === "out" ? <Loader2 className="spin" size={20} /> : <LogOut size={20} />} Clock out</button>
        </>}
        {st.state === "break" && <>
          <button className="tc-btn go" disabled={!!busy} onClick={() => go("resume")}>{busy === "resume" ? <Loader2 className="spin" size={20} /> : <Play size={20} />} End break</button>
          <button className="tc-btn stop" disabled={!!busy} onClick={() => go("out")}>{busy === "out" ? <Loader2 className="spin" size={20} /> : <LogOut size={20} />} Clock out</button>
        </>}
      </div>
      {!compact && (
        <a className="tc-hours-tile" href="/hours">
          <Timer size={22} />
          <span className="grow"><b>My hours</b><span>Your rate, this pay period&rsquo;s hours and every shift</span></span>
          <ChevronRight size={20} />
        </a>
      )}
      {c.queued > 0 && <p className="tc-queue"><CloudOff size={14} /> {c.queued} tap{c.queued === 1 ? "" : "s"} saved on this phone. Sending when there&rsquo;s signal.</p>}
      {msg && <p className="auth-msg">{msg}</p>}
      {consent && <LocationConsent onClose={() => setConsent(false)} onOk={async () => { markConsentSeen(); setConsent(false); await askPermission(); go("in"); }} />}
    </section>
  );
}
