"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, MapPin, Navigation, Phone, Play, Check, Truck, ChevronLeft, ChevronRight, Users, ChevronDown, KeyRound, PawPrint, Gauge, StickyNote } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { todayISO } from "@/lib/dashboard";
import { onTheWay } from "@/lib/calendar";
import { loadChecklistRules, checklistFor, loadJobPhotos } from "@/lib/field";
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
export default function CrewToday({ account, who, whoName, preview }) {
  const today = todayISO();
  const tomorrow = todayISO(new Date(Date.now() + 86400000));
  const [day, setDay] = useState(today);
  const [jobs, setJobs] = useState(null);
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

  async function load() {
    const [{ data, error }, p, r] = await Promise.all([
      supabase.from("jobs").select("*").lte("scheduled_on", tomorrow).gte("scheduled_on", todayISO(new Date(Date.now() - 30 * 86400000))).neq("status", "cancelled").order("scheduled_on").order("start_time", { nullsFirst: false }),
      loadCrewPerms(account), loadChecklistRules(account),
    ]);
    setPerms(p); setRules(r);
    if (error) { setMsg(error.message); setJobs([]); return; }
    const mine = (data || []).filter((j) => (j.crew_ids || []).includes(who));
    setJobs(mine);
    const cids = [...new Set(mine.map((j) => j.customer_id).filter(Boolean))];
    const pids = [...new Set(mine.map((j) => j.property_id).filter(Boolean))];
    const crewIds = [...new Set(mine.flatMap((j) => j.crew_ids || []))];
    const [c, s, t] = await Promise.all([
      cids.length ? supabase.from("customers").select("id, name, phone, address").in("id", cids) : { data: [] },
      pids.length ? supabase.from("properties").select("id, label, address, access_notes, pets, controller_location").in("id", pids) : { data: [] },
      crewIds.length ? supabase.from("profiles").select("id, full_name").in("id", crewIds) : { data: [] },
    ]);
    setClients(Object.fromEntries((c.data || []).map((x) => [x.id, x])));
    setSites(Object.fromEntries((s.data || []).map((x) => [x.id, x])));
    setTeam(Object.fromEntries((t.data || []).map((x) => [x.id, x.full_name || "Teammate"])));
    if (!mine.some((j) => onDay(j, today))) {
      const { data: nx } = await supabase.from("jobs").select("id, customer_name, scheduled_on, start_time, service, crew_ids").gt("scheduled_on", today).neq("status", "cancelled").order("scheduled_on").order("start_time", { nullsFirst: false }).limit(20);
      setNextUp((nx || []).find((j) => (j.crew_ids || []).includes(who)) || null);
    }
  }
  useEffect(() => { if (who) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [who]);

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
      const r = await onTheWay(j.id);
      if (r && r.error) error = r.error; else setMsg(`On my way sent for ${j.customer_name || "the client"}${r && r.queued === 0 ? " (texting isn't connected yet, so nothing went out)" : ""}.`);
    } else if (what === "start" || what === "start_clock" || what === "start_only") {
      if (what === "start" && clk.ready && clk.status.state !== "in") { setBusy(""); setAskClock(j); return; }
      setAskClock(null);
      ({ error } = await supabase.rpc("start_job", { p_job: j.id }));
      if (!error) setJobs((l) => l.map((x) => (x.id === j.id ? { ...x, status: "in_progress" } : x)));
      if (!error && clk.ready && what !== "start_only") {
        const r = await clk.act(clk.status.state === "in" ? "job" : clk.status.state === "break" ? "resume" : "in", { job: j.id });
        if (!r.ok) error = r.error; else setMsg(r.queued ? "Job started. Your time is saved on this phone and sends when there's signal." : `Job started. Your time is now on ${j.customer_name || "this job"}.`);
      }
    } else if (what === "done") {
      const items = checklistFor(j, rules);
      const left = items.filter((i) => !(j.checklist_done || {})[i]);
      const photos = await loadJobPhotos(j.id);
      const warn = [left.length ? `${left.length} checklist item${left.length === 1 ? "" : "s"} not ticked` : "", !(photos || []).length ? "no photos yet" : ""].filter(Boolean).join(" and ");
      if (warn && !window.confirm(`${warn[0].toUpperCase()}${warn.slice(1)}. Mark the job done anyway?`)) { setBusy(""); setOpen(j.id); return; }
      ({ error } = await supabase.rpc("mark_job_done", { p_job: j.id }));
      if (!error) { setJobs((l) => l.map((x) => (x.id === j.id ? { ...x, status: "done" } : x))); setMsg("Nice work! Job marked done."); }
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
      <li className={`ct-job st-${j.status}${isOpen ? " open" : ""}`}>
        <button className="ct-top" onClick={() => setOpen(isOpen ? "" : j.id)} aria-expanded={isOpen}>
          <span className="ct-time">{j.start_time ? clock(j.start_time) : "Anytime"}{j.end_on && j.end_on > j.scheduled_on ? <small>Multi-day</small> : null}</span>
          <span className="ct-main">
            <b>{j.customer_name || c.name || "Job"}</b>
            <span>{j.service || "Job"}{items.length ? ` · ✓ ${ticked}/${items.length}` : ""}</span>
          </span>
          {clk.ready && clk.status.state === "in" && clk.status.open && clk.status.open.job_id === j.id && <span className="ct-ontime">⏱ On the clock</span>}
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
          <div className="ct-acts">
            {addr && <a className="ct-btn" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer"><Navigation size={17} /> Navigate</a>}
            <button className="ct-btn" disabled={!!busy} onClick={() => act(j, "onway")}>{busy === j.id + "onway" ? <Loader2 size={17} className="spin" /> : <Truck size={17} />} On my way</button>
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
            <Link className="ghost-sm" href={`/jobs/${j.id}`}>Open the full job</Link>
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="crew-today">
      <div className="ct-head">
        <div className="grow">
          <h2>{greeting()}{first ? `, ${first}` : ""}.</h2>
          <p>{isTomorrow ? `Tomorrow: ${count} job${count === 1 ? "" : "s"}` : `${count} job${count === 1 ? "" : "s"} today`} · {longDay(day)}</p>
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
