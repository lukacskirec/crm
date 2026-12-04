"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Repeat, X, Trash2, Pause, Play, Check, Shapes, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager } from "@/components/AppShell";
import { moneyIn } from "@/lib/quoteMath";
import { loadServices } from "@/lib/quoteBuilder";
import { loadPlans, savePlan, deletePlan, stopFutureVisits, generateVisits, REPEATS, BILLING } from "@/lib/servicePlans";
import { loadPresets, describeRepeat, presetToPlan } from "@/lib/planPresets";
import { offeredServices } from "@/lib/plans";
import PlanTypes from "@/components/PlanTypes";

const money = (n) => moneyIn(n, "CAD");
const today = () => new Date().toISOString().slice(0, 10);
const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "");
const ordinal = (n) => { const v = n % 100; return n + (v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"); };
const weekday = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long" });

// Recurring work (weekly mowing, monthly fertilizer…): visits land on the calendar by themselves.
export default function PlansPage() {
  const account = useAccount();
  const manager = isManager(account);
  const cloud = account && account.mode === "cloud";
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState(null);
  const [clients, setClients] = useState([]);
  const [team, setTeam] = useState([]);
  const [services, setServices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [presets, setPresets] = useState([]);
  const [types, setTypes] = useState(false);

  async function load(gen = false) {
    if (gen && manager) { const g = await generateVisits(); if (g.error) setErr(g.error); else if (g.added) setMsg(`Added ${g.added} upcoming visit${g.added === 1 ? "" : "s"} to the calendar.`); }
    const r = await loadPlans();
    if (r.error) setErr(r.error);
    setRows(r.rows);
  }
  useEffect(() => {
    if (!cloud) return;
    load(true);
    supabase.from("customers").select("id, name, address").order("name").limit(3000).then(({ data }) => setClients(data || []));
    supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name").then(({ data }) => setTeam(data || []));
    loadServices(account).then(setServices);
    loadPresets(account).then((r) => setPresets(r.list));
    // from a finished job: /plans?customer=…&service=…&preset=…
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("customer")) {
      loadPresets(account).then((r) => {
        const pre = r.list.find((x) => x.id === sp.get("preset"));
        setForm({ ...blank(), ...(pre ? presetToPlan(pre) : { service: sp.get("service") || "" }), customer_id: sp.get("customer") });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud]);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><h1>Maintenance plans</h1><p className="auth-msg">Sign in to set up plans.</p></div>;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const er = await savePlan(account, form);
    if (er) { setBusy(false); return setErr(er); }
    setForm(null);
    setErr("");
    await load(true);
    setBusy(false);
  }
  const blank = () => ({ customer_id: "", name: "", service: "", price: "", every_weeks: 1, repeat_unit: "week", repeat_every: 1, windows: [], start_time: "", crew_ids: [], starts_on: today(), ends_on: "", billing: "per_visit", items: [], active: true, notes: "" });
  // plan types for the services this company offers (or the one picked on the form)
  const offered = offeredServices(account).map((x) => x.key);
  const typesFor = (svc) => presets.filter((p) => (svc ? p.service === svc : offered.includes(p.service) || !p.service));
  const repeatKey = (f) => `${f.repeat_unit || "week"}:${(f.repeat_unit || "week") === "week" ? f.every_weeks || 1 : f.repeat_every || 1}`;

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Maintenance plans</h1>
        {manager && <button className="ghost-sm" onClick={() => setTypes(true)}><Shapes size={15} /> Plan types</button>}
        {manager && <button className="dash-add" onClick={() => setForm(blank())}><Plus size={16} /> New plan</button>}
      </header>
      <p className="muted small">Weekly mowing, monthly fertilizer, seasonal care. Each plan puts its visits on the calendar three weeks ahead, by itself. Clients aren&rsquo;t texted &ldquo;booked&rdquo; for every regular visit.</p>
      {err && <p className="auth-msg">{err}</p>}
      {msg && <p className="auth-msg ok">{msg}</p>}

      {!rows ? <div className="center-pad"><Loader2 className="spin" /></div> : rows.length === 0 ? (
        <section className="panel empty-big"><Repeat size={30} /><p>No plans yet.</p>{manager && <button className="primary-sm" onClick={() => setForm(blank())}><Plus size={15} /> Set one up</button>}</section>
      ) : (
        <ul className="jp-list panel">
          {rows.map((p) => (
            <li key={p.id} className={p.active ? "" : "pl-off"}>
              <Repeat size={15} />
              <button className="grow pl-main" onClick={() => manager && setForm({ ...p, price: String(p.price), start_time: p.start_time ? p.start_time.slice(0, 5) : "", ends_on: p.ends_on || "" })}>
                <b>{(p.customers && p.customers.name) || "Client"} · {p.name}</b>
                <small className="muted">{describeRepeat(p)}{(p.repeat_unit || "week") === "week" ? ` on ${weekday(p.starts_on)}s` : ""} · {nice(p.starts_on)}{p.ends_on ? ` → ${nice(p.ends_on)}` : ""} · {money(p.price)} {p.billing === "monthly" ? "a month" : "a visit"}{p.active ? "" : " · paused"}</small>
              </button>
              {manager && (
                <button className="icon-plain" aria-label={p.active ? "Pause plan" : "Resume plan"} onClick={async () => {
                  const er = await savePlan(account, { ...p, active: !p.active });
                  if (er) return setErr(er);
                  if (p.active) await stopFutureVisits(p.id);
                  load(true);
                }}>{p.active ? <Pause size={15} /> : <Play size={15} />}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Plan visits show on the <Link className="link" href="/calendar">calendar</Link>. Draft invoices appear in Invoices for you to check and send.</p>

      {types && <PlanTypes account={account} services={services} offered={offered} onClose={(list) => { setTypes(false); if (list) setPresets(list); }} />}

      {form && (
        <div className="dash-overlay" onClick={() => setForm(null)}>
          <form className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Maintenance plan">
            <div className="grab" />
            <button type="button" className="icon-plain sheet-x" onClick={() => setForm(null)} aria-label="Close"><X size={22} /></button>
            <h2>{form.id ? "Edit plan" : "New plan"}</h2>
            <div className="pl-scroll">
              <label className="field"><span>Client</span>
                <select className="qb-select" value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} required>
                  <option value="">Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.address ? ` · ${c.address}` : ""}</option>)}
                </select></label>
              <div className="form-2">
                <label className="field"><span>Plan name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Weekly mowing" required maxLength={80} /></label>
                <label className="field"><span>Service</span>
                  <select className="qb-select" value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })}><option value="">—</option>{services.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
              </div>
              {!form.id && typesFor(form.service).length > 0 && (
                <div className="field"><span><Sparkles size={13} /> Start from a plan type</span>
                  <div className="pl-types">
                    {typesFor(form.service).map((p) => (
                      <button type="button" key={p.id} onClick={() => setForm({ ...form, ...presetToPlan(p), customer_id: form.customer_id, crew_ids: form.crew_ids })}>
                        <b>{p.name}</b><small>{describeRepeat(p)}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="form-2">
                <label className="field"><span>How often</span>
                  <select className="qb-select" value={repeatKey(form)} onChange={(e) => {
                    const [u, n] = e.target.value.split(":");
                    setForm({ ...form, repeat_unit: u, every_weeks: u === "week" ? Number(n) : 1, repeat_every: u === "week" ? 1 : Number(n), windows: u === "year" && !(form.windows || []).length ? [{ label: "", from: "", to: "" }] : form.windows });
                  }}>{REPEATS.map(([u, n, l]) => <option key={`${u}:${n}`} value={`${u}:${n}`}>{l}</option>)}</select></label>
                <label className="field"><span>Start time (optional)</span><input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></label>
              </div>
              <div className="form-2">
                <label className="field"><span>First visit</span><input type="date" value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })} required /></label>
                <label className="field"><span>Season ends (optional)</span><input type="date" value={form.ends_on} min={form.starts_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })} /></label>
              </div>
              {form.repeat_unit === "year" ? (
                <div className="field"><span>Season windows <em className="opt">a visit lands in To book on the calendar when each one opens</em></span>
                  {(form.windows || []).map((w, i) => (
                    <div key={i} className="pl-win">
                      <input value={w.label} onChange={(e) => setForm({ ...form, windows: form.windows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} placeholder="e.g. Fall" aria-label="Window name" />
                      <input type="date" value={w.from ? `2026-${w.from}` : ""} onChange={(e) => setForm({ ...form, windows: form.windows.map((x, j) => (j === i ? { ...x, from: e.target.value.slice(5) } : x)) })} aria-label="From" />
                      <input type="date" value={w.to ? `2026-${w.to}` : ""} onChange={(e) => setForm({ ...form, windows: form.windows.map((x, j) => (j === i ? { ...x, to: e.target.value.slice(5) } : x)) })} aria-label="To" />
                      <button type="button" className="icon-plain" onClick={() => setForm({ ...form, windows: form.windows.filter((_, j) => j !== i) })} aria-label="Remove window"><X size={15} /></button>
                    </div>
                  ))}
                  <button type="button" className="add-more" onClick={() => setForm({ ...form, windows: [...(form.windows || []), { label: "", from: "", to: "" }] })}><Plus size={15} /> Add a window</button>
                  <small className="muted">Only the month and day are used; the year is ignored.</small>
                </div>
              ) : form.starts_on && <p className="muted small">{form.repeat_unit === "month" ? `Visits on the ${ordinal(new Date(`${form.starts_on}T12:00:00`).getDate())} of the month.` : `Visits on ${weekday(form.starts_on)}s.`}</p>}
              <div className="form-2">
                <label className="field"><span>Price before HST ({form.billing === "monthly" ? "per month" : "per visit"})</span><input type="number" inputMode="decimal" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
                <label className="field"><span>Invoices</span>
                  <select className="qb-select" value={form.billing} onChange={(e) => setForm({ ...form, billing: e.target.value })}>{BILLING.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              </div>
              <div className="field"><span>Crew</span>
                <div className="lead-chips">{team.map((t) => <button type="button" key={t.id} className={form.crew_ids.includes(t.id) ? "on" : ""} onClick={() => setForm({ ...form, crew_ids: form.crew_ids.includes(t.id) ? form.crew_ids.filter((x) => x !== t.id) : [...form.crew_ids, t.id] })}>{t.full_name || "Teammate"}</button>)}</div>
              </div>
              <div className="field"><span>Each visit includes (optional, shows on the job and per-visit invoices)</span>
                {(form.items || []).map((it, i) => (
                  <div key={i} className="pl-item">
                    <input value={it.description} onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} placeholder="e.g. Mow, trim, blow" />
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={it.price} onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)) })} placeholder="$" aria-label="Price" />
                    <button type="button" className="icon-plain" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })} aria-label="Remove"><X size={15} /></button>
                  </div>
                ))}
                <button type="button" className="add-more" onClick={() => setForm({ ...form, items: [...(form.items || []), { description: "", qty: 1, unit: "visit", price: "" }] })}><Plus size={15} /> Add a line</button>
              </div>
            </div>
            <button className="abtn" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <><Check size={18} /> {form.id ? "Save plan" : "Start plan"}</>}</button>
            {form.id && (
              <button type="button" className="ghost-sm danger" style={{ marginTop: 8 }} onClick={async () => {
                if (!window.confirm("Delete this plan? Upcoming visits are removed; finished visits and invoices stay.")) return;
                const er = await deletePlan(form.id);
                if (er) return setErr(er);
                setForm(null);
                load();
              }}><Trash2 size={15} /> Delete plan</button>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
