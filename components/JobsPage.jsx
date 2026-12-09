"use client";

import HubTabs from "@/components/HubTabs";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Plus, MapPin, Users, CalendarClock, Receipt, Check, Clock, RotateCcw, Phone, TrendingUp, MoreHorizontal, X, ExternalLink, ListChecks, User, Send, SkipForward } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { SearchBar, FilterChips, StatusPill } from "@/components/ListTools";
import { JobForm, RescheduleSheet, formatJobDay, formatJobTime } from "@/components/SchedulePage";
import { JOB_STATUSES, JOB_STATUS_BY_KEY, ACTIVE_JOB, matches, canSeePrices, canManageMoney } from "@/lib/clients";
import { rebookList } from "@/lib/timeline";
import { loadRebookPlans, act as followupAct } from "@/lib/followups";
import { money } from "@/lib/quoteMath";
import { setupMsg } from "@/lib/dbUpdates";

// "Today" · "Tomorrow" · "Tue, Apr 6" — short enough for a phone card line
function shortDay(iso) {
  const f = formatJobDay(iso);
  if (/^(Today|Tomorrow) · /.test(f)) return f.split(" · ")[0];
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

const FILTERS = [...JOB_STATUSES.map(({ key, label }) => ({ key, label })), { key: "rebook", label: "Rebook" }];

// A new unscheduled job copied from an old one ("Book again").
function copyJob(src) {
  const day = new Date(src.scheduled_on ? `${src.scheduled_on}T12:00:00` : src.completed_at || src.created_at)
    .toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return {
    customer_name: src.customer_name || "", customer_id: src.customer_id || undefined, address: src.address || "",
    service: src.service || "", price: src.price ?? null, items: src.items || [], property_id: src.property_id || null,
    crew_ids: [], start_time: "", scheduled_on: "", status: "unscheduled",
    notes: `Copied from ${src.service || "job"} on ${day}`,
  };
}

export default function JobsPage() {
  const account = useAccount();
  const router = useRouter();
  const params = useSearchParams();
  const [jobs, setJobs] = useState(null);
  const [team, setTeam] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [filter, setFilter] = useState(null);
  const [term, setTerm] = useState("");
  const [adding, setAdding] = useState(null); // null | initial values
  const [rescheduling, setRescheduling] = useState(null);
  const [menu, setMenu] = useState(null); // phone: the ⋯ actions sheet — { job } or { rebook }
  const [rbPlans, setRbPlans] = useState({}); // automatic "time to book again" texts, by job
  const [statusOpen, setStatusOpen] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [msg, setMsg] = useState("");
  const handledUrl = useRef(null); // act on ?new / ?open only once per address

  const cloud = account && account.mode === "cloud";
  const canWrite = canWriteWork(account);
  const prices = canSeePrices(account);
  const me = cloud ? account.user.id : null;

  async function load() {
    if (!cloud) {
      setJobs(localList("jobs"));
      setCustomers(localList("customers"));
      return;
    }
    const [j, t, c] = await Promise.all([
      supabase.from("jobs").select("*").order("scheduled_on", { ascending: true, nullsFirst: true }).order("start_time", { nullsFirst: true }),
      supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name"),
      supabase.from("customers").select("*").order("name"),
    ]);
    if (j.error) setMsg("Jobs aren't set up in the database yet. Run the SQL files in supabase/.");
    setJobs(j.data || []);
    setTeam(t.data || []);
    setCustomers(c.data || []);
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  // /jobs?new=1&customer=<id> opens the form for that client; /jobs?open=<id> highlights a job
  useEffect(() => {
    if (!jobs) return;
    const key = params.toString();
    if (handledUrl.current === key) return;
    handledUrl.current = key;
    const open = params.get("open");
    if (open) {
      setOpenId(open);
      const j = jobs.find((x) => x.id === open);
      if (j && filter === null) setFilter(j.status === "cancelled" ? "scheduled" : j.status);
      setTimeout(() => document.getElementById(`job-${open}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
    }
    if (params.get("new") && canWrite) {
      const src = params.get("copy") && jobs.find((x) => x.id === params.get("copy"));
      if (src) setAdding(copyJob(src));
      else {
        const c = customers.find((x) => x.id === params.get("customer"));
        setAdding(c ? { customer_name: c.name, customer_id: c.id, address: c.address || "" } : {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, customers]);

  const byCustomer = useMemo(() => Object.fromEntries(customers.map((c) => [c.id, c])), [customers]);
  const searched = useMemo(
    () => (jobs || []).filter((j) => matches(term, j, byCustomer[j.customer_id])),
    [jobs, term, byCustomer]
  );
  const due = useMemo(
    () => rebookList(jobs || [], ACTIVE_JOB).filter((r) => matches(term, byCustomer[r.customer_id], r.job)),
    [jobs, term, byCustomer]
  );
  const countOf = (k) => (k === "rebook" ? due.length : searched.filter((j) => j.status === k).length);
  const dueIds = due.map((r) => r.job.id).join(",");
  useEffect(() => { if (dueIds) loadRebookPlans(dueIds.split(",")).then(setRbPlans); }, [dueIds]);
  async function rebookAct(plan, a) {
    const er = await followupAct(plan.id, a);
    if (!er) setRbPlans(await loadRebookPlans(due.map((r) => r.job.id)));
  }
  const planText = (p) => (!p ? "" : p.status === "sent" ? "Reminder sent" : `Reminder ${new Date(p.due_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`);
  // Start on the first tab that has something in it (Scheduled if all empty).
  const active = filter || FILTERS.find((f) => f.key !== "rebook" && countOf(f.key) > 0)?.key || "scheduled";
  const shown = searched.filter((j) => j.status === active);

  if (!account || !jobs) return <div className="auth"><Loader2 className="spin" /></div>;

  const nameOf = (id) => (team.find((t) => t.id === id) || {}).full_name || "Teammate";

  async function add(form) {
    if (!cloud) {
      localInsert("jobs", form);
    } else {
      const { error } = await supabase.from("jobs").insert({ ...form, company_id: account.company.id, created_by: me });
      if (error) return /status|scheduled_on/.test(error.message) ? setupMsg("011") : error.message;
    }
    setAdding(null);
    router.replace("/jobs");
    await load();
    return null;
  }

  async function update(job, patch) {
    setMsg("");
    setJobs((all) => all.map((x) => (x.id === job.id ? { ...x, ...patch } : x)));
    if (!cloud) return localUpdate("jobs", job.id, patch);
    if (!canWrite) {
      if (patch.status !== "done") return;
      const { error } = await supabase.rpc("mark_job_done", { p_job: job.id });
      if (error) setMsg(error.message);
      return load();
    }
    const { error } = await supabase.from("jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", job.id);
    if (error) {
      setMsg(/check constraint|status/.test(error.message) ? setupMsg("011") : error.message);
      load();
    }
  }

  async function reschedule(job, date, time) {
    const patch = { scheduled_on: date, start_time: time || null };
    if (["approved", "unscheduled"].includes(job.status)) patch.status = "scheduled";
    await update(job, patch);
    setRescheduling(null);
    return null;
  }

  async function removeJob(job) {
    if (!cloud) localDelete("jobs", job.id);
    else {
      const { error } = await supabase.from("jobs").delete().eq("id", job.id);
      if (error) return error.message;
    }
    setRescheduling(null);
    load();
    return null;
  }

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Jobs</h1>
        {canWrite && <button className="dash-add" onClick={() => setAdding({})}><Plus size={16} /> Add job</button>}
      </header>
      <HubTabs />
      {msg && <p className="auth-msg">{msg}</p>}

      <SearchBar value={term} onChange={setTerm} />
      <FilterChips filters={FILTERS} value={active} onChange={setFilter} count={countOf} />

      {active === "rebook" ? (
        <section className="panel">
          {due.length === 0 ? (
            <div className="empty-state">
              <b>Nobody due to rebook</b>
              <p className="muted small">Clients show up here 10–14 months after their last completed job, so you can book their yearly start-up or blow-out.</p>
            </div>
          ) : (
            <ul className="job-list">
              {due.map((r) => {
                const c = byCustomer[r.customer_id];
                const doneAt = new Date(r.job.completed_at || r.job.updated_at || r.job.created_at);
                return (
                  <li key={r.customer_id} className="job">
                    <div className="jm" role="link" tabIndex={0} onClick={() => c && router.push(`/customers/${c.id}`)}>
                      <div className="jm-1"><b className="jm-name">{c ? c.name : r.job.customer_name || "Client"}</b><span className="qpill" style={{ "--h": "38" }}>{r.months} mo ago</span>{rbPlans[r.job.id] && <span className="qpill" style={{ "--h": "262" }}>{planText(rbPlans[r.job.id])}</span>}</div>
                      <div className="jm-2">
                        <span className="jm-when">{r.job.service || "Last job"} · done {doneAt.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
                        {canWrite && <button type="button" className="jm-more" onClick={(e) => { e.stopPropagation(); setMenu({ rebook: r, client: c }); }} aria-label="Actions"><MoreHorizontal size={20} /></button>}
                      </div>
                      {(c ? c.address || r.job.address : r.job.address) && (() => { const a = c ? c.address || r.job.address : r.job.address; return <a className="jm-3" href={`https://maps.google.com/?q=${encodeURIComponent(a)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><MapPin size={12} /> <span>{a}</span></a>; })()}
                      {prices && r.job.price != null && <div className="jm-4"><span className="job-price">{money(r.job.price)}</span></div>}
                    </div>
                    <div className="grow">
                      {c ? <Link href={`/customers/${c.id}`} className="job-client">{c.name}</Link> : <b>{r.job.customer_name || "Client"}</b>}
                      <span className="muted small">{r.job.service || "Last job"} · done {doneAt.toLocaleDateString(undefined, { month: "short", year: "numeric" })} ({r.months} months ago)</span>
                      {(c ? c.address : r.job.address) && <span className="muted small"><MapPin size={12} /> {c ? c.address || r.job.address : r.job.address}</span>}
                      {prices && r.job.price != null && <span className="job-price">{money(r.job.price)}</span>}
                      {canWrite && (
                        <div className="job-actions">
                          <button className="primary-sm" onClick={() => setAdding(copyJob(r.job))}><RotateCcw size={15} /> Book again</button>
                          {c && c.phone && <a className="ghost slim" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}><Phone size={15} /> Call</a>}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
      <section className="panel">
        {shown.length === 0 ? (
          <div className="empty-state">
            <b>No {JOB_STATUS_BY_KEY[active].label.toLowerCase()} jobs</b>
            <p className="muted small">
              {active === "approved" ? "Jobs show up here when a quote is approved and you tap “Create job”." : term ? `Nothing matches “${term}”.` : "Nothing here right now."}
            </p>
          </div>
        ) : (
          <ul className="job-list">
            {shown.map((j) => {
              const st = JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled;
              const mine = me && (j.crew_ids || []).includes(me);
              const c = byCustomer[j.customer_id];
              return (
                <li key={j.id} id={`job-${j.id}`} className={`job st-${j.status} ${openId === j.id ? "focus" : ""}`}>
                  {/* phone: compact 3-line card (CSS shows this under 700px and the row below on wider screens) */}
                  <div className="jm" role="link" tabIndex={0} onClick={() => router.push(`/jobs/${j.id}`)} onKeyDown={(e) => { if (e.key === "Enter") router.push(`/jobs/${j.id}`); }}>
                    <div className="jm-1"><b className="jm-name">{j.customer_name || (c && c.name) || "Job"}</b><StatusPill label={st.label} hue={st.hue} /></div>
                    <div className="jm-2">
                      <span className="jm-when">{[j.scheduled_on ? `${shortDay(j.scheduled_on)}${j.start_time ? ` · ${formatJobTime(j.start_time)}` : ""}` : "No date", j.service].filter(Boolean).join(" · ")}</span>
                      <button type="button" className="jm-more" onClick={(e) => { e.stopPropagation(); setStatusOpen(false); setMenu({ job: j }); }} aria-label={`Actions for ${j.customer_name || "job"}`}><MoreHorizontal size={20} /></button>
                    </div>
                    {j.address && <a className="jm-3" href={`https://maps.google.com/?q=${encodeURIComponent(j.address)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><MapPin size={12} /> <span>{j.address}</span></a>}
                    {((j.crew_ids || []).length > 0 || (prices && j.price != null)) && (
                      <div className="jm-4">
                        {(j.crew_ids || []).length > 0 && <span className="jm-crew"><Users size={12} /> {j.crew_ids.map(nameOf).join(", ")}</span>}
                        {prices && j.price != null && <span className="job-price">{(j.crew_ids || []).length > 0 ? "· " : ""}{money(j.price)}</span>}
                      </div>
                    )}
                  </div>
                  <div className="job-time">
                    {j.scheduled_on ? <><Clock size={14} /> {formatJobDay(j.scheduled_on).replace(/^(Today|Tomorrow) · .*/, "$1")}</> : <span className="muted">No date</span>}
                    {j.scheduled_on && <small>{formatJobTime(j.start_time)}</small>}
                  </div>
                  <div className="grow">
                    <Link href={`/jobs/${j.id}`} className="job-client">{j.customer_name || (c && c.name) || "Job"}</Link>
                    {j.service && <span className="muted small">{j.service}</span>}
                    {j.address && <span className="muted small"><MapPin size={12} /> {j.address}</span>}
                    {(j.crew_ids || []).length > 0 && <span className="muted small"><Users size={12} /> {j.crew_ids.map(nameOf).join(", ")}</span>}
                    {prices && j.price != null && <span className="job-price">{money(j.price)}</span>}
                    <div className="job-actions">
                      {canWrite && (
                        <button className="ghost slim" onClick={() => setRescheduling(j)}>
                          <CalendarClock size={15} /> {j.scheduled_on ? "Reschedule" : "Schedule"}
                        </button>
                      )}
                      {canManageMoney(account) && cloud && (
                        <Link className="ghost slim" href={`/jobs/${j.id}#profit`}><TrendingUp size={15} /> Profit</Link>
                      )}
                      {j.status === "done" && canManageMoney(account) && cloud && (
                        <Link className="ghost slim" href={`/invoices/new?job=${j.id}`}><Receipt size={15} /> Create invoice</Link>
                      )}
                      {!canWrite && mine && j.status !== "done" && (
                        <button className="ghost slim" onClick={() => update(j, { status: "done" })}><Check size={15} /> Mark completed</button>
                      )}
                    </div>
                  </div>
                  {canWrite ? (
                    <select className="job-status" value={j.status} onChange={(e) => update(j, { status: e.target.value })} aria-label="Job status">
                      {[...JOB_STATUSES, JOB_STATUS_BY_KEY.cancelled].map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  ) : (
                    <StatusPill label={st.label} hue={st.hue} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {adding && (
        <JobForm
          team={cloud ? team : []}
          customers={customers}
          initial={{ status: "unscheduled", ...adding }}
          allowUnscheduled
          onClose={() => { setAdding(null); router.replace("/jobs"); }}
          onSave={add}
        />
      )}
      {menu && (
        <div className="dash-overlay" onClick={() => setMenu(null)}>
          <div className="dash-sheet glass jm-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Job actions">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setMenu(null)} aria-label="Close"><X size={22} /></button>
            {menu.job ? (() => {
              const j = menu.job;
              const st = JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled;
              const mine = me && (j.crew_ids || []).includes(me);
              return (
                <>
                  <h2 className="jm-sheet-t">{j.customer_name || "Job"}</h2>
                  <p className="muted small">{[j.scheduled_on ? `${shortDay(j.scheduled_on)}${j.start_time ? ` · ${formatJobTime(j.start_time)}` : ""}` : "No date", j.service].filter(Boolean).join(" · ")}</p>
                  <div className="jm-acts">
                    {canWrite && <button onClick={() => { setMenu(null); setRescheduling(j); }}><CalendarClock size={19} /> {j.scheduled_on ? "Reschedule" : "Schedule"}</button>}
                    {canWrite && <button onClick={() => setStatusOpen(!statusOpen)} aria-expanded={statusOpen}><ListChecks size={19} /> <span className="grow">Change status</span><StatusPill label={st.label} hue={st.hue} /></button>}
                    {canWrite && statusOpen && (
                      <div className="jm-statuses">
                        {[...JOB_STATUSES, JOB_STATUS_BY_KEY.cancelled].map((x) => (
                          <button key={x.key} className={x.key === j.status ? "on" : ""} onClick={() => { update(j, { status: x.key }); setMenu(null); }}>
                            {x.key === j.status && <Check size={15} />} {x.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {canManageMoney(account) && cloud && <Link href={`/jobs/${j.id}#profit`} onClick={() => setMenu(null)}><TrendingUp size={19} /> Profit</Link>}
                    {j.status === "done" && canManageMoney(account) && cloud && <Link href={`/invoices/new?job=${j.id}`} onClick={() => setMenu(null)}><Receipt size={19} /> Create invoice</Link>}
                    {!canWrite && mine && j.status !== "done" && <button onClick={() => { update(j, { status: "done" }); setMenu(null); }}><Check size={19} /> Mark completed</button>}
                    <Link href={`/jobs/${j.id}`} onClick={() => setMenu(null)}><ExternalLink size={19} /> Open job</Link>
                  </div>
                </>
              );
            })() : (
              <>
                <h2 className="jm-sheet-t">{menu.client ? menu.client.name : menu.rebook.job.customer_name || "Client"}</h2>
                <p className="muted small">{menu.rebook.job.service || "Last job"} · {menu.rebook.months} months ago</p>
                <div className="jm-acts">
                  <button onClick={() => { setMenu(null); setAdding(copyJob(menu.rebook.job)); }}><RotateCcw size={19} /> Book again</button>
                  {rbPlans[menu.rebook.job.id] && ["planned", "manual"].includes(rbPlans[menu.rebook.job.id].status) && <>
                    <button onClick={() => { rebookAct(rbPlans[menu.rebook.job.id], "send_now"); setMenu(null); }}><Send size={19} /> Send the reminder now</button>
                    <button onClick={() => { rebookAct(rbPlans[menu.rebook.job.id], "skip"); setMenu(null); }}><SkipForward size={19} /> Skip this time</button>
                  </>}
                  {menu.client && menu.client.phone && <a href={`tel:${menu.client.phone.replace(/[^\d+]/g, "")}`}><Phone size={19} /> Call {menu.client.phone}</a>}
                  {menu.client && <Link href={`/customers/${menu.client.id}`} onClick={() => setMenu(null)}><User size={19} /> Open client</Link>}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {rescheduling && (
        <RescheduleSheet job={rescheduling} onClose={() => setRescheduling(null)} onSave={reschedule} onDelete={removeJob} />
      )}
    </div>
  );
}
