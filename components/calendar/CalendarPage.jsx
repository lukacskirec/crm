"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Loader2, ChevronLeft, ChevronRight, Filter, X, Inbox, Undo2, AlertTriangle, MapPin, Clock, Users, Check, Navigation, ExternalLink, User, Send, CheckCircle2, CloudRain, Plus,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager, useShell } from "@/components/AppShell";
import { DayTools, SeasonalVisits } from "@/components/calendar/SchedulingTools";
import { forecast14, wet } from "@/lib/scheduling";
import { loadQuoteMemory } from "@/lib/quoteBuilder";
import { generateVisits } from "@/lib/servicePlans";
import { JOB_STATUS_BY_KEY } from "@/lib/clients";
import { SERVICE_BY_KEY } from "@/lib/services";
import { formatJobTime, JobForm } from "@/components/SchedulePage";
import { localList } from "@/lib/localdb";
import {
  toISO, fromISO, addDays, diffDays, startOfWeek, startOfMonth, monthWeeks, span, layoutWeek, moved, stretched, crewClashes, overlaps,
} from "@/lib/calendarMath";
import { loadRange, loadUnscheduled, saveJob, snapshot, crewColor, onTheWay, markDone, loadCalendarSettings } from "@/lib/calendar";
import { cleanCrews, crewOfJob } from "@/lib/crews";
import CrewsSheet from "@/components/schedule/CrewsSheet";
import { setupMsg } from "@/lib/dbUpdates";
import ConfirmSheet, { ConfirmTag } from "@/components/calendar/ConfirmSheet";
import BulkConfirm from "@/components/calendar/BulkConfirm";
import { loadConfirmState, sendingReady } from "@/lib/confirmations";
import { confirmState, canConfirm } from "@/lib/confirmMath";
import { loadServices } from "@/lib/quoteBuilder";
import RainDelay from "@/components/calendar/RainDelay";
import { loadRainLog, undoRainDelay } from "@/lib/rainDelay";
import { rainTag, shortDay } from "@/lib/rainMath";

