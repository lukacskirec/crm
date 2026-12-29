"use client";

import { DoNotServiceWarning } from "@/components/Tags";
import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, X, MapPin, Clock, Users, Check, CalendarClock, Trash2, List, Columns3 } from "lucide-react";
import CrewsSheet from "@/components/schedule/CrewsSheet";
import CrewBoard from "@/components/schedule/CrewBoard";
import { loadCrews, crewOfJob, dayOrder, needs069 } from "@/lib/crews";
import WhenFields from "@/components/schedule/WhenFields";
import { needs070, without070, hasCompany } from "@/lib/billing";
import { whenFrom, whenRow, plusMins as addMins, dayOf, addDaysISO } from "@/lib/when";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { todayISO } from "@/lib/dashboard";
import { useAccount, canWriteWork } from "@/components/AppShell";

import { JOB_STATUSES } from "@/lib/clients";
import { setupMsg } from "@/lib/dbUpdates";
import SuggestText from "@/components/SuggestText";
import CustomerField from "@/components/CustomerField";
import { JOB_NOTES } from "@/lib/suggestions";

// Same statuses as the Jobs page ("done" shows as Completed), plus Cancelled.
export const JOB_STATUS = [...JOB_STATUSES.map(({ key, label }) => ({ key, label })), { key: "cancelled", label: "Cancelled" }];

