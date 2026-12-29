"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, MapPin, Navigation, Phone, Play, Check, Truck, ChevronLeft, ChevronRight, Users, ChevronDown, KeyRound, PawPrint, Gauge, StickyNote, Clock, CloudOff } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { todayISO } from "@/lib/dashboard";
import { onTheWay } from "@/lib/calendar";
import { loadCrews, crewOfJob } from "@/lib/crews";
import { dayOf } from "@/lib/when";
import { loadChecklistRules, checklistFor, loadJobPhotos } from "@/lib/field";
import { withFallback, must, sendOrSave, listOutbox, applyPending, isOffline, OUTBOX_EVENT, PACK_EVENT } from "@/lib/offline";
import { useOffline, syncedLabel } from "@/components/offline/OfflineManager";
import JobFieldLog from "@/components/jobs/JobFieldLog";
import { loadCrewPerms } from "@/lib/crew";
import { JOB_STATUS_BY_KEY } from "@/lib/clients";
import JobChecklist from "@/components/jobs/JobChecklist";
import JobPhotos from "@/components/jobs/JobPhotos";
import { useClock } from "@/components/TimeClock";

const clock = (t) => { if (!t) return ""; const [h, m] = String(t).split(":").map(Number); return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const longDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });
const onDay = (j, day) => j.scheduled_on && j.scheduled_on <= day && (j.end_on || j.scheduled_on) >= day;