const VIEWS = [["month", "Month"], ["week", "Week"], ["day", "Day"], ["list", "List"]];
const HOURS = Array.from({ length: 15 }, (_, i) => i + 6); // 6 am – 8 pm
const SLOT = 52; // px per hour
let customLabels = {};
const svcLabel = (k) => (SERVICE_BY_KEY[k] || {}).label || customLabels[k] || (k && !String(k).startsWith("custom:") ? k : "");
const hhmm = (t) => (t ? String(t).slice(0, 5) : "");
const mins = (t) => { if (!t) return null; const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const fromMins = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const dayName = (s, o = { weekday: "short" }) => fromISO(s).toLocaleDateString("en-CA", o);
// quote visits and reminders added from the calendar say so on their bar
const kindTag = (j) => (j.service === "Quote visit" ? "Quote · " : j.service === "Reminder" ? "🔔 " : "");

export default function CalendarPage() {
  const account = useAccount();
  const { settings } = useShell();
  const [forecast, setForecast] = useState(null);
  const [memory, setMemory] = useState([]);
  const cloud = account && account.mode === "cloud";
  const manager = isManager(account);
  const today = toISO(new Date());
  const [view, setView] = useState("month");
  const [cursor, setCursor] = useState(today);
  const [jobs, setJobs] = useState(null);
  const [unsched, setUnsched] = useState([]);
  const [team, setTeam] = useState([]);
  const [f, setF] = useState({ crew: "", service: "", status: "" });
  const [showF, setShowF] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState("");
  const [missing, setMissing] = useState(false);
  const [undo, setUndo] = useState(null);
  const [clash, setClash] = useState(null);
  const [drag, setDragState] = useState(null); // { job, mode, x, y, target: { day, time } }
  const latestDrag = useRef(null);
  const setDrag = (v) => setDragState((cur) => { const next = typeof v === "function" ? v(cur) : v; latestDrag.current = next; return next; });
  const [allowed, setAllowed] = useState(null);
  const dragRef = useRef(null);
  const suppressClick = useRef(0);
  const undoTimer = useRef(null);
  const [cal, setCal] = useState({});
  const [crewsOpen, setCrewsOpen] = useState(false);
  const crews = cleanCrews(cal.crews);
  const [confirmOn, setConfirmOn] = useState(true); // false until database update 034 is run
  const [ready, setReady] = useState({ sms: false, email: false });
  const [confirmJob, setConfirmJob] = useState(null);
  const [bulk, setBulk] = useState(null); // snapshot of tomorrow's jobs to confirm
  const [rain, setRain] = useState(null); // { day } while the rain delay sheet is open
  const role = account && account.profile ? account.profile.role : null;
  const canSend = (j) => confirmOn && canConfirm(role, j, account && account.user && account.user.id, !!(cal.confirm && cal.confirm.crew));
  const officeSender = !role || ["owner", "manager", "rep"].includes(role);
  // "+ Add" from a day or a time: addAt opens the form; pick is the phone's chosen day / time (bar at the bottom)
  const [addAt, setAddAt] = useState(null);
  const [pick, setPick] = useState(null);
  const [customers, setCustomers] = useState([]);
  const touchOnly = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(hover: none)").matches;
  const press = useRef(null);
  const holdStart = (e, at) => { if (!manager || e.pointerType === "mouse") return; clearTimeout(press.current); const x = e.clientX, y = e.clientY; press.current = setTimeout(() => { suppressClick.current = Date.now(); setPick(null); setAddAt(at); }, 550); press.current.x = x; press.current.y = y; };
  const holdEnd = () => clearTimeout(press.current);
  useEffect(() => {
    if (!addAt || !manager) return;
    if (!cloud) { setCustomers(localList("customers")); return; }
    supabase.from("customers").select("id, name, company, phone, email, address, created_at, tags").order("name").limit(5000)
      .then(({ data, error }) => setCustomers(error ? localList("customers") : data || []));
  }, [addAt, cloud, manager]);
  async function addEntry(row) {
    const { error } = await supabase.from("jobs").insert({ ...row, company_id: account.company.id, created_by: account.user && account.user.id });
    if (error) return error.message;
    setAddAt(null); setPick(null);
    setMsg(`Added to ${dayName(row.scheduled_on, { weekday: "short", month: "short", day: "numeric" })}.`);
    await load();
    return null;
  }
  const pickLabel = pick ? `${dayName(pick.day, { weekday: "short", month: "short", day: "numeric" })}${pick.time ? ` · ${formatJobTime(pick.time)}` : ""}` : "";


  // what range is on screen
  const range = useMemo(() => {
    if (view === "month") { const w = monthWeeks(cursor); return [w[0][0], w[w.length - 1][6]]; }
    if (view === "week") { const s = startOfWeek(cursor); return [s, addDays(s, 6)]; }
    if (view === "day") return [cursor, cursor];
    return [cursor, addDays(cursor, 30)];
  }, [view, cursor]);

  const load = useCallback(async () => {
    const r = await loadRange(range[0], range[1]);
    setMissing(r.missing);
    if (r.error && !r.missing) setMsg(r.error);
    const [c, logs] = await Promise.all([loadConfirmState(r.jobs.map((j) => j.id)), loadRainLog(r.jobs.map((j) => j.id))]);
    setConfirmOn(c.ready);
    setJobs(r.jobs.map((j) => ({ ...j, ...(c.byId[j.id] || {}), schedule_log: logs[j.id] || [] })));
    if (manager) loadUnscheduled().then(setUnsched);
  }, [range, manager]);

  useEffect(() => {
    if (!cloud) return;
    loadCalendarSettings(account).then(({ cal: c }) => { setCal(c || {}); setAllowed(manager || !!(c && c.employees)); });
    sendingReady(account).then(setReady);
    loadServices(account).then((list) => { customLabels = Object.fromEntries(list.filter((x) => x.custom).map((x) => [x.key, x.label])); });
    supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).order("full_name").then(({ data }) => setTeam(data || []));
  }, [cloud, manager, account]);
  useEffect(() => { if (cloud && allowed) { setJobs(null); load(); } }, [cloud, allowed, load]);
  // rain forecast: near the jobs if any are on the map, otherwise the weather city from Settings
  useEffect(() => {
    if (!jobs || forecast) return;
    const p = jobs.find((j) => j.lat != null);
    forecast14(p ? { lat: p.lat, lon: p.lng } : { city: (settings && settings.weatherCity) || "" }).then((f) => f && setForecast(f)).catch(() => {});
  }, [jobs, forecast, settings]);
  useEffect(() => { if (cloud && manager) loadQuoteMemory(account).then((m) => setMemory(m.items || [])); }, [cloud, manager, account]);
  // maintenance plans: top up the next 3 weeks of visits when a manager opens the calendar
  useEffect(() => { if (cloud && manager) generateVisits().then((g) => { if (g.added) load(); }).catch(() => {}); }, [cloud, manager]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cloud || !allowed) return;
    const ch = supabase.channel("calendar-jobs").on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => { if (!dragRef.current) load(); }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [cloud, allowed, load]);

  const shown = useMemo(() => (jobs || []).filter((j) =>
    (!f.crew || (f.crew.startsWith("crew:") ? ((crewOfJob(j, crews) || {}).id === f.crew.slice(5)) : (j.crew_ids || []).includes(f.crew))) && (!f.service || j.service === f.service) && (!f.status || j.status === f.status)), [jobs, f]);
  const services = useMemo(() => [...new Set((jobs || []).map((j) => j.service).filter(Boolean))], [jobs]);
  // after a confirmation is sent: update the job everywhere it's on screen
  const patchJob = (id, patch) => {
    setJobs((list) => (list || []).map((j) => (j.id === id ? { ...j, ...patch } : j)));
    setEdit((e) => (e && e.id === id ? { ...e, ...patch } : e));
    setConfirmJob((e) => (e && e.id === id ? { ...e, ...patch } : e));
    setBulk((b) => (b ? { ...b, jobs: b.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) } : b));
  };
  async function openBulk() {
    const day = addDays(today, 1);
    const r = await loadRange(day, day);
    const c = await loadConfirmState(r.jobs.map((j) => j.id));
    if (!c.ready) { setMsg(setupMsg("034")); return; }
    const list = r.jobs.map((j) => ({ ...j, ...(c.byId[j.id] || {}) }))
      .filter((j) => j.customer_id && !["done", "cancelled"].includes(j.status) && confirmState(j) !== "confirmed");
    setBulk({ day: dayName(day, { weekday: "long", month: "long", day: "numeric" }), jobs: list });
  }

  // ---------- saving a move (with crew clash check and undo) ----------
  async function commit(job, patch, { force = false } = {}) {
    const next = { ...job, ...patch };
    if (!force && next.scheduled_on) {
      const s = span(next);
      const clashes = crewClashes(jobs || [], next, s.start, s.end);
      if (clashes.length) { setClash({ job, patch, clashes }); return; }
    }
    const prev = snapshot(job);
    // optimistic
    setJobs((all) => {
      const list = all || [];
      return list.some((x) => x.id === job.id) ? list.map((x) => (x.id === job.id ? next : x)) : [...list, next];
    });
    setUnsched((u) => u.filter((x) => x.id !== job.id || !next.scheduled_on));
    const er = await saveJob(job.id, patch);
    if (er) { setMsg(er); load(); return; }
    clearTimeout(undoTimer.current);
    setUndo({ job: next, prev, label: describe(job, next) });
    undoTimer.current = setTimeout(() => setUndo(null), 7000);
  }
  async function doUndo() {
    if (!undo) return;
    if (undo.rain) { const b = undo.rain; setUndo(null); const er = await undoRain(b); if (er) setMsg(er); return; }
    const items = undo.batch || [{ job: undo.job, prev: undo.prev }];
    setUndo(null);
    for (const it of items) { const er = await saveJob(it.job.id, it.prev); if (er) { setMsg(er); break; } }
    load();
  }
  // ---------- rain delay ----------
  function rainSaved(batch, n) {
    load();
    clearTimeout(undoTimer.current);
    setUndo({ rain: batch, label: `Moved ${n} job${n === 1 ? "" : "s"} for rain. Undo puts them back (texts already sent stay sent).` });
    undoTimer.current = setTimeout(() => setUndo(null), 10000);
  }
  async function undoRain(batch) {
    const { error } = await undoRainDelay(batch);
    clearTimeout(undoTimer.current);
    setUndo(null);
    load();
    return error;
  }

  // ---------- drag and drop (finger: press and hold; mouse: just drag) ----------
  function targetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const cell = el && el.closest("[data-day]");
    if (!cell) return null;
    return { day: cell.getAttribute("data-day"), time: cell.getAttribute("data-time") || null };
  }
  function proposal(d) {
    if (!d || !d.target) return null;
    const { job, mode, target } = d;
    if (mode === "resize") return { ...job, ...stretched(job, target.day) };
    if (mode === "book") return { ...job, scheduled_on: target.day, end_on: null, start_time: target.time || job.start_time || null, status: "scheduled" };
    const p = { ...job, ...moved(job, target.day) };
    if (target.time) {
      const len = job.end_time && job.start_time ? mins(job.end_time) - mins(job.start_time) : null;
      p.start_time = target.time;
      p.end_time = len && len > 0 ? fromMins(Math.min(23 * 60 + 59, mins(target.time) + len)) : job.end_time || null;
    }
    return p;
  }
  function startDrag(e, job, mode) {
    if (!manager || (e.button != null && e.button !== 0)) return;
    if (mode === "resize") e.stopPropagation();
    const touch = e.pointerType === "touch" || e.pointerType === "pen";
    const sx = e.clientX;
    const sy = e.clientY;
    const st = { job, mode, active: false, x: sx, y: sy, timer: null };
    dragRef.current = st;
    const activate = () => {
      st.active = true;
      if (navigator.vibrate) navigator.vibrate(12);
      setDrag({ job, mode, x: st.x, y: st.y, target: targetAt(st.x, st.y) });
    };
    const cleanup = () => {
      clearTimeout(st.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", block);
      dragRef.current = null;
    };
    const move = (ev) => {
      st.x = ev.clientX;
      st.y = ev.clientY;
      if (!st.active) {
        const dist = Math.hypot(ev.clientX - sx, ev.clientY - sy);
        if (touch) { if (dist > 10) cleanup(); return; } // they're scrolling
        if (dist < 5) return;
        activate();
      }
      const t = targetAt(ev.clientX, ev.clientY);
      setDrag((d) => (d ? { ...d, x: ev.clientX, y: ev.clientY, target: t || d.target } : d));
    };
    const block = (ev) => { if (st.active) ev.preventDefault(); };
    const up = () => {
      const wasActive = st.active;
      cleanup();
      if (!wasActive) return;
      suppressClick.current = Date.now();
      const p = proposal(latestDrag.current);
      setDrag(null);
      if (p && (p.scheduled_on !== job.scheduled_on || (p.end_on || null) !== (job.end_on || null) || hhmm(p.start_time) !== hhmm(job.start_time))) {
        const patch = { scheduled_on: p.scheduled_on, end_on: p.end_on || null, start_time: p.start_time || null, end_time: p.end_time || null };
        if (mode === "book" || ["approved", "unscheduled"].includes(job.status)) patch.status = "scheduled";
        commit(job, patch);
      }
    };
    const cancel = () => { cleanup(); setDrag(null); };
    if (touch) st.timer = setTimeout(activate, 330);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", block, { passive: false });
  }
  const preview = proposal(drag);
  const previewDays = useMemo(() => {
    if (!preview || !preview.scheduled_on) return new Set();
    const s = span(preview);
    return new Set(Array.from({ length: Math.min(s.days, 62) }, (_, i) => addDays(s.start, i)));
  }, [preview]);
  const openJob = (j) => { if (Date.now() - suppressClick.current < 350) return; setEdit(j); };

  // ---------- navigation ----------
  const step = (dir) => {
    if (view === "month") { const d = fromISO(startOfMonth(cursor)); d.setMonth(d.getMonth() + dir); setCursor(toISO(d)); }
    else setCursor(addDays(cursor, (view === "week" ? 7 : view === "day" ? 1 : 30) * dir));
  };
  const title = view === "month" ? fromISO(cursor).toLocaleDateString("en-CA", { month: "long", year: "numeric" })
    : view === "week" ? `${dayName(range[0], { month: "short", day: "numeric" })} – ${dayName(range[1], { month: "short", day: "numeric", year: "numeric" })}`
    : view === "day" ? dayName(cursor, { weekday: "long", month: "long", day: "numeric" }) : `Next 30 days from ${dayName(cursor, { month: "short", day: "numeric" })}`;

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><h1>Calendar</h1><p className="auth-msg">Sign in to see the calendar.</p></div>;
  if (allowed === false) return <div className="page"><h1>Calendar</h1><p className="muted">Your manager hasn&rsquo;t turned on the calendar for employees. Your jobs are on Today.</p></div>;

  const barProps = (j) => ({
    onPointerDown: (e) => startDrag(e, j, "move"),
    onClick: () => openJob(j),
    style: { "--st": (JOB_STATUS_BY_KEY[j.status] || {}).hue || "#3b82f6", "--crew": crewOfJob(j, crews) ? crewOfJob(j, crews).color : (j.crew_ids || []).length ? crewColor(team, j.crew_ids[0]) : "transparent" },
    title: crewOfJob(j, crews) ? `${j.customer_name || "Job"} · ${crewOfJob(j, crews).name}` : undefined,
    "data-crew": crewOfJob(j, crews) ? crewOfJob(j, crews).name : undefined,
    className: `cal-bar${drag && drag.job.id === j.id ? " lifted" : ""}${manager ? " draggable" : ""}`,
  });
  const Resize = ({ j }) => manager ? <span className="cal-resize" onPointerDown={(e) => startDrag(e, j, "resize")} onClick={(e) => e.stopPropagation()} aria-label="Drag to change the end date" role="slider" /> : null;

  return (
    <div className={`page cal${drag ? " cal-dragging" : ""}`}>
      <header className="page-top cal-top">
        <h1 className="grow">Calendar</h1>
        {manager && <SeasonalVisits account={account} memory={memory} onCreated={(n, label) => { setMsg(`Created ${n} ${label.toLowerCase()}${n === 1 ? "" : "s"}. They're in To book.`); setDrawer(true); load(); }} />}
        {manager && <button className={`ghost-sm${drawer ? " on" : ""}`} onClick={() => setDrawer(!drawer)}><Inbox size={15} /> To book{unsched.length ? ` · ${unsched.length}` : ""}</button>}
        {manager && <button className={`ghost-sm cal-rainbtn${forecast && wet(forecast[today]) ? " warn" : ""}`} onClick={() => setRain({ day: view === "day" ? cursor : today })} aria-label="Rain delay"><CloudRain size={15} /><span className="cal-rainlbl"> Rain delay</span></button>}
        {manager && view === "day" && <button className="ghost-sm" onClick={() => setCrewsOpen(true)} data-act="cal-crews"><Users size={15} /> Crews</button>}
        <button className={`ghost-sm${showF || f.crew || f.service || f.status ? " on" : ""}`} onClick={() => setShowF(!showF)} aria-label="Filters"><Filter size={15} /></button>
      </header>

      <div className="cal-nav">
        <button className="ghost-sm" onClick={() => setCursor(today)}>Today</button>
        <button className="icon-plain" onClick={() => step(-1)} aria-label="Back"><ChevronLeft size={22} /></button>
        <button className="icon-plain" onClick={() => step(1)} aria-label="Forward"><ChevronRight size={22} /></button>
        <b className="grow cal-title">{title}</b>
        <div className="segx cal-views" role="tablist">{VIEWS.map(([k, l]) => <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{l}</button>)}</div>
      </div>

      {showF && (
        <div className="cal-filters">
          <select className="qb-select sm" value={f.crew} onChange={(e) => setF({ ...f, crew: e.target.value })} aria-label="Crew"><option value="">All crew</option>{crews.map((c) => <option key={c.id} value={`crew:${c.id}`}>{c.name}</option>)}{team.map((t) => <option key={t.id} value={t.id}>{t.full_name || "Teammate"}</option>)}</select>
          <select className="qb-select sm" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })} aria-label="Service"><option value="">All services</option>{services.map((s) => <option key={s} value={s}>{svcLabel(s) || s}</option>)}</select>
          <select className="qb-select sm" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status"><option value="">All statuses</option>{["scheduled", "in_progress", "done", "on_hold"].map((s) => <option key={s} value={s}>{(JOB_STATUS_BY_KEY[s] || {}).label}</option>)}</select>
          {(f.crew || f.service || f.status) && <button className="ghost-sm" onClick={() => setF({ crew: "", service: "", status: "" })}><X size={14} /> Clear</button>}
        </div>
      )}
      {missing && <p className="auth-msg">Multi-day jobs and drag-to-stretch aren&rsquo;t switched on yet. {setupMsg("026")}</p>}
      {msg && <p className="auth-msg" onClick={() => setMsg("")}>{msg}</p>}
      {officeSender && (view === "day" || view === "week") && (
        <div className="cf-bulkbar"><button className="ghost-sm" onClick={openBulk}><Send size={15} /> Confirm tomorrow&rsquo;s jobs</button></div>
      )}
      {manager && view !== "list" && <p className="muted small cal-hint">{typeof window !== "undefined" && "ontouchstart" in window ? "Press and hold a job to move it. Hold its right edge to stretch it." : "Drag a job to move it. Drag its right edge to stretch it."}</p>}

      <div className="cal-body">
        {!jobs ? <div className="center-pad"><Loader2 className="spin" /></div> : (
          <>
            {view === "month" && (
              <div className="cal-month">
                <div className="cal-dow">{monthWeeks(cursor)[0].map((d) => <span key={d}>{dayName(d)}</span>)}</div>
                {monthWeeks(cursor).map((week) => {
                  const bars = layoutWeek(week, shown);
                  const lanes = Math.max(0, ...bars.map((b) => b.lane + 1));
                  return (
                    <div key={week[0]} className="cal-week" style={{ "--lanes": Math.min(lanes, 4) }}>
                      {week.map((d, i) => (
                        <div key={d} data-day={d} className={`cal-cell${d === today ? " today" : ""}${pick && pick.day === d && !pick.time ? " picked" : ""}${d.slice(0, 7) !== startOfMonth(cursor).slice(0, 7) ? " other" : ""}${previewDays.has(d) ? " drop" : ""}`}
                          style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                          onPointerDown={(e) => holdStart(e, { day: d })} onPointerUp={holdEnd} onPointerCancel={holdEnd} onPointerLeave={holdEnd}
                          onClick={() => {
                            if (Date.now() - suppressClick.current <= 350) return;
                            // phone: first tap picks the day (+ Add shows), a second tap opens it
                            if (touchOnly && manager && !(pick && pick.day === d && !pick.time)) { setPick({ day: d }); return; }
                            setPick(null); setCursor(d); setView("day");
                          }}>
                          <span className="cal-num">{fromISO(d).getDate()}</span>
                          {manager && <button type="button" className="cal-add" onClick={(e) => { e.stopPropagation(); setPick(null); setAddAt({ day: d }); }} aria-label={`Add on ${dayName(d, { weekday: "long", month: "long", day: "numeric" })}`} data-act="cal-add"><Plus size={13} /> Add</button>}
                          {forecast && wet(forecast[d]) && <span className="cal-rain" title={`${forecast[d].rain}% rain`}>💧{forecast[d].rain}%</span>}
                          {bars.filter((b) => b.lane >= 4 && b.col <= i && i < b.col + b.span).length > 0 && (
                            <span className="cal-more">+{bars.filter((b) => b.lane >= 4 && b.col <= i && i < b.col + b.span).length}</span>
                          )}
                        </div>
                      ))}
                      {bars.filter((b) => b.lane < 4).map((b) => (
                        <div key={b.job.id} {...barProps(b.job)} data-cont={`${b.contLeft ? "l" : ""}${b.contRight ? "r" : ""}`}
                          style={{ ...barProps(b.job).style, gridColumn: `${b.col + 1} / span ${b.span}`, gridRow: b.lane + 2 }}>
                          <span className="cal-bar-t">{confirmState(b.job) === "confirmed" && <CheckCircle2 size={11} className="cf-mark" aria-label="Confirmed" />}{rainTag(b.job, today) && <CloudRain size={11} className="cf-mark rd-mark" aria-label="Rain delay" />}{b.job.start_time && !b.contLeft ? `${formatJobTime(b.job.start_time)} ` : ""}{kindTag(b.job)}{b.job.customer_name || "Job"}</span>
                          {!b.contRight && <Resize j={b.job} />}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}

            {view === "day" && (
              <DayTools day={cursor} jobs={shown.filter((j) => overlaps(span(j).start, span(j).end, cursor, cursor))} forecast={forecast} manager={manager} onRain={(d) => setRain({ day: d })} />
            )}
            {(view === "week" || view === "day") && (
              <TimeGrid crews={crews} days={view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(range[0], i)) : [cursor]}
                jobs={shown} today={today} previewDays={previewDays} preview={preview} barProps={barProps} Resize={Resize}
                onDay={(d) => { setCursor(d); setView("day"); }} suppress={suppressClick}
                onSlot={manager ? (d, t) => { if (touchOnly) setPick({ day: d, time: t }); else { setPick(null); setAddAt({ day: d, time: t }); } } : null}
                picked={pick} holdStart={holdStart} holdEnd={holdEnd} />
            )}

            {view === "list" && (
              <div className="cal-list">
                {Array.from({ length: 31 }, (_, i) => addDays(cursor, i)).map((d) => {
                  const dj = shown.filter((j) => overlaps(span(j).start, span(j).end, d, d));
                  if (!dj.length) return null;
                  return (
                    <section key={d} className="panel cal-list-day">
                      <h2 className="card-label">{d === today ? "Today · " : ""}{dayName(d, { weekday: "long", month: "long", day: "numeric" })}</h2>
                      <ul className="jp-list">{dj.map((j) => <JobRow key={j.id} j={j} d={d} team={team} crew={crewOfJob(j, crews)} onClick={() => openJob(j)} />)}</ul>
                    </section>
                  );
                })}
                {!shown.length && <p className="muted center-pad">No jobs in the next 30 days.</p>}
              </div>
            )}
          </>
        )}
      </div>

      {/* unscheduled jobs: drag onto a day to book */}
      {manager && drawer && (
        <aside className="cal-drawer" aria-label="Jobs to book">
          <div className="cal-drawer-head"><b>To book</b><span className="muted small">{unsched.length ? "Hold and drag onto a day" : "Nothing waiting"}</span><button className="icon-plain" onClick={() => setDrawer(false)} aria-label="Close"><X size={18} /></button></div>
          <ul>
            {unsched.map((j) => (
              <li key={j.id} className={`cal-chip draggable${drag && drag.job.id === j.id ? " lifted" : ""}`} onPointerDown={(e) => startDrag(e, j, "book")} onClick={() => openJob(j)}
                style={{ "--st": (JOB_STATUS_BY_KEY[j.status] || {}).hue }}>
                <b>{j.customer_name || "Job"}</b><small>{[svcLabel(j.service), j.address].filter(Boolean).join(" · ")}</small>
              </li>
            ))}
          </ul>
        </aside>
      )}

      {drag && (
        <div className="cal-ghost" style={{ left: drag.x, top: drag.y }}>
          <b>{drag.job.customer_name || "Job"}</b>
          <small>{preview && preview.scheduled_on ? `${dayName(preview.scheduled_on, { weekday: "short", month: "short", day: "numeric" })}${span(preview).days > 1 ? ` → ${dayName(span(preview).end, { weekday: "short", month: "short", day: "numeric" })} (${span(preview).days} days)` : ""}${drag.target && drag.target.time ? ` · ${formatJobTime(drag.target.time)}` : ""}` : "Drop on a day"}</small>
        </div>
      )}

      {pick && manager && !addAt && (
        <div className="cal-addbar" role="status" data-act="cal-addbar">
          <span className="grow"><b>{pickLabel}</b></span>
          {!pick.time && <button className="ghost-sm" onClick={() => { const d = pick.day; setPick(null); setCursor(d); setView("day"); }} data-act="cal-addbar-open">Open day</button>}
          <button className="primary-sm" onClick={() => { setAddAt(pick); setPick(null); }} data-act="cal-addbar-add"><Plus size={15} /> Add</button>
          <button className="icon-plain" onClick={() => setPick(null)} aria-label="Close" data-act="cal-addbar-x"><X size={18} /></button>
        </div>
      )}
      {addAt && (
        <JobForm calendar team={team} customers={customers} onClose={() => setAddAt(null)} onSave={addEntry}
          initial={{ scheduled_on: addAt.day, start_time: addAt.time || "" }} />
      )}
      {undo && (
        <div className="cal-undo" role="status">
          <span className="grow">{undo.label}</span>
          <button onClick={doUndo}><Undo2 size={15} /> Undo</button>
        </div>
      )}

      {clash && (
        <div className="dash-overlay" onClick={() => setClash(null)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-label="Crew already booked">
            <div className="grab" />
            <h2><AlertTriangle size={18} style={{ verticalAlign: -3, marginRight: 6, color: "#fbbf24" }} />Crew already booked</h2>
            <p className="muted">{clash.clashes.length === 1 ? "This crew is already on another job on those days:" : `This crew is already on ${clash.clashes.length} other jobs on those days:`}</p>
            <ul className="jp-list">{clash.clashes.slice(0, 5).map((o) => <li key={o.id}><span className="grow">{o.customer_name}<small className="muted"> · {o.scheduled_on}{o.end_on && o.end_on !== o.scheduled_on ? ` → ${o.end_on}` : ""}{o.start_time ? ` · ${formatJobTime(o.start_time)}` : ""}</small></span></li>)}</ul>
            <div className="row-actions">
              <button className="ghost-sm" onClick={() => setClash(null)}>Cancel</button>
              <button className="primary-sm" onClick={() => { const c = clash; setClash(null); commit(c.job, c.patch, { force: true }); }}>Keep both</button>
            </div>
          </div>
        </div>
      )}

      {edit && <EditSheet job={edit} team={team} manager={manager} account={account} onClose={() => setEdit(null)}
        canSend={canSend(edit)} confirmOn={confirmOn} officeSender={officeSender} onConfirm={() => setConfirmJob(edit)}
        onSave={async (patch) => { const j = edit; setEdit(null); await commit(j, patch); }}
        onChanged={() => { setEdit(null); load(); }} />}
      {confirmJob && <ConfirmSheet job={confirmJob} account={account} confirm={cal.confirm} serviceLabel={svcLabel(confirmJob.service)} ready={ready}
        onClose={() => setConfirmJob(null)} onSent={(patch) => patchJob(confirmJob.id, patch)} />}
      {crewsOpen && <CrewsSheet account={account} crews={crews} team={team} canManage={manager} onSaved={(next) => setCal((c) => ({ ...c, crews: next }))} onClose={() => setCrewsOpen(false)} />}
      {rain && <RainDelay account={account} startDay={rain.day} today={today} forecast={forecast} svcLabel={svcLabel} team={team} cal={cal} ready={ready}
        onClose={() => setRain(null)} onSaved={rainSaved} onUndo={undoRain} />}
      {bulk && <BulkConfirm day={bulk.day} jobs={bulk.jobs} account={account} confirm={cal.confirm} svcLabel={svcLabel} ready={ready}
        onClose={() => setBulk(null)} onSent={patchJob} />}
    </div>
  );
}

function describe(before, after) {
  const s = span(after);
  const when = `${dayName(s.start, { weekday: "short", month: "short", day: "numeric" })}${s.days > 1 ? ` → ${dayName(s.end, { weekday: "short", month: "short", day: "numeric" })}` : ""}`;
  if (!before.scheduled_on) return `${after.customer_name || "Job"} booked for ${when}`;
  if (before.scheduled_on === after.scheduled_on && (before.end_on || null) !== (after.end_on || null)) return `${after.customer_name || "Job"} now ${s.days} day${s.days === 1 ? "" : "s"} (${when})`;
  return `${after.customer_name || "Job"} moved to ${when}`;
}

function JobRow({ j, d, team, crew, onClick }) {
  const s = span(j);
  const st = JOB_STATUS_BY_KEY[j.status] || {};
  return (
    <li className="cal-row" onClick={onClick}>
      <i className="cal-dot" style={{ background: st.hue }} />
      <span className="grow">{j.customer_name || "Job"}{crew && <em className="crew-tag" style={{ "--cc": crew.color }}><i className="crew-dot" style={{ background: crew.color }} />{crew.name}</em>}
        <small className="muted"> · {svcLabel(j.service) || st.label}{j.start_time ? ` · ${formatJobTime(j.start_time)}` : ""}{s.days > 1 ? ` · day ${diffDays(s.start, d) + 1} of ${s.days}` : ""}{(j.crew_ids || []).length ? ` · ${(j.crew_ids || []).map((id) => ((team.find((t) => t.id === id) || {}).full_name || "").split(" ")[0]).filter(Boolean).join(", ")}` : ""}</small>
      </span>
      {rainTag(j, toISO(new Date())) && <span className="cf-tag rd-tag"><CloudRain size={12} /> Rain delay</span>}
      <ConfirmTag job={j} compact />
      <small className="cal-st" style={{ color: st.hue }}>{st.label}</small>
    </li>
  );
}

// Week and Day: multi-day / no-time jobs on top, timed jobs placed on the hour grid.
function TimeGrid({ crews = [], days, jobs, today, previewDays, preview, barProps, Resize, onDay, suppress, onSlot, picked, holdStart, holdEnd }) {
  const bars = layoutWeek(days, jobs.filter((j) => span(j).days > 1 || !j.start_time));
  const timed = jobs.filter((j) => span(j).days === 1 && j.start_time && days.includes(j.scheduled_on));
  const lanes = Math.max(1, ...bars.map((b) => b.lane + 1));
  return (
    <div className="cal-tg" style={{ "--cols": days.length }}>
      <div className="cal-tg-head">
        <span />
        {days.map((d) => <button key={d} className={`cal-tg-day${d === today ? " today" : ""}`} onClick={() => days.length > 1 && onDay(d)}><small>{dayName(d)}</small><b>{fromISO(d).getDate()}</b></button>)}
      </div>
      <div className="cal-tg-all" style={{ "--lanes": lanes }}>
        <span className="cal-tg-lbl">All day</span>
        {days.map((d, i) => <div key={d} data-day={d} className={`cal-tg-allcell${previewDays.has(d) && !(preview && preview.start_time) ? " drop" : ""}`} style={{ gridColumn: i + 2, gridRow: `1 / span ${lanes}` }} />)}
        {bars.map((b) => (
          <div key={b.job.id} {...barProps(b.job)} style={{ ...barProps(b.job).style, gridColumn: `${b.col + 2} / span ${b.span}`, gridRow: b.lane + 1 }}>
            <span className="cal-bar-t">{confirmState(b.job) === "confirmed" && <CheckCircle2 size={11} className="cf-mark" aria-label="Confirmed" />}{rainTag(b.job, today) && <CloudRain size={11} className="cf-mark rd-mark" aria-label="Rain delay" />}{kindTag(b.job)}{b.job.customer_name || "Job"}</span>{!b.contRight && <Resize j={b.job} />}
          </div>
        ))}
      </div>
      <div className="cal-tg-grid">
        <div className="cal-tg-hours">{HOURS.map((h) => <span key={h} style={{ height: SLOT }}>{formatJobTime(`${h}:00`)}</span>)}</div>
        {days.map((d) => {
          const list = timed.filter((j) => j.scheduled_on === d).sort((a, b) => mins(a.start_time) - mins(b.start_time));
          const cols = [];
          const placed = list.map((j) => {
            const st = mins(j.start_time);
            const en = j.end_time && mins(j.end_time) > st ? mins(j.end_time) : st + 60;
            let c = cols.findIndex((end) => end <= st);
            if (c === -1) { c = cols.length; cols.push(en); } else cols[c] = en;
            return { j, st, en, c };
          });
          return (
            <div key={d} className="cal-tg-col">
              {HOURS.map((h) => [0, 30].map((m) => {
                const t = `${String(h).padStart(2, "0")}:${m ? "30" : "00"}`;
                const on = preview && preview.scheduled_on === d && hhmm(preview.start_time) === t;
                const pk = picked && picked.day === d && picked.time === t;
                return <div key={t} data-day={d} data-time={t} data-label={formatJobTime(t)} className={`cal-slot${m ? " half" : ""}${on ? " drop" : ""}${onSlot ? " addable" : ""}${pk ? " picked" : ""}`} style={{ height: SLOT / 2 }}
                  onPointerDown={onSlot ? (e) => holdStart(e, { day: d, time: t }) : undefined} onPointerUp={holdEnd} onPointerCancel={holdEnd}
                  onClick={() => { if (Date.now() - suppress.current <= 350) return; if (onSlot) onSlot(d, t); else if (days.length > 1) onDay(d); }} />;
              }))}
              {placed.map(({ j, st, en, c }) => (
                <div key={j.id} {...barProps(j)} className={`${barProps(j).className} cal-timed`}
                  style={{ ...barProps(j).style, top: Math.max(0, ((st - 360) / 60) * SLOT), height: Math.max(24, ((en - st) / 60) * SLOT - 2), left: `${(c / cols.length) * 100}%`, width: `${100 / cols.length}%` }}>
                  <span className="cal-bar-t">{confirmState(j) === "confirmed" && <CheckCircle2 size={11} className="cf-mark" aria-label="Confirmed" />}{rainTag(j, today) && <CloudRain size={11} className="cf-mark rd-mark" aria-label="Rain delay" />}{formatJobTime(j.start_time)} {kindTag(j)}{j.customer_name || "Job"}</span>
                  <small>{[svcLabel(j.service), (crewOfJob(j, crews) || {}).name].filter(Boolean).join(" · ")}</small>
                  <Resize j={j} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EditSheet({ job, team, manager, account, onClose, onSave, onChanged, canSend, confirmOn, officeSender, onConfirm }) {
  const [v, setV] = useState({
    scheduled_on: job.scheduled_on || "", start_time: hhmm(job.start_time), end_on: job.end_on || job.scheduled_on || "", end_time: hhmm(job.end_time),
    crew_ids: job.crew_ids || [], status: job.status, notes: job.notes || "",
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = (job.crew_ids || []).includes(account.user.id);
  const st = JOB_STATUS_BY_KEY[job.status] || {};
  const save = () => onSave({
    scheduled_on: v.scheduled_on || null, start_time: v.start_time || null, end_time: v.end_time || null,
    end_on: v.end_on && v.scheduled_on && v.end_on > v.scheduled_on ? v.end_on : null,
    crew_ids: v.crew_ids, status: v.scheduled_on && ["approved", "unscheduled"].includes(v.status) ? "scheduled" : v.status, notes: v.notes,
  });
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass cal-edit" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Job">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{job.customer_name || "Job"}</h2>
        <p className="muted small">{[svcLabel(job.service), st.label].filter(Boolean).join(" · ")}</p>
        {job.address && <a className="cal-addr" href={`https://maps.google.com/?q=${encodeURIComponent(job.address)}`} target="_blank" rel="noreferrer"><MapPin size={15} /> {job.address}</a>}
        <div className="cf-top">
          {canSend && job.scheduled_on && confirmState(job) !== "stale" && (
            <button className="primary-sm" onClick={onConfirm}><Send size={15} /> {confirmState(job) === "confirmed" ? "Send again" : "Send confirmation"}</button>
          )}
          <ConfirmTag job={job} onResend={canSend ? onConfirm : null} />
          {!confirmOn && officeSender && job.scheduled_on && <small className="muted">Send confirmation: {setupMsg("034")}</small>}
        </div>
        <RainHistory job={job} />

        {manager ? (
          <>
            <div className="form-2">
              <label className="field"><span>Start date</span><input type="date" value={v.scheduled_on} onChange={(e) => setV({ ...v, scheduled_on: e.target.value, end_on: v.end_on && v.end_on >= e.target.value ? v.end_on : e.target.value })} /></label>
              <label className="field"><span>Start time</span><input type="time" value={v.start_time} onChange={(e) => setV({ ...v, start_time: e.target.value })} /></label>
            </div>
            <div className="form-2">
              <label className="field"><span>End date</span><input type="date" value={v.end_on} min={v.scheduled_on} onChange={(e) => setV({ ...v, end_on: e.target.value })} /></label>
              <label className="field"><span>End time</span><input type="time" value={v.end_time} onChange={(e) => setV({ ...v, end_time: e.target.value })} /></label>
            </div>
            <div className="field"><span><Users size={14} /> Crew</span>
              <div className="lead-chips">
                {team.map((t) => (
                  <button type="button" key={t.id} className={v.crew_ids.includes(t.id) ? "on" : ""} style={{ "--dot": crewColor(team, t.id) }}
                    onClick={() => setV({ ...v, crew_ids: v.crew_ids.includes(t.id) ? v.crew_ids.filter((x) => x !== t.id) : [...v.crew_ids, t.id] })}>
                    <i className="cal-crewdot" /> {t.full_name || "Teammate"}
                  </button>
                ))}
              </div>
            </div>
            <label className="field"><span>Status</span>
              <select className="qb-select" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
                {["approved", "unscheduled", "scheduled", "in_progress", "done", "on_hold", "cancelled"].map((s) => <option key={s} value={s}>{(JOB_STATUS_BY_KEY[s] || {}).label}</option>)}
              </select>
            </label>
            <label className="field"><span>Notes</span><textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
            <button className="abtn" onClick={save}><Check size={18} /> Save</button>
            <p className="muted small">The client gets a &ldquo;moved&rdquo; text and email if the date changes (once texting and email are connected).</p>
          </>
        ) : (
          <>
            <p className="cal-ro"><Clock size={15} /> {job.scheduled_on ? `${dayName(job.scheduled_on, { weekday: "long", month: "long", day: "numeric" })}${job.end_on && job.end_on > job.scheduled_on ? ` → ${dayName(job.end_on, { weekday: "long", month: "long", day: "numeric" })}` : ""}${job.start_time ? ` · ${formatJobTime(job.start_time)}` : ""}` : "Not booked yet"}</p>
            {job.notes && <p className="muted small" style={{ whiteSpace: "pre-wrap" }}>{job.notes}</p>}
            {mine && job.status !== "done" && (
              <div className="row-actions" style={{ justifyContent: "flex-start" }}>
                <button className="ghost-sm" disabled={busy} onClick={async () => { setBusy(true); const r = await onTheWay(job.id); setBusy(false); setNote(r.error || (r.queued ? "Queued for the client. It sends once texting is connected." : "This client has no phone or email on file.")); }}><Navigation size={15} /> On my way</button>
                <button className="primary-sm" disabled={busy} onClick={async () => { setBusy(true); const er = await markDone(job.id); setBusy(false); if (er) setNote(er); else onChanged(); }}><Check size={15} /> Mark done</button>
              </div>
            )}
            {note && <p className="muted small">{note}</p>}
          </>
        )}
        <div className="row-actions cal-links">
          {job.customer_id && <Link className="ghost-sm" href={`/customers/${job.customer_id}`}><User size={15} /> Client</Link>}
          <Link className="ghost-sm" href={`/jobs/${job.id}`}><ExternalLink size={15} /> Job page</Link>
        </div>
      </div>
    </div>
  );
}

// "Rain delay: moved from Tue Dec 8" lines on the job popup
function RainHistory({ job }) {
  const log = (job.schedule_log || []).filter((e) => e && e.kind === "rain").slice(-3).reverse();
  if (!log.length) return null;
  return (
    <ul className="rd-history">
      {log.map((e, i) => (
        <li key={i}><CloudRain size={13} /> Rain delay{e.bumped ? " (bumped)" : ""}: moved from {e.from && e.from.scheduled_on ? shortDay(e.from.scheduled_on) : "?"}{e.to_on ? ` to ${shortDay(e.to_on)}` : " to To book"}<small className="muted"> · {new Date(e.at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</small></li>
      ))}
    </ul>
  );
}