export function formatJobTime(t) {
  if (!t) return "Any time";
  const [h, m] = t.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function formatJobDay(iso) {
  if (!iso) return "Not scheduled";
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = todayISO();
  const tomorrow = todayISO(new Date(Date.now() + 86400000));
  const label = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  if (iso === today) return `Today · ${label}`;
  if (iso === tomorrow) return `Tomorrow · ${label}`;
  return label;
}

export default function SchedulePage() {
  const account = useAccount();
  const [jobs, setJobs] = useState(null);
  const [team, setTeam] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState(null);
  const [crews, setCrews] = useState([]);
  const [crewsOpen, setCrewsOpen] = useState(false);
  const [view, setViewState] = useState(() => { try { return localStorage.getItem("schedule_view_v1") === "crew" ? "crew" : "list"; } catch { return "list"; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem("schedule_view_v1", v); } catch { /* private mode */ } };
  const [boardDay, setBoardDay] = useState(todayISO());
  const [crewFilter, setCrewFilter] = useState("");
  const [toast, setToast] = useState(null); // { text, restore: [{ id, patch }] }
  const [no069, setNo069] = useState(false);

  const cloud = account && account.mode === "cloud";
  const manager = !!(account && account.profile && ["owner", "manager"].includes(account.profile.role));
  const canWrite = canWriteWork(account);
  const me = cloud ? account.user.id : null;

  async function load() {
    const from = todayISO();
    if (!cloud) {
      setJobs(localList("jobs").filter((j) => j.scheduled_on >= from || (j.end_on && j.end_on >= from)));
      setCustomers(localList("customers"));
      return;
    }
    const [j, t, c] = await Promise.all([
      supabase.from("jobs").select("*").or(`scheduled_on.gte.${from},end_on.gte.${from}`).order("scheduled_on").order("start_time", { nullsFirst: true }),
      supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name"),
      supabase.from("customers").select("*").order("name"),
    ]);
    if (j.error) setMsg(setupMsg("005"));
    setJobs(j.data || []);
    loadCrews(account).then(setCrews);
    setTeam(t.data || []);
    setCustomers(c.data || []);
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  const days = useMemo(() => {
    const groups = new Map();
    for (const j of jobs || []) {
      if (!showDone && (j.status === "done" || j.status === "cancelled")) continue;
      if (crewFilter) { const c = crewOfJob(j, crews); if (crewFilter === "none" ? !!c : !c || c.id !== crewFilter) continue; }
      if (!j.scheduled_on) continue;
      // a multi-day job shows under each of its days (from today on, up to 60 days)
      const last = j.end_on && j.end_on > j.scheduled_on ? j.end_on : j.scheduled_on;
      let d = j.scheduled_on < todayISO() ? todayISO() : j.scheduled_on;
      for (let k = 0; d <= last && k < 60; k++, d = addDaysISO(d, 1)) {
        if (!groups.has(d)) groups.set(d, []);
        groups.get(d).push(j);
      }
    }
    for (const list of groups.values()) list.sort((a, b) => String(a.start_time || "").localeCompare(String(b.start_time || "")));
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [jobs, showDone, crewFilter, crews]);

  useEffect(() => { if (!toast) return undefined; const id = setTimeout(() => setToast(null), 6000); return () => clearTimeout(id); }, [toast]);
  if (!account || !jobs) return <div className="auth"><Loader2 className="spin" /></div>;

  const nameOf = (id) => (team.find((t) => t.id === id) || {}).full_name || "Teammate";

  async function add(form) {
    if (!cloud) {
      localInsert("jobs", form);
    } else {
      const { error } = await supabase.from("jobs").insert({ ...form, company_id: account.company.id, created_by: me });
      if (error) return error.message;
    }
    setAdding(false);
    await load();
    return null;
  }

  async function setStatus(job, status) {
    setMsg("");
    if (!cloud) {
      localUpdate("jobs", job.id, { status });
    } else if (canWrite) {
      const { error } = await supabase.from("jobs").update({ status, updated_at: new Date().toISOString() }).eq("id", job.id);
      if (error) setMsg(error.message);
    } else {
      const { error } = await supabase.rpc("mark_job_done", { p_job: job.id });
      if (error) setMsg(error.message);
    }
    load();
  }

  // Keep the door-map pin in step so the map doesn't move the job back.
  async function syncLinkedPin(job, patch) {
    if (!cloud || !job.pin_id) return;
    await supabase.from("pins").update(patch).eq("id", job.pin_id);
  }

  async function reschedule(job, date, time) {
    if (!cloud) {
      localUpdate("jobs", job.id, { scheduled_on: date, start_time: time || null });
    } else {
      const { error } = await supabase
        .from("jobs")
        .update({ scheduled_on: date, start_time: time || null, updated_at: new Date().toISOString() })
        .eq("id", job.id);
      if (error) return error.message;
      await syncLinkedPin(job, { scheduled_at: `${date}T${time || "09:00"}` });
    }
    setJobs((all) => all.map((x) => (x.id === job.id ? { ...x, scheduled_on: date, start_time: time || null } : x)));
    setEditing(null);
    await load();
    return null;
  }

  // a job dragged to a crew (or "Not assigned"), at a place in that crew's day
  async function saveJobPatch(id, patch) {
    if (!cloud) { localUpdate("jobs", id, patch); return null; }
    const { error } = await supabase.from("jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error && needs069(error.message)) {
      // database update 069 not run: save the people only, so crew members still get the job
      setNo069(true);
      const { crew_key, day_order, ...rest } = patch; // eslint-disable-line no-unused-vars
      if (!Object.keys(rest).length) return null;
      const r = await supabase.from("jobs").update({ ...rest, updated_at: new Date().toISOString() }).eq("id", id);
      return r.error ? r.error.message : null;
    }
    return error ? error.message : null;
  }
  async function moveToCrew(job, { crewId, index }, undoing = false) {
    const crew = crewId ? crews.find((c) => c.id === crewId) : null;
    const dayJobs = (jobs || []).filter((x) => x.scheduled_on === job.scheduled_on && x.status !== "cancelled" && (showDone || x.status !== "done"));
    const col = dayOrder(dayJobs.filter((x) => x.id !== job.id && ((crewOfJob(x, crews) || {}).id || null) === (crewId || null)));
    col.splice(Math.max(0, Math.min(index, col.length)), 0, job);
    const patches = col.map((x, i) => [x, x.id === job.id ? { crew_key: crewId || null, crew_ids: crew ? crew.members : [], day_order: i } : { day_order: i }])
      .filter(([x, pt]) => x.id === job.id || x.day_order !== pt.day_order);
    const restore = patches.map(([x, pt]) => ({ id: x.id, patch: Object.fromEntries(Object.keys(pt).map((k) => [k, x[k] === undefined ? (k === "crew_ids" ? [] : null) : x[k]])) }));
    setJobs((all) => all.map((x) => { const hit = patches.find(([y]) => y.id === x.id); return hit ? { ...x, ...hit[1] } : x; }));
    setMsg("");
    for (const [x, pt] of patches) { const e = await saveJobPatch(x.id, pt); if (e) { setMsg(e); break; } }
    if (!undoing) setToast({ text: `Moved to ${crew ? crew.name : "Not assigned"}`, restore });
  }
  async function undoMove() {
    const t = toast; setToast(null);
    if (!t) return;
    setJobs((all) => all.map((x) => { const hit = t.restore.find((r) => r.id === x.id); return hit ? { ...x, ...hit.patch } : x; }));
    for (const r of t.restore) await saveJobPatch(r.id, r.patch);
  }

  async function removeJob(job) {
    if (!cloud) {
      localDelete("jobs", job.id);
    } else {
      const { error } = await supabase.from("jobs").delete().eq("id", job.id);
      if (error) return error.message;
      await syncLinkedPin(job, { scheduled_at: "", job_id: null });
    }
    setJobs((all) => all.filter((x) => x.id !== job.id));
    setEditing(null);
    await load();
    return null;
  }

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Schedule</h1>
        {cloud && canWrite && <button className="ghost-sm sch-crews-btn" onClick={() => setCrewsOpen(true)} data-act="sch-crews"><Users size={15} /> Crews{crews.length ? ` · ${crews.length}` : ""}</button>}
        {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={16} /> Add job</button>}
      </header>
      {msg && <p className="auth-msg">{msg}</p>}
      {cloud && (
        <div className="sch-bar">
          <div className="segx sch-views" role="tablist" aria-label="Show the schedule as">
            <button role="tab" aria-selected={view === "list"} className={view === "list" ? "on" : ""} onClick={() => setView("list")} data-act="sch-view-list"><List size={15} /> List</button>
            <button role="tab" aria-selected={view === "crew"} className={view === "crew" ? "on" : ""} onClick={() => setView("crew")} data-act="sch-view-crew"><Columns3 size={15} /> By crew</button>
          </div>
          {view === "list" && crews.length > 0 && (
            <select className="qb-select sm" value={crewFilter} onChange={(e) => setCrewFilter(e.target.value)} aria-label="Crew" data-act="sch-crew-filter">
              <option value="">All crews</option>
              {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="none">Not assigned</option>
            </select>
          )}
        </div>
      )}
      {no069 && manager && <p className="auth-msg" data-act="sch-need-069">Jobs go to the crew&rsquo;s people, but the crew and the day&rsquo;s order won&rsquo;t be kept until database update 069 is run (Settings → Database updates).</p>}
      <label className="toggle-row">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done and cancelled jobs
      </label>

      {view === "crew" && cloud ? (
        <>
          {crews.length === 0 && (
            <section className="panel sch-nocrews" data-act="sch-nocrews">
              <b>No crews yet</b>
              <p className="muted small">Make Crew 1, Crew 2… then drag each job under its crew.</p>
              {canWrite && <button className="primary" onClick={() => setCrewsOpen(true)} data-act="sch-make-crews"><Users size={16} /> Make crews</button>}
            </section>
          )}
          <CrewBoard jobs={(jobs || []).filter((j) => j.status !== "cancelled" && (showDone || j.status !== "done"))} crews={crews} team={team} day={boardDay} onDay={setBoardDay}
            canWrite={canWrite} onMove={(j, to) => moveToCrew(j, to)} onOpen={(j) => canWrite && setEditing(j)} />
        </>
      ) : days.length === 0 ? (
        <section className="panel empty-state">
          <b>No jobs scheduled</b>
          <p className="muted small">Upcoming jobs will show up here, grouped by day.</p>
          {canWrite && <button className="primary" onClick={() => setAdding(true)}>Add job</button>}
        </section>
      ) : (
        days.map(([day, list]) => (
          <section key={day} className="panel">
            <h2>{formatJobDay(day)}</h2>
            <ul className="job-list">
              {list.map((j) => {
                const mineJob = me && (j.crew_ids || []).includes(me);
                return (
                  <li key={j.id} className={`job st-${j.status}`}>
                    <div className="job-time"><Clock size={14} /> {dayOf(j, day) && dayOf(j, day).n > 1 ? (dayOf(j, day).n === dayOf(j, day).of && j.end_time ? `Until ${formatJobTime(j.end_time)}` : "All day") : formatJobTime(j.start_time)}</div>
                    <div className="grow">
                      <b>{j.customer_name || "Job"}{(() => { const cc = customers.find((x) => x.id === j.customer_id); return cc && hasCompany(cc) && cc.company !== j.customer_name ? <span className="csearch-co"> · {cc.company}</span> : null; })()}{dayOf(j, day) && <span className="jl-dayof" data-act="job-dayof">Day {dayOf(j, day).n} of {dayOf(j, day).of}</span>}</b>
                      {j.address && <span className="muted small"><MapPin size={12} /> {j.address}</span>}
                      {(() => { const c = crewOfJob(j, crews); return c ? <span className="crew-tag" style={{ "--cc": c.color }} data-act="job-crew-tag"><i className="crew-dot" style={{ background: c.color }} />{c.name}</span> : null; })()}
                      {(j.crew_ids || []).length > 0 && (
                        <span className="muted small"><Users size={12} /> {j.crew_ids.map(nameOf).join(", ")}</span>
                      )}
                      {j.notes && <span className="muted small">{j.notes}</span>}
                    </div>
                    {canWrite ? (
                      <div className="job-actions">
                      <select className="job-status" value={j.status} onChange={(e) => setStatus(j, e.target.value)} aria-label="Job status">
                        {JOB_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                      <button className="icon-btn" onClick={() => setEditing(j)} aria-label="Reschedule or delete job"><CalendarClock size={17} /></button>
                      </div>
                    ) : mineJob && j.status !== "done" ? (
                      <button className="ghost" onClick={() => setStatus(j, "done")}><Check size={16} /> Done</button>
                    ) : (
                      <span className="role-tag">{JOB_STATUS.find((s) => s.key === j.status)?.label}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {editing && (
        <RescheduleSheet job={editing} onClose={() => setEditing(null)} onSave={reschedule} onDelete={removeJob} />
      )}
      {adding && <JobForm team={cloud ? team : []} customers={customers} onClose={() => setAdding(false)} onSave={add} initial={view === "crew" ? { scheduled_on: boardDay } : undefined} />}
      {crewsOpen && <CrewsSheet account={account} crews={crews} team={team} canManage={manager} onSaved={setCrews} onClose={() => setCrewsOpen(false)} />}
      {toast && (
        <div className="sch-toast" role="status" data-act="sch-toast">
          <span>{toast.text}</span>
          <button className="link" onClick={undoMove} data-act="sch-undo">Undo</button>
        </div>
      )}
    </div>
  );
}

// allowUnscheduled: the date can be left blank (the job becomes "Unscheduled").
// kinds of calendar entry (the calendar's "+ Add"): saved as the job's service so no new columns are needed
export const ENTRY_KINDS = [["job", "Job"], ["quote", "Quote visit"], ["reminder", "Reminder"]];
const KIND_SERVICE = { quote: "Quote visit", reminder: "Reminder" };
const LENGTHS = [[30, "30 min"], [60, "1 hour"], [90, "1½ hours"], [120, "2 hours"], [180, "3 hours"], [240, "4 hours"], [480, "All day"]];
const plusMins = (t, m) => { const [h, mm] = String(t).split(":").map(Number); const n = Math.min(23 * 60 + 59, h * 60 + mm + m); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; };

export function JobForm({ team, customers, onClose, onSave, initial, allowUnscheduled = false, calendar = false }) {
  const account = useAccount();
  const [kind, setKind] = useState("job");
  const [len, setLen] = useState(initial && initial.start_time ? 60 : 480);
  const [title, setTitle] = useState("");
  const [f, setF] = useState({
    customer_name: "", address: "", scheduled_on: allowUnscheduled ? "" : todayISO(), start_time: "", crew_ids: [], notes: "", status: "scheduled",
    ...(initial || {}),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // start and end (jobs): start date + time, end date + time
  const [when, setWhen] = useState(() => {
    const w = whenFrom({ scheduled_on: allowUnscheduled ? "" : todayISO(), ...(initial || {}) });
    if (w.start_time && !w.end_time) w.end_time = addMins(w.start_time, 60);
    return w;
  });
  const single = calendar && kind !== "job"; // reminders and quote visits: one date + time, as before
  const [formCrews, setFormCrews] = useState([]);
  useEffect(() => { loadCrews(account).then(setFormCrews); }, [account]);
  const pickedCrew = formCrews.find((c) => c.id === f.crew_key) || null;
  // picking a crew ticks its people (they can still be changed one by one)
  const pickCrew = (c) => setF({ ...f, crew_key: c ? c.id : null, crew_ids: c ? [...c.members] : f.crew_ids });

  const [cust, setCust] = useState({ customer_id: (initial && initial.customer_id) || undefined, customer_name: (initial && initial.customer_name) || "", newCustomer: false });
  function pickCustomer(v) {
    setCust(v);
    setF((cur) => ({ ...cur, customer_name: v.customer_name || "", customer_id: v.customer_id, address: v.address && !cur.address ? v.address : cur.address }));
  }
  // a new customer typed into the form: save them first so the job is linked to them
  async function saveNewCustomer() {
    const co = (cust.company || "").trim();
    const row = { name: cust.customer_name.trim(), phone: (cust.phone || "").trim(), address: (cust.address || "").trim(), ...(co ? { company: co, bill_to_company: !!cust.bill_to_company, attn_contact: !!cust.bill_to_company && !!cust.attn_contact } : {}) };
    if (!row.name) return { id: undefined };
    if (account && account.mode === "cloud" && account.company) {
      let { data, error } = await supabase.from("customers").insert({ ...row, company_id: account.company.id }).select("id").single();
      if (error && needs070(error.message)) ({ data, error } = await supabase.from("customers").insert({ ...without070(row), company_id: account.company.id }).select("id").single());
      if (error) return { error: error.message };
      return { id: data.id };
    }
    const local = localInsert("customers", row);
    return { id: local && local.id };
  }

  function toggleCrew(id) {
    setF({ ...f, crew_ids: f.crew_ids.includes(id) ? f.crew_ids.filter((x) => x !== id) : [...f.crew_ids, id] });
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const row = { ...f, customer_name: (cust.customer_name || f.customer_name || "").trim(), start_time: f.start_time || null };
    if (cust.newCustomer) {
      const nc = await saveNewCustomer();
      if (nc.error) { setErr(nc.error); setBusy(false); return; }
      row.customer_id = nc.id;
      if (cust.address && !row.address) row.address = cust.address.trim();
    }
    if (calendar) {
      if (KIND_SERVICE[kind]) row.service = KIND_SERVICE[kind];
      if (kind === "reminder" && title.trim()) { row.notes = [title.trim(), row.notes].filter(Boolean).join("\n"); if (!row.customer_name) row.customer_name = title.trim(); }
    }
    if (single) {
      row.scheduled_on = when.scheduled_on; row.start_time = when.start_time || null; row.end_on = null;
      if (len >= 480) { row.start_time = null; row.end_time = null; } else if (row.start_time) row.end_time = plusMins(row.start_time, len);
    } else Object.assign(row, whenRow(when));
    if (!row.scheduled_on) {
      row.scheduled_on = null;
      if (row.status === "scheduled" || row.status === "in_progress") row.status = "unscheduled";
    } else if (row.status === "unscheduled" || row.status === "approved") {
      row.status = "scheduled";
    }
    if (!row.customer_id) delete row.customer_id;
    if (!row.crew_key) delete row.crew_key;
    let problem = await onSave(row);
    // database update 069 not run yet: save without the crew (its people are still on the job)
    if (problem && row.crew_key && needs069(problem)) { delete row.crew_key; delete row.day_order; problem = await onSave(row); }
    if (problem) {
      setErr(problem);
      setBusy(false);
    }
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Add job">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{calendar ? `Add to ${when.scheduled_on ? new Date(`${when.scheduled_on}T12:00`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) : "the calendar"}` : "Add job"}</h2>
        {calendar && (
          <div className="segx cal-kind" role="group" aria-label="What is it" data-act="cal-kind">
            {ENTRY_KINDS.map(([k, l]) => <button type="button" key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)} data-act={`cal-kind-${k}`}>{l}</button>)}
          </div>
        )}
        {calendar && kind === "reminder" && (
          <label className="field"><span>Reminder</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Call back about the backyard" required data-act="cal-reminder" /></label>
        )}
        <CustomerField customers={customers} value={cust} onChange={pickCustomer} optional={calendar && kind === "reminder"} autoFocus={!calendar} />
        <DoNotServiceWarning client={customers.find((c) => c.id === cust.customer_id)} />
        <label className="field"><span>Address</span><input value={f.address} onChange={set("address")} /></label>
        {!single ? <WhenFields value={when} onChange={setWhen} allowUnscheduled={allowUnscheduled} /> : (
        <div className="form-2">
          <label className="field"><span>Date</span><input type="date" value={when.scheduled_on || ""} onChange={(e) => setWhen({ ...when, scheduled_on: e.target.value, end_on: e.target.value })} required /></label>
          <label className="field"><span>Start time</span><input type="time" value={when.start_time} onChange={(e) => { setWhen({ ...when, start_time: e.target.value }); if (e.target.value && len >= 480) setLen(60); }} /></label>
        </div>
        )}
        {single && (
          <label className="field"><span>Length</span>
            <select className="job-status wide" value={len} onChange={(e) => setLen(Number(e.target.value))} data-act="cal-length">
              {LENGTHS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
            </select>
          </label>
        )}
        {formCrews.length > 0 && (
          <div className="field" data-act="job-crew-pick">
            <span>Crew</span>
            <div className="exp-cats">
              <button type="button" className={!pickedCrew ? "on" : ""} onClick={() => pickCrew(null)} data-act="job-crew-none">No crew</button>
              {formCrews.map((c) => (
                <button type="button" key={c.id} className={pickedCrew && pickedCrew.id === c.id ? "on" : ""} onClick={() => pickCrew(c)} data-act="job-crew"><i className="crew-dot" style={{ background: c.color }} />{c.name}</button>
              ))}
            </div>
          </div>
        )}
        {team.length > 0 && (
          <div className="field">
            <span>{formCrews.length ? "People" : "Crew"}</span>
            <div className="exp-cats">
              {team.map((t) => (
                <button type="button" key={t.id} className={f.crew_ids.includes(t.id) ? "on" : ""} onClick={() => toggleCrew(t.id)}>
                  {t.full_name || "No name"}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="field">
          <span>Status</span>
          <select className="job-status wide" value={f.status} onChange={set("status")}>
            {JOB_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Notes</span><SuggestText multiline rows={3} value={f.notes} onChange={set("notes")} suggestion={JOB_NOTES} /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy || (!(cust.customer_name || "").trim() && !(calendar && kind === "reminder" && title.trim())) || (!allowUnscheduled && !when.scheduled_on)} data-act="job-save">
          {busy ? <Loader2 size={20} className="spin" /> : calendar ? `Save ${(ENTRY_KINDS.find(([k]) => k === kind) || [, "job"])[1].toLowerCase()}` : "Save job"}
        </button>
      </form>
    </div>
  );
}

export function RescheduleSheet({ job, onClose, onSave, onDelete }) {
  const [date, setDate] = useState(job.scheduled_on || todayISO());
  const [time, setTime] = useState((job.start_time || "").slice(0, 5));
  const [busy, setBusy] = useState("");
  const [armed, setArmed] = useState(false);
  const [err, setErr] = useState("");

  async function save(e) {
    e.preventDefault();
    setBusy("save");
    const problem = await onSave(job, date, time);
    if (problem) {
      setErr(problem);
      setBusy("");
    }
  }

  async function del() {
    if (!armed) return setArmed(true);
    setBusy("del");
    const problem = await onDelete(job);
    if (problem) {
      setErr(problem);
      setBusy("");
    }
  }

  const quick = [
    ["Tomorrow", 1],
    ["+2 days", 2],
    ["Next week", 7],
  ];
  function shift(days) {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + days);
    setDate(d.toISOString().slice(0, 10));
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={save} role="dialog" aria-label="Reschedule job">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{job.customer_name || "Job"}</h2>
        <p className="muted small resched-now">
          <Clock size={13} /> Now: {formatJobDay(job.scheduled_on)} · {formatJobTime(job.start_time)}
        </p>
        <div className="resched-quick">
          {quick.map(([label, n]) => (
            <button type="button" key={label} onClick={() => shift(n)}>{label}</button>
          ))}
        </div>
        <div className="form-2">
          <label className="field"><span>New date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label className="field"><span>Start time</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary resched-go" disabled={!!busy || !date}>
          {busy === "save" ? <Loader2 size={20} className="spin" /> : <><CalendarClock size={18} /> Reschedule</>}
        </button>
        <button type="button" className={`danger-btn wide${armed ? " armed" : ""}`} onClick={del} disabled={!!busy}>
          {busy === "del" ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />}
          {armed ? "Tap again to delete this job" : "Delete job"}
        </button>
      </form>
    </div>
  );
}
