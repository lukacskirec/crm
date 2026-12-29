"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, MapPin, ArrowRightLeft, AlertTriangle, GripVertical } from "lucide-react";
import { crewOfJob, dayOrder, jobMinutes, hoursText, overlapWith } from "@/lib/crews";
import { todayISO } from "@/lib/dashboard";
import { dayOf } from "@/lib/when";

const fmtTime = (t) => {
  if (!t) return "Any time";
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};
const dayTitle = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  return iso === todayISO() ? `Today · ${label}` : iso === todayISO(new Date(Date.now() + 864e5)) ? `Tomorrow · ${label}` : label;
};
const addDay = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); return todayISO(new Date(y, m - 1, d + n, 12)); };
const HOLD = 350; // ms to hold a card on a touch screen before it lifts

// The day by crew: a "Not assigned" column, then one column per crew. Drag cards between and within columns.
// onMove(job, { crewId, index }) does the saving; onOpen(job) opens the job.
export default function CrewBoard({ jobs, crews, team, day, onDay, canWrite, onMove, onOpen }) {
  const cols = [{ id: "none", name: "Not assigned", color: "#94a3b8", members: [] }, ...crews];
  const todays = jobs.filter((j) => j.scheduled_on && j.scheduled_on <= day && (j.end_on && j.end_on > j.scheduled_on ? j.end_on : j.scheduled_on) >= day);
  const byCol = Object.fromEntries(cols.map((c) => [c.id, []]));
  for (const j of todays) { const c = crewOfJob(j, crews); (byCol[c ? c.id : "none"] || byCol.none).push(j); }
  for (const k of Object.keys(byCol)) byCol[k] = dayOrder(byCol[k]);
  const first = (id) => ((team.find((t) => t.id === id) || {}).full_name || "Teammate").split(" ")[0];

  const [drag, setDrag] = useState(null); // { job, x, y, w, over: { col, index } }
  const [menu, setMenu] = useState(null); // job id with "Move to…" open
  const press = useRef(null);
  const scroller = useRef(null);
  const raf = useRef(0);
  const dragRef = useRef(null);
  dragRef.current = drag;
  // window listeners need the same function to add and remove: stable wrappers that call this render's handlers
  const h = useRef({});
  const wrap = useRef({ move: (e) => h.current.move(e), up: (e) => h.current.up(e), cancel: (e) => h.current.cancel(e) });

  // while a card is lifted on a touch screen, the page must not scroll
  useEffect(() => {
    if (!drag) return undefined;
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, [!!drag]); // eslint-disable-line react-hooks/exhaustive-deps

  function where(x, y, job) {
    const el = document.elementFromPoint(x, y);
    const col = el && el.closest("[data-crew-col]");
    if (!col) return null;
    const id = col.getAttribute("data-crew-col");
    const cards = [...col.querySelectorAll("[data-job-card]")].filter((c) => c.getAttribute("data-job-card") !== job.id);
    let index = cards.length;
    for (let i = 0; i < cards.length; i++) { const r = cards[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { index = i; break; } }
    return { col: id, index };
  }
  // drag near the left / right edge: the columns scroll along
  function edgeScroll() {
    cancelAnimationFrame(raf.current);
    const d = dragRef.current, el = scroller.current;
    if (!d || !el) return;
    const r = el.getBoundingClientRect();
    const dx = d.x < r.left + 44 ? -14 : d.x > r.right - 44 ? 14 : 0;
    if (dx) { el.scrollLeft += dx; setDrag((cur) => (cur ? { ...cur, over: where(cur.x, cur.y, cur.job) } : cur)); raf.current = requestAnimationFrame(edgeScroll); }
  }

  function down(e, job) {
    if (!canWrite || e.button > 0 || e.target.closest("button")) return;
    const r = e.currentTarget.getBoundingClientRect();
    const p = { job, sx: e.clientX, sy: e.clientY, w: r.width, touch: e.pointerType !== "mouse", started: false, timer: null, id: e.pointerId };
    press.current = p;
    if (p.touch) p.timer = setTimeout(() => { if (press.current === p) lift(p, p.sx, p.sy); }, HOLD);
    window.addEventListener("pointermove", wrap.current.move);
    window.addEventListener("pointerup", wrap.current.up);
    window.addEventListener("pointercancel", wrap.current.cancel);
  }
  function lift(p, x, y) {
    p.started = true;
    if (navigator.vibrate) try { navigator.vibrate(8); } catch { /* not allowed */ }
    setMenu(null);
    setDrag({ job: p.job, x, y, w: p.w, over: where(x, y, p.job) });
  }
  function move(e) {
    const p = press.current;
    if (!p) return;
    p.lx = e.clientX; p.ly = e.clientY;
    if (!p.started) {
      const far = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
      if (p.touch) { if (far > 8) { clearTimeout(p.timer); cleanup(); } return; } // a swipe: let the page scroll
      if (far > 5) lift(p, e.clientX, e.clientY); else return;
    }
    setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY, over: where(e.clientX, e.clientY, d.job) } : d));
    edgeScroll();
  }
  function up(e) {
    const p = press.current;
    cleanup();
    if (!p) return;
    clearTimeout(p.timer);
    if (!p.started) { if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 8) onOpen(p.job); return; }
    const d = dragRef.current;
    setDrag(null);
    if (d && d.over) onMove(d.job, { crewId: d.over.col === "none" ? null : d.over.col, index: d.over.index });
  }
  function cancel() { const p = press.current; if (p) clearTimeout(p.timer); cleanup(); setDrag(null); }
  function cleanup() {
    press.current = null; cancelAnimationFrame(raf.current);
    window.removeEventListener("pointermove", wrap.current.move);
    window.removeEventListener("pointerup", wrap.current.up);
    window.removeEventListener("pointercancel", wrap.current.cancel);
  }
  h.current = { move, up, cancel };
  useEffect(() => () => cleanup(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className={`cb${drag ? " cb-dragging" : ""}`} data-act="crew-board">
      <div className="cb-nav">
        <button className="ghost-sm" onClick={() => onDay(todayISO())} disabled={day === todayISO()} data-act="cb-today">Today</button>
        <button className="icon-plain" onClick={() => onDay(addDay(day, -1))} disabled={day <= todayISO()} aria-label="Day before" data-act="cb-prev"><ChevronLeft size={22} /></button>
        <button className="icon-plain" onClick={() => onDay(addDay(day, 1))} aria-label="Next day" data-act="cb-next"><ChevronRight size={22} /></button>
        <b className="grow" data-act="cb-day">{dayTitle(day)}</b>
      </div>
      {canWrite && <p className="muted small cb-hint">{typeof window !== "undefined" && "ontouchstart" in window ? "Hold a job, then drag it to a crew. Or tap Move to." : "Drag a job to a crew, or up and down to change the order."}</p>}
      <div className="cb-cols" ref={scroller}>
        {cols.map((c) => {
          const list = byCol[c.id];
          const mins = list.reduce((a, j) => a + jobMinutes(j, day), 0);
          const over = drag && drag.over && drag.over.col === c.id ? drag.over.index : -1;
          return (
            <div key={c.id} className={`cb-col${c.id === "none" ? " none" : ""}${over >= 0 ? " over" : ""}`} data-crew-col={c.id} style={{ "--cc": c.color }}>
              <div className="cb-head">
                <b><i className="crew-dot" style={{ background: c.color }} />{c.name}</b>
                <span className="muted small">{c.id === "none" ? "Drag jobs from here to a crew" : c.members.length ? c.members.map(first).join(", ") : "No one on this crew yet"}</span>
                <span className="cb-sum" data-act="cb-sum">{list.length} {list.length === 1 ? "job" : "jobs"}{mins ? ` · ${hoursText(mins)}` : ""}</span>
              </div>
              <ul className="cb-list">
                {list.map((j, i) => {
                  const ov = c.id !== "none" ? overlapWith(j, list, day) : null;
                  const dn = dayOf(j, day);
                  const lifted = drag && drag.job.id === j.id;
                  return (
                    <li key={j.id}>
                      {over === i && <div className="cb-drop" aria-hidden="true" />}
                      <div className={`cb-card${lifted ? " lifted" : ""}${canWrite ? " can" : ""}`} data-job-card={j.id} onPointerDown={(e) => down(e, j)}
                        onKeyDown={(e) => { if (e.key === "Enter") onOpen(j); }} tabIndex={0} role="button" aria-label={`${j.customer_name || "Job"}, ${fmtTime(j.start_time)}`} data-act="cb-card">
                        {canWrite && <GripVertical size={16} className="cb-grip" aria-hidden="true" />}
                        <div className="grow">
                          <span className="cb-time"><Clock size={12} /> {fmtTime(j.start_time)}{j.end_time && j.start_time ? `–${fmtTime(j.end_time)}` : ""}</span>
                          <b>{j.customer_name || "Job"}{dn && <span className="jl-dayof" data-act="cb-dayof">Day {dn.n} of {dn.of}</span>}</b>
                          {j.address && <span className="muted small cb-addr"><MapPin size={12} /> {j.address}</span>}
                          {j.service && <span className="muted small">{j.service}</span>}
                          {ov && <span className="cb-overlap" data-act="cb-overlap"><AlertTriangle size={12} /> Overlaps {ov === "all-day" ? "an all-day" : fmtTime(ov)} job</span>}
                        </div>
                        {canWrite && (
                          <button type="button" className="cb-move" onClick={() => setMenu(menu === j.id ? null : j.id)} aria-expanded={menu === j.id} aria-label={`Move ${j.customer_name || "job"} to a crew`} data-act="cb-move"><ArrowRightLeft size={15} /> Move to</button>
                        )}
                      </div>
                      {menu === j.id && (
                        <div className="cb-menu" role="menu" data-act="cb-menu">
                          {cols.filter((x) => x.id !== c.id).map((x) => (
                            <button type="button" key={x.id} role="menuitem" onClick={() => { setMenu(null); onMove(j, { crewId: x.id === "none" ? null : x.id, index: byCol[x.id].length }); }} data-act="cb-move-to"><i className="crew-dot" style={{ background: x.color }} />{x.name}</button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
                {over >= list.length && <li><div className="cb-drop" aria-hidden="true" /></li>}
                {list.length === 0 && over < 0 && <li className="cb-empty muted small">{c.id === "none" ? "Every job has a crew" : "Drop jobs here"}</li>}
              </ul>
            </div>
          );
        })}
      </div>
      {drag && (
        <div className="cb-ghost" style={{ left: drag.x, top: drag.y, width: Math.min(drag.w, 300) }} aria-hidden="true">
          <b>{drag.job.customer_name || "Job"}</b><span className="small">{fmtTime(drag.job.start_time)}</span>
        </div>
      )}
    </section>
  );
}