// Crew home: today's jobs they're on, in order, with what they need to do the work. No prices (the
// database doesn't send them to crew at all). `who` = the crew member (or the one an owner is previewing).
// Works with no signal: jobs come from the copy saved on the phone, and starting, finishing, ticks, photos,
// notes, sign-off and paid on site are saved on the phone and sent in order later. `everyone` = all of today's
// jobs (an owner or manager on Today with no signal).
export default function CrewToday({ account, who, whoName, preview, everyone = false }) {
  const today = todayISO();
  const tomorrow = todayISO(new Date(Date.now() + 86400000));
  const [day, setDay] = useState(today);
  const [jobs, setJobs] = useState(null);
  const [crews, setCrews] = useState([]);
  const [clients, setClients] = useState({});
  const [sites, setSites] = useState({});
  const [team, setTeam] = useState({});
  const [rules, setRules] = useState([]);
  const [perms, setPerms] = useState(null);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [nextUp, setNextUp] = useState(null);
  const [askClock, setAskClock] = useState(null); // job to start once they answer "Clock in now?"
  const clk = useClock(preview ? null : account);
  const offline = useOffline();
  const [savedAt, setSavedAt] = useState(null); // set when showing the copy saved on this phone

  async function load() {
    const ofMine = (list) => (everyone ? list : list.filter((j) => (j.crew_ids || []).includes(who)));
    const [p, r, pending] = await Promise.all([loadCrewPerms(account), loadChecklistRules(account), listOutbox()]);
    setPerms(p); setRules(r);
    let res;
    try {
      res = await withFallback(account, async () => {
        const all = must(await supabase.from("jobs").select("*").lte("scheduled_on", tomorrow).gte("scheduled_on", todayISO(new Date(Date.now() - 30 * 86400000))).neq("status", "cancelled").order("scheduled_on").order("start_time", { nullsFirst: false }));
        const mine = ofMine(all || []);
        const cids = [...new Set(mine.map((j) => j.customer_id).filter(Boolean))];
        const pids = [...new Set(mine.map((j) => j.property_id).filter(Boolean))];
        const crewIds = [...new Set(mine.flatMap((j) => j.crew_ids || []))];
        const [c, s, t] = await Promise.all([
          cids.length ? supabase.from("customers").select("id, name, phone, address").in("id", cids) : { data: [] },
          pids.length ? supabase.from("properties").select("id, label, address, access_notes, pets, controller_location").in("id", pids) : { data: [] },
          crewIds.length ? supabase.from("profiles").select("id, full_name").in("id", crewIds) : { data: [] },
        ]);
        let next = null;
        if (!mine.some((j) => onDay(j, today))) {
          const { data: nx } = await supabase.from("jobs").select("id, customer_name, scheduled_on, start_time, service, crew_ids").gt("scheduled_on", today).neq("status", "cancelled").order("scheduled_on").order("start_time", { nullsFirst: false }).limit(20);
          next = (nx || []).find((j) => everyone || (j.crew_ids || []).includes(who)) || null;
        }
        return { jobs: mine, customers: must(c) || [], properties: must(s) || [], team: must(t) || [], next };
      }, (pack) => {
        const mine = ofMine(pack.jobs.filter((j) => j.scheduled_on <= tomorrow));
        const next = mine.some((j) => onDay(j, today)) ? null : ofMine(pack.jobs).filter((j) => j.scheduled_on > today)[0] || null;
        return { jobs: mine, customers: pack.customers, properties: pack.properties, team: pack.team, next };
      });
    } catch (e) { setMsg(e.message || "Couldn't load your jobs."); setJobs([]); return; }
    setSavedAt(res.offline ? res.savedAt || 0 : null);
    const d = res.data || { jobs: [], customers: [], properties: [], team: [], next: null };
    setJobs(applyPending(d.jobs, pending));
    setClients(Object.fromEntries(d.customers.map((x) => [x.id, x])));
    setSites(Object.fromEntries(d.properties.map((x) => [x.id, x])));
    setTeam(Object.fromEntries(d.team.map((x) => [x.id, x.full_name || "Teammate"])));
    setNextUp(d.next);
  }
  useEffect(() => { if (who) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [who, everyone]);
  useEffect(() => { if (!isOffline()) loadCrews(account).then(setCrews).catch(() => {}); }, [account]);
  // re-show when a change waits / syncs, or a fresh copy is saved
  useEffect(() => {
    const again = () => load();
    window.addEventListener(OUTBOX_EVENT, again);
    window.addEventListener(PACK_EVENT, again);
    return () => { window.removeEventListener(OUTBOX_EVENT, again); window.removeEventListener(PACK_EVENT, again); };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [who, everyone]);

  const list = useMemo(() => {
    const js = (jobs || []).filter((j) => onDay(j, day));
    const timed = js.filter((j) => j.start_time).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    return { timed, anytime: js.filter((j) => !j.start_time) };
  }, [jobs, day]);
  const count = list.timed.length + list.anytime.length;
  const isTomorrow = day === tomorrow;

  async function act(j, what) {
    setBusy(j.id + what); setMsg("");
    let error = null;
    if (what === "onway") {
      if (isOffline()) { setBusy(""); setMsg("On my way sends a text, so it needs signal. Try again once you're back in signal."); return; }
      const r = await onTheWay(j.id);
      if (r && r.error) error = r.error; else setMsg(`On my way sent for ${j.customer_name || "the client"}${r && r.queued === 0 ? " (texting isn't connected yet, so nothing went out)" : ""}.`);
    } else if (what === "start" || what === "start_clock" || what === "start_only") {
      if (what === "start" && clk.ready && clk.status.state !== "in") { setBusy(""); setAskClock(j); return; }
      setAskClock(null);
      const r0 = await sendOrSave(account, "job_start", { job: j.id, name: j.customer_name || "" });
      if (!r0.ok) error = r0.error;
      if (!error) setJobs((l) => l.map((x) => (x.id === j.id ? { ...x, status: "in_progress", pending: r0.queued ? (x.pending || 0) + 1 : x.pending } : x)));
      if (!error && clk.ready && what !== "start_only") {
        const r = await clk.act(clk.status.state === "in" ? "job" : clk.status.state === "break" ? "resume" : "in", { job: j.id });
        if (!r.ok) error = r.error; else setMsg(r.queued ? "Job started. Your time is saved on this phone and sends when there's signal." : `Job started. Your time is now on ${j.customer_name || "this job"}.`);
      }
    } else if (what === "done") {
      const items = checklistFor(j, rules);
      const left = items.filter((i) => !(j.checklist_done || {})[i]);
      // photos: the team's (with signal) plus any still waiting on this phone
      const photos = isOffline() ? { rows: [] } : await loadJobPhotos(j.id);
      const waitingPhotos = (await listOutbox()).some((i) => i.type === "photo" && i.jobId === j.id);
      const noPhotos = !((photos && photos.rows) || []).length && !waitingPhotos && !(isOffline() && j.pending);
      const warn = [left.length ? `${left.length} checklist item${left.length === 1 ? "" : "s"} not ticked` : "", noPhotos && !isOffline() ? "no photos yet" : ""].filter(Boolean).join(" and ");
      if (warn && !window.confirm(`${warn[0].toUpperCase()}${warn.slice(1)}. Mark the job done anyway?`)) { setBusy(""); setOpen(j.id); return; }
      const r1 = await sendOrSave(account, "job_done", { job: j.id, name: j.customer_name || "" });
      if (!r1.ok) error = r1.error;
      if (!error) { setJobs((l) => l.map((x) => (x.id === j.id ? { ...x, status: "done" } : x))); setMsg(r1.queued ? "Nice work! Marked done on this phone. It syncs by itself when there's signal." : "Nice work! Job marked done."); }
      if (!error && clk.ready && clk.status.state === "in" && clk.status.open && clk.status.open.job_id === j.id) await clk.act("job", { job: null });
    }
    setBusy("");
    if (error) setMsg(typeof error === "string" ? error : error.message);
  }

  if (!jobs || !perms) return <div className="center-pad"><Loader2 className="spin" /></div>;
  const first = String(whoName || "").split(" ")[0];

  const Card = ({ j }) => {
    const c = clients[j.customer_id] || {};
    const site = sites[j.property_id] || null;
    const addr = j.address || (site && site.address) || c.address || "";
    const st = JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled;
    const others = (j.crew_ids || []).filter((x) => x !== who).map((x) => team[x] || "Teammate");
    const items = checklistFor(j, rules);
    const ticked = items.filter((i) => (j.checklist_done || {})[i]).length;
    const isOpen = open === j.id;
    const done = j.status === "done";
    const readOnly = isTomorrow || preview;
    return (
      <li className={`ct-job st-${j.status}${isOpen ? " open" : ""}`} data-tour="job-card">
        <button className="ct-top" onClick={() => setOpen(isOpen ? "" : j.id)} aria-expanded={isOpen}>
          <span className="ct-time">{j.start_time ? clock(j.start_time) : "Anytime"}{dayOf(j, day) ? <small data-act="ct-dayof">Multi-day · day {dayOf(j, day).n} of {dayOf(j, day).of}</small> : null}</span>
          <span className="ct-main">
            <b>{j.customer_name || c.name || "Job"}</b>
            <span>{j.service || "Job"}{items.length ? ` · ✓ ${ticked}/${items.length}` : ""}</span>
            {crewOfJob(j, crews) && <em className="crew-tag" style={{ "--cc": crewOfJob(j, crews).color }} data-act="ct-crew"><i className="crew-dot" style={{ background: crewOfJob(j, crews).color }} />{crewOfJob(j, crews).name}</em>}
          </span>
          {clk.ready && clk.status.state === "in" && clk.status.open && clk.status.open.job_id === j.id && <span className="ct-ontime">⏱ On the clock</span>}
          {j.pending ? <span className="ct-pend" title="Saved on this phone, waiting to sync" aria-label="Waiting to sync"><Clock size={14} /></span> : null}
          <span className="qpill" style={{ "--h": st.hue }}>{st.label}</span>
          <ChevronDown size={18} className={`ct-chev${isOpen ? " up" : ""}`} />
        </button>
        {addr && <a className="ct-addr" href={`https://maps.google.com/?q=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer"><MapPin size={14} /> <span>{addr}</span></a>}
        {(j.notes || (site && (site.access_notes || site.pets || site.controller_location))) && (
          <div className="ct-notes">
            {site && site.access_notes && <p><KeyRound size={13} /> {site.access_notes}</p>}
            {site && site.pets && <p><PawPrint size={13} /> {site.pets}</p>}
            {site && site.controller_location && <p><Gauge size={13} /> Controller: {site.controller_location}</p>}
            {j.notes && <p><StickyNote size={13} /> {j.notes}</p>}
          </div>
        )}
        {others.length > 0 && <p className="ct-crew"><Users size={13} /> With {others.join(", ")}</p>}
        {!readOnly && !done && (
          <div className="ct-acts" data-tour="job-actions">
            {addr && <a className="ct-btn" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer"><Navigation size={17} /> Navigate</a>}
            <button className={`ct-btn${offline ? " ct-needs" : ""}`} disabled={!!busy} onClick={() => act(j, "onway")} title={offline ? "Needs signal (sends a text)" : undefined}>{busy === j.id + "onway" ? <Loader2 size={17} className="spin" /> : offline ? <CloudOff size={17} /> : <Truck size={17} />} On my way{offline && <small>Needs signal</small>}</button>
            {(j.status !== "in_progress" || (clk.ready && !(clk.status.state === "in" && clk.status.open && clk.status.open.job_id === j.id))) && <button className="ct-btn go" disabled={!!busy} onClick={() => act(j, "start")}>{busy === j.id + "start" ? <Loader2 size={17} className="spin" /> : <Play size={17} />} {j.status === "in_progress" ? "Work on this" : "Start job"}</button>}
            <button className="ct-btn done" disabled={!!busy} onClick={() => act(j, "done")}>{busy === j.id + "done" ? <Loader2 size={17} className="spin" /> : <Check size={17} />} Done</button>
            {perms.contact && c.phone && <a className="ct-btn" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}><Phone size={17} /> {perms.phone ? c.phone : "Call client"}</a>}
          </div>
        )}
        {done && <p className="ct-done"><Check size={15} /> Done. Nice work.</p>}
        {isOpen && !isTomorrow && (
          <div className="ct-more">
            <JobChecklist account={account} job={j} onChange={load} />
            <JobPhotos account={account} job={j} />
            <JobFieldLog account={account} job={j} canAdd={!preview} />
            <Link className="ghost-sm" href={`/jobs/${j.id}`}>Open the full job</Link>
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="crew-today" data-tour="crew-today">
      <div className="ct-head">
        <div className="grow">
          <h2>{greeting()}{first ? `, ${first}` : ""}.</h2>
          <p>{isTomorrow ? `Tomorrow: ${count} job${count === 1 ? "" : "s"}` : `${count} job${count === 1 ? "" : "s"} today`} · {longDay(day)}</p>
          {savedAt !== null && <p className="ct-saved"><CloudOff size={13} /> {syncedLabel(savedAt)}</p>}
        </div>
        {perms.tomorrow && (
          <div className="ct-days">
            <button className="icon-plain" disabled={day === today} onClick={() => setDay(today)} aria-label="Today"><ChevronLeft size={20} /></button>
            <span>{isTomorrow ? "Tomorrow" : "Today"}</span>
            <button className="icon-plain" disabled={isTomorrow} onClick={() => setDay(tomorrow)} aria-label="Tomorrow"><ChevronRight size={20} /></button>
          </div>
        )}
      </div>
      {isTomorrow && <p className="muted small ct-ro">A peek at tomorrow. Buttons switch on when the day comes.</p>}
      {msg && <p className="auth-msg">{msg}</p>}
      {count === 0 ? (
        <div className="ct-empty">
          <b>{isTomorrow ? "Nothing booked for tomorrow yet" : "No jobs today 🎉"}</b>
          {!isTomorrow && nextUp && <span className="muted small">Next up: {nextUp.customer_name || "a job"}{nextUp.service ? ` (${nextUp.service})` : ""} on {longDay(nextUp.scheduled_on)}{nextUp.start_time ? ` at ${clock(nextUp.start_time)}` : ""}.</span>}
        </div>
      ) : (
        <>
          <ul className="ct-list">{list.timed.map((j) => <Card key={j.id} j={j} />)}</ul>
          {list.anytime.length > 0 && (<><h3 className="ct-sub">Anytime {isTomorrow ? "tomorrow" : "today"}</h3><ul className="ct-list">{list.anytime.map((j) => <Card key={j.id} j={j} />)}</ul></>)}
        </>
      )}
      {askClock && (
        <div className="dash-overlay" onClick={() => setAskClock(null)}>
          <div className="dash-sheet glass ct-ask" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Clock in now?">
            <div className="grab" />
            <h2>{clk.status.state === "break" ? "End your break?" : "Clock in now?"}</h2>
            <p className="muted">{clk.status.state === "break" ? "You're on a break." : "You're not on the clock yet."} Starting {askClock.customer_name || "this job"} can {clk.status.state === "break" ? "end your break and " : "clock you in and "}put your time on it.</p>
            <button className="primary" disabled={!!busy} onClick={() => act(askClock, "start_clock")}>{busy ? <Loader2 size={18} className="spin" /> : null} {clk.status.state === "break" ? "End break and start the job" : "Clock in and start the job"}</button>
            <button className="ghost" disabled={!!busy} onClick={() => act(askClock, "start_only")}>Just start the job</button>
          </div>
        </div>
      )}
    </section>
  );
}
