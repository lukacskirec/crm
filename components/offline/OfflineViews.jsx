"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CloudOff, Loader2, MapPin, Phone, Mail, KeyRound, PawPrint, Gauge, StickyNote, Clock, UserPlus, Search, ChevronRight, CalendarDays, Hammer, FileText, Repeat } from "lucide-react";
import { readPack, listOutbox, applyPending, sendOrSave, OUTBOX_EVENT, PACK_EVENT } from "@/lib/offline";
import { JOB_STATUS_BY_KEY } from "@/lib/clients";
import { syncedLabel } from "@/components/offline/OfflineManager";

const clock = (t) => { if (!t) return ""; const [h, m] = String(t).split(":").map(Number); return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const dayLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric" });
const iso = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const onDay = (j, d) => j.scheduled_on && j.scheduled_on <= d && (j.end_on || j.scheduled_on) >= d;
const money = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The saved copy, with changes still waiting on this phone shown as done. Refreshes when either changes.
export function useSavedWork(account) {
  const [state, setState] = useState({ pack: undefined, pending: [] });
  useEffect(() => {
    let live = true;
    const load = async () => {
      const [pack, pending] = await Promise.all([readPack(account), listOutbox()]);
      if (!live) return;
      setState({ pack: pack ? { ...pack, jobs: applyPending(pack.jobs, pending) } : null, pending });
    };
    load();
    window.addEventListener(OUTBOX_EVENT, load);
    window.addEventListener(PACK_EVENT, load);
    return () => { live = false; window.removeEventListener(OUTBOX_EVENT, load); window.removeEventListener(PACK_EVENT, load); };
  }, [account]);
  return state;
}

function OffHead({ title, pack }) {
  return (
    <header className="page-top off-head">
      <h1 className="grow">{title}</h1>
      <span className="off-chip"><CloudOff size={14} /> {pack ? syncedLabel(pack.savedAt) : "Offline"}</span>
    </header>
  );
}
const NoCopy = () => (
  <section className="panel off-empty">
    <CloudOff size={28} />
    <h2>Nothing saved on this phone yet</h2>
    <p className="muted small">Open Crewly once with signal and this week&rsquo;s jobs and clients are saved here for when you&rsquo;re offline.</p>
  </section>
);

// Pages that can't work without signal (texts, payments, reports, settings, imports…)
export function NeedsSignal({ title }) {
  return (
    <div className="page">
      <header className="page-top"><h1>{title || "Needs signal"}</h1></header>
      <section className="panel off-empty">
        <CloudOff size={30} />
        <h2>This page needs signal</h2>
        <p className="muted small">It opens by itself as soon as you&rsquo;re back in signal. Your jobs, clients and time clock work offline:</p>
        <div className="off-links">
          <Link href="/today" className="ghost-sm"><Clock size={15} /> Today</Link>
          <Link href="/schedule" className="ghost-sm"><CalendarDays size={15} /> This week</Link>
          <Link href="/customers" className="ghost-sm"><UserPlus size={15} /> Clients</Link>
        </div>
      </section>
    </div>
  );
}

// This week's jobs from the saved copy (Schedule / Jobs with no signal)
export function OfflineSchedule({ account }) {
  const { pack } = useSavedWork(account);
  const days = useMemo(() => {
    if (!pack) return [];
    const out = [];
    for (let i = -1; i <= 7; i++) {
      const d = iso(new Date(Date.now() + i * 86400000));
      const js = pack.jobs.filter((j) => onDay(j, d)).sort((a, b) => String(a.start_time || "99").localeCompare(String(b.start_time || "99")));
      if (js.length) out.push({ d, js });
    }
    return out;
  }, [pack]);
  if (pack === undefined) return <div className="auth"><Loader2 className="spin" /></div>;
  const today = iso(new Date());
  return (
    <div className="page">
      <OffHead title="This week" pack={pack} />
      {!pack ? <NoCopy /> : days.length === 0 ? <section className="panel"><p className="muted">No jobs from yesterday to next week.</p></section> : days.map(({ d, js }) => (
        <section key={d} className="panel off-day">
          <h2 className="card-label">{d === today ? "Today" : dayLabel(d)}</h2>
          <ul className="off-jobs">
            {js.map((j) => {
              const st = JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled;
              return (
                <li key={j.id}>
                  <Link href={`/jobs/${j.id}`} className="off-job">
                    <span className="off-time">{j.start_time ? clock(j.start_time) : "Anytime"}</span>
                    <span className="grow"><b>{j.customer_name || "Job"}</b><small>{[j.service, j.address].filter(Boolean).join(" · ")}</small></span>
                    {j.pending ? <Clock size={15} className="off-pend" aria-label="Waiting to sync" /> : null}
                    <span className="qpill" style={{ "--h": st.hue }}>{st.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

// Clients saved on this phone, and "Add a client" that sends when there's signal
export function OfflineClients({ account }) {
  const { pack, pending } = useSavedWork(account);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const canAdd = account && account.profile && ["owner", "manager", "rep"].includes(account.profile.role);
  const waitingNew = (pending || []).filter((i) => i.type === "client" && i.status !== "failed");
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return ((pack && pack.customers) || []).filter((c) => !t || [c.name, c.address, c.phone, c.email].join(" ").toLowerCase().includes(t))
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [pack, q]);
  if (pack === undefined) return <div className="auth"><Loader2 className="spin" /></div>;
  return (
    <div className="page">
      <OffHead title="Clients" pack={pack} />
      <p className="muted small off-note"><CloudOff size={13} /> With no signal you can see the clients on this week&rsquo;s jobs. Everyone else shows up when you&rsquo;re back in signal.</p>
      {canAdd && (adding ? <AddClient account={account} onDone={() => setAdding(false)} /> : (
        <button className="primary slim off-add" onClick={() => setAdding(true)}><UserPlus size={17} /> Add a client</button>
      ))}
      {waitingNew.length > 0 && (
        <section className="panel">
          <h2 className="card-label">Waiting to sync</h2>
          <ul className="off-jobs">{waitingNew.map((i) => <li key={i.id}><span className="off-job"><Clock size={15} className="off-pend" /><span className="grow"><b>{i.payload.name}</b><small>{[i.payload.phone, i.payload.address].filter(Boolean).join(" · ")}</small></span></span></li>)}</ul>
        </section>
      )}
      {!pack ? <NoCopy /> : (
        <section className="panel">
          <label className="search-box off-search"><Search size={17} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search saved clients" /></label>
          {list.length === 0 ? <p className="muted small">No saved clients match.</p> : (
            <ul className="off-jobs">
              {list.map((c) => (
                <li key={c.id}><Link href={`/customers/${c.id}`} className="off-job"><span className="grow"><b>{c.name}</b><small>{c.address || c.phone || ""}</small></span><ChevronRight size={17} /></Link></li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

export function AddClient({ account, onDone }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim()) return setMsg("Add a name.");
    setBusy(true);
    const r = await sendOrSave(account, "client", { ...f, name: f.name.trim() });
    setBusy(false);
    if (!r.ok) return setMsg(r.error);
    onDone(r);
  }
  return (
    <form className="panel off-form" onSubmit={submit}>
      <h2 className="card-label">New client</h2>
      <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} autoFocus maxLength={200} /></label>
      <label className="field"><span>Phone</span><input value={f.phone} onChange={set("phone")} inputMode="tel" maxLength={40} /></label>
      <label className="field"><span>Email</span><input value={f.email} onChange={set("email")} inputMode="email" maxLength={200} /></label>
      <label className="field"><span>Address</span><input value={f.address} onChange={set("address")} maxLength={300} /></label>
      <label className="field"><span>Notes</span><textarea value={f.notes} onChange={set("notes")} rows={3} maxLength={2000} /></label>
      {msg && <p className="auth-msg">{msg}</p>}
      <div className="row-actions">
        <button className="primary slim" disabled={busy}>{busy ? <Loader2 size={17} className="spin" /> : <UserPlus size={17} />} Save client</button>
        <button type="button" className="ghost-sm" onClick={() => onDone(null)}>Cancel</button>
      </div>
      <p className="muted small">Saved on this phone. It&rsquo;s added to Crewly, with a card in the lead pipeline, as soon as there&rsquo;s signal.</p>
    </form>
  );
}

// One client from the saved copy
export function OfflineClient({ account, id }) {
  const { pack } = useSavedWork(account);
  if (pack === undefined) return <div className="auth"><Loader2 className="spin" /></div>;
  const c = pack && pack.customers.find((x) => x.id === id);
  if (!c) return (
    <div className="page">
      <OffHead title="Client" pack={pack} />
      <section className="panel off-empty"><CloudOff size={28} /><h2>This client isn&rsquo;t saved on this phone</h2><p className="muted small">Only clients on this week&rsquo;s jobs are saved for offline. It opens as soon as you&rsquo;re back in signal.</p><Link href="/customers" className="ghost-sm">Saved clients</Link></section>
    </div>
  );
  const crew = account.profile && account.profile.role === "crew";
  const perms = { contact: true, phone: true, ...(pack.crewPerms || {}) };
  const props = pack.properties.filter((p) => p.customer_id === id);
  const jobs = pack.jobs.filter((j) => j.customer_id === id).sort((a, b) => String(a.scheduled_on).localeCompare(String(b.scheduled_on)));
  const quotes = pack.quotes.filter((q) => q.customer_id === id);
  const plans = pack.plans.filter((p) => p.customer_id === id);
  const showPhone = !crew || (perms.contact && perms.phone);
  return (
    <div className="page">
      <OffHead title={c.name} pack={pack} />
      <section className="panel">
        {c.address && <div className="crow-info"><MapPin size={17} /><span className="k">Address</span><a className="v" href={`https://maps.google.com/?q=${encodeURIComponent(c.address)}`} target="_blank" rel="noreferrer">{c.address}</a></div>}
        {c.phone && (!crew || perms.contact) && <div className="crow-info"><Phone size={17} /><span className="k">Phone</span><a className="v" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{showPhone ? c.phone : "Call client"}</a></div>}
        {c.email && !crew && <div className="crow-info"><Mail size={17} /><span className="k">Email</span><span className="v">{c.email}</span></div>}
        {c.notes && <p className="muted small" style={{ whiteSpace: "pre-wrap" }}><StickyNote size={13} /> {c.notes}</p>}
        <p className="muted small off-note"><CloudOff size={13} /> Editing, texting and invoices open when you&rsquo;re back in signal.</p>
      </section>
      {props.map((p) => (
        <section key={p.id} className="panel">
          <h2 className="card-label">{p.label || "Property"}</h2>
          {p.address && p.address !== c.address && <p className="small"><MapPin size={13} /> {p.address}</p>}
          {p.access_notes && <p className="small"><KeyRound size={13} /> {p.access_notes}</p>}
          {p.pets && <p className="small"><PawPrint size={13} /> {p.pets}</p>}
          {p.controller_location && <p className="small"><Gauge size={13} /> Controller: {p.controller_location}</p>}
          {p.has_irrigation && <p className="small">{p.irrigation_zones ? `${p.irrigation_zones} zones` : "Has irrigation"}</p>}
          {p.notes && <p className="muted small" style={{ whiteSpace: "pre-wrap" }}>{p.notes}</p>}
        </section>
      ))}
      {jobs.length > 0 && (
        <section className="panel">
          <h2 className="card-label"><Hammer size={14} /> Jobs this week</h2>
          <ul className="off-jobs">
            {jobs.map((j) => <li key={j.id}><Link href={`/jobs/${j.id}`} className="off-job"><span className="grow"><b>{j.service || "Job"}</b><small>{dayLabel(j.scheduled_on)}{j.start_time ? ` · ${clock(j.start_time)}` : ""}</small></span><span className="qpill" style={{ "--h": (JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled).hue }}>{(JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled).label}</span></Link></li>)}
          </ul>
        </section>
      )}
      {!crew && quotes.length > 0 && (
        <section className="panel">
          <h2 className="card-label"><FileText size={14} /> Open quotes</h2>
          <ul className="off-jobs">{quotes.map((q) => <li key={q.id}><span className="off-job"><span className="grow"><b>{q.title || `Quote${q.number ? ` #${q.number}` : ""}`}</b><small>{q.status === "sent" ? "Sent" : "Draft"}</small></span>{q.total != null && <b>{money(q.total)}</b>}</span></li>)}</ul>
        </section>
      )}
      {!crew && plans.length > 0 && (
        <section className="panel">
          <h2 className="card-label"><Repeat size={14} /> Service plans</h2>
          <ul className="off-jobs">{plans.map((p) => <li key={p.id}><span className="off-job"><span className="grow"><b>{p.name || p.title || p.service || "Plan"}</b><small>{p.status || ""}</small></span></span></li>)}</ul>
        </section>
      )}
    </div>
  );
}
