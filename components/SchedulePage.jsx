"use client";

import { DoNotServiceWarning } from "@/components/Tags";
import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, X, MapPin, Clock, Users, Check, CalendarClock, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { todayISO } from "@/lib/dashboard";
import { useAccount, canWriteWork } from "@/components/AppShell";

import { JOB_STATUSES } from "@/lib/clients";
import { setupMsg } from "@/lib/dbUpdates";
import SuggestText from "@/components/SuggestText";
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

  const cloud = account && account.mode === "cloud";
  const canWrite = canWriteWork(account);
  const me = cloud ? account.user.id : null;

  async function load() {
    const from = todayISO();
    if (!cloud) {
      setJobs(localList("jobs").filter((j) => j.scheduled_on >= from));
      setCustomers(localList("customers"));
      return;
    }
    const [j, t, c] = await Promise.all([
      supabase.from("jobs").select("*").gte("scheduled_on", from).order("scheduled_on").order("start_time", { nullsFirst: true }),
      supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name"),
      supabase.from("customers").select("*").order("name"),
    ]);
    if (j.error) setMsg(setupMsg("005"));
    setJobs(j.data || []);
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
      if (!groups.has(j.scheduled_on)) groups.set(j.scheduled_on, []);
      groups.get(j.scheduled_on).push(j);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [jobs, showDone]);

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
        {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={16} /> Add job</button>}
      </header>
      {msg && <p className="auth-msg">{msg}</p>}
      <label className="toggle-row">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done and cancelled jobs
      </label>

      {days.length === 0 ? (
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
                    <div className="job-time"><Clock size={14} /> {formatJobTime(j.start_time)}</div>
                    <div className="grow">
                      <b>{j.customer_name || "Job"}</b>
                      {j.address && <span className="muted small"><MapPin size={12} /> {j.address}</span>}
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
      {adding && <JobForm team={cloud ? team : []} customers={customers} onClose={() => setAdding(false)} onSave={add} />}
    </div>
  );
}

// allowUnscheduled: the date can be left blank (the job becomes "Unscheduled").
export function JobForm({ team, customers, onClose, onSave, initial, allowUnscheduled = false }) {
  const [f, setF] = useState({
    customer_name: "", address: "", scheduled_on: allowUnscheduled ? "" : todayISO(), start_time: "", crew_ids: [], notes: "", status: "scheduled",
    ...(initial || {}),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function pickCustomer(e) {
    const name = e.target.value;
    const match = customers.find((c) => c.name === name);
    setF({ ...f, customer_name: name, customer_id: match ? match.id : undefined, address: match && !f.address ? match.address || "" : f.address });
  }

  function toggleCrew(id) {
    setF({ ...f, crew_ids: f.crew_ids.includes(id) ? f.crew_ids.filter((x) => x !== id) : [...f.crew_ids, id] });
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const row = { ...f, customer_name: f.customer_name.trim(), start_time: f.start_time || null };
    if (!row.scheduled_on) {
      row.scheduled_on = null;
      if (row.status === "scheduled" || row.status === "in_progress") row.status = "unscheduled";
    } else if (row.status === "unscheduled" || row.status === "approved") {
      row.status = "scheduled";
    }
    if (!row.customer_id) delete row.customer_id;
    const problem = await onSave(row);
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
        <h2>Add job</h2>
        <label className="field">
          <span>Customer</span>
          <input list="customer-names" value={f.customer_name} onChange={pickCustomer} required autoFocus />
          <datalist id="customer-names">{customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
        </label>
        <DoNotServiceWarning client={customers.find((c) => c.id === f.customer_id)} />
        <label className="field"><span>Address</span><input value={f.address} onChange={set("address")} /></label>
        <div className="form-2">
          <label className="field"><span>Date{allowUnscheduled ? " (optional)" : ""}</span><input type="date" value={f.scheduled_on || ""} onChange={set("scheduled_on")} required={!allowUnscheduled} /></label>
          <label className="field"><span>Start time</span><input type="time" value={f.start_time} onChange={set("start_time")} /></label>
        </div>
        {team.length > 0 && (
          <div className="field">
            <span>Crew</span>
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
        <button className="primary" disabled={busy || !f.customer_name.trim() || (!allowUnscheduled && !f.scheduled_on)}>
          {busy ? <Loader2 size={20} className="spin" /> : "Save job"}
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
