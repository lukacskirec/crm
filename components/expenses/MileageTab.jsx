"use client";

import { useEffect, useState } from "react";
import { Loader2, Car, Plus, Trash2, Check, Undo2, Download, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { moneyIn } from "@/lib/quoteMath";
import { loadTrips, saveTrip, deleteTrip, markTripPaid, tripAmount } from "@/lib/mileage";
import { toCsv, downloadText } from "@/lib/financeExport";

const money = (n) => moneyIn(n, "CAD");
const today = () => new Date().toISOString().slice(0, 10);

// Mileage: everyone logs trips in their own vehicle; owners/managers see everyone's and mark them paid back.
export default function MileageTab({ account }) {
  const manager = isManager(account);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [form, setForm] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await loadTrips({ mine: !manager }, account);
    setErr(r.error || "");
    setRows(r.rows);
  }
  useEffect(() => {
    load();
    const since = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
    supabase.from("jobs").select("id, customer_name, service, scheduled_on").gte("scheduled_on", since).neq("status", "cancelled").order("scheduled_on", { ascending: false }).limit(200)
      .then(({ data }) => setJobs(data || []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = (rows || []).filter((t) => !who || t.user_id === who);
  const people = [...new Map((rows || []).map((t) => [t.user_id, t.worker_name || "Teammate"])).entries()];
  const owing = shown.filter((t) => !t.reimbursed_at);
  const km = shown.reduce((s, t) => s + Number(t.km), 0);
  const jobFor = (id) => jobs.find((j) => j.id === id);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const er = await saveTrip(account, form);
    setBusy(false);
    if (er) return setErr(er);
    setForm(null);
    load();
  }
  async function act(fn) { const er = await fn(); if (er) setErr(er); else load(); }
  function exportCsv() {
    downloadText(`mileage-${today()}.csv`, toCsv([
      ["Date", "Who", "Km", "Rate", "Amount", "From", "To", "Job", "Note", "Paid back"],
      ...shown.map((t) => { const j = jobFor(t.job_id); return [t.trip_date, t.worker_name, t.km, t.rate, tripAmount(t), t.from_place, t.to_place, j ? `${j.customer_name} ${j.service || ""}`.trim() : "", t.note, t.reimbursed_at ? t.reimbursed_at.slice(0, 10) : ""]; }),
    ]));
  }

  return (
    <div className="mi">
      {err && <p className="auth-msg">{err}</p>}
      <div className="crow-top">
        <span className="muted small">{shown.length} trip{shown.length === 1 ? "" : "s"} · {Math.round(km)} km · {money(owing.reduce((s, t) => s + tripAmount(t), 0))} to pay back</span>
        <span className="ex-export">
          {manager && people.length > 1 && (
            <label className="mini-select"><select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person"><option value="">Everyone</option>{people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          )}
          {manager && shown.length > 0 && <button className="ghost-sm" onClick={exportCsv}><Download size={14} /> CSV</button>}
        </span>
      </div>
      <p className="muted small">For your own vehicle only. Company trucks: log the fuel receipt instead.</p>

      {rows === null ? <div className="center-pad"><Loader2 className="spin" /></div> : shown.length === 0 ? (
        <section className="panel empty-big"><Car size={30} /><p>No trips yet.</p></section>
      ) : (
        <ul className="jp-list panel">
          {shown.map((t) => {
            const j = jobFor(t.job_id);
            return (
              <li key={t.id}>
                <Car size={15} />
                <span className="grow">{t.km} km{t.to_place ? ` to ${t.to_place}` : ""}
                  <small className="muted"> · {t.trip_date}{manager ? ` · ${t.worker_name || "Teammate"}` : ""}{j ? ` · ${j.customer_name}` : ""} · {Math.round(Number(t.rate) * 100)}¢/km{t.reimbursed_at ? " · paid back" : ""}</small>
                </span>
                <b>{money(tripAmount(t))}</b>
                {manager && (t.reimbursed_at
                  ? <button className="icon-plain" onClick={() => act(() => markTripPaid(t.id, false))} aria-label="Mark not paid back"><Undo2 size={15} /></button>
                  : <button className="icon-plain" onClick={() => act(() => markTripPaid(t.id))} aria-label="Mark paid back"><Check size={15} /></button>)}
                {(manager || !t.reimbursed_at) && <button className="icon-plain" onClick={() => window.confirm("Delete this trip?") && act(() => deleteTrip(t.id))} aria-label="Delete trip"><Trash2 size={15} /></button>}
              </li>
            );
          })}
        </ul>
      )}

      <button className="ex-fab" onClick={() => setForm({ trip_date: today(), km: "", from_place: "", to_place: "", job_id: "", note: "" })}><Plus size={20} /> Log trip</button>

      {form && (
        <div className="dash-overlay" onClick={() => setForm(null)}>
          <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Log a trip">
            <div className="grab" />
            <button type="button" className="icon-plain sheet-x" onClick={() => setForm(null)} aria-label="Close"><X size={22} /></button>
            <h2><Car size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Log a trip</h2>
            <div className="form-2">
              <label className="field"><span>Kilometres</span><input type="number" inputMode="decimal" min="0.1" max="2000" step="0.1" value={form.km} onChange={(e) => setForm({ ...form, km: e.target.value })} autoFocus required /></label>
              <label className="field"><span>Date</span><input type="date" value={form.trip_date} onChange={(e) => setForm({ ...form, trip_date: e.target.value })} required /></label>
            </div>
            <div className="form-2">
              <label className="field"><span>From</span><input value={form.from_place} onChange={(e) => setForm({ ...form, from_place: e.target.value })} placeholder="e.g. Shop" /></label>
              <label className="field"><span>To</span><input value={form.to_place} onChange={(e) => setForm({ ...form, to_place: e.target.value })} placeholder="e.g. Home Depot" /></label>
            </div>
            <label className="field"><span>Job (optional)</span>
              <select className="qb-select" value={form.job_id || ""} onChange={(e) => setForm({ ...form, job_id: e.target.value })}>
                <option value="">Not for one job</option>
                {jobs.map((j) => <option key={j.id} value={j.id}>{j.customer_name}{j.service ? ` · ${j.service}` : ""} · {j.scheduled_on}</option>)}
              </select>
            </label>
            <label className="field"><span>Note</span><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="What for?" /></label>
            <p className="muted small">The rate is set by your company (CRA: 73¢/km for your first 5,000 km this year, 67¢ after).</p>
            <button className="abtn" disabled={busy || !(Number(form.km) > 0)}>{busy ? <Loader2 size={18} className="spin" /> : <><Check size={18} /> Save trip</>}</button>
          </form>
        </div>
      )}
    </div>
  );
}
