"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Plus, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { savePayRate, saveCostRate } from "@/lib/payroll";
import { r2 } from "@/lib/payrollMath";

// Owner/manager: one person's pay. Separate from the "true cost" rate used for job profit.
// "$28.00/hour", "Salary" or null: how someone's pay reads in a list
export function payWords(rate) {
  if (!rate) return null;
  if (rate.pay_type === "salary") return Number(rate.salary_per_period) > 0 ? `Salary · $${Number(rate.salary_per_period).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a pay period` : "Salary";
  return Number(rate.hourly_wage) > 0 ? `$${Number(rate.hourly_wage).toFixed(2)}/hour` : null;
}

export default function PayRateSheet({ account, person, onClose, onSaved, queueLeft = 0 }) {
  const [r, setR] = useState(null);
  const [cost, setCost] = useState(null);
  const [burden, setBurden] = useState(15);
  const [rows, setRows] = useState([]);
  const [showJobs, setShowJobs] = useState(false);
  const [services, setServices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      const [pr, er, sv] = await Promise.all([
        supabase.from("pay_rates").select("*").eq("user_id", person.id).maybeSingle(),
        supabase.from("employee_rates").select("hourly_cost").eq("user_id", person.id).maybeSingle(),
        supabase.from("jobs").select("service").not("service", "is", null).order("created_at", { ascending: false }).limit(300),
      ]);
      if (pr.error) setErr(/pay_rates|schema cache|does not exist/.test(pr.error.message) ? "Pay rates need database update 039. Settings → Database updates shows what to run." : pr.error.message);
      const d = pr.data || { pay_type: "hourly", hourly_wage: "", salary_per_period: "", job_rates: {} };
      setR({ pay_type: d.pay_type, hourly_wage: d.hourly_wage === "" ? "" : String(Number(d.hourly_wage) || ""), salary_per_period: String(Number(d.salary_per_period) || "") });
      setRows(Object.entries(d.job_rates || {}).map(([k, v]) => ({ service: k, rate: String(v) })));
      setShowJobs(Object.keys(d.job_rates || {}).length > 0);
      setCost(er.data ? Number(er.data.hourly_cost) : null);
      setServices([...new Set((sv.data || []).map((x) => String(x.service || "").trim()).filter(Boolean))].slice(0, 40));
    })();
  }, [person.id]);

  if (!r) return null;
  const wage = Number(r.hourly_wage) || 0;
  const suggested = r2(wage * (1 + (Number(burden) || 0) / 100));

  async function save(alsoCost) {
    setBusy(true); setErr("");
    const job_rates = Object.fromEntries(rows.filter((x) => x.service.trim() && Number(x.rate) > 0).map((x) => [x.service.trim(), r2(x.rate)]));
    let e = await savePayRate(account, person.id, { pay_type: r.pay_type, hourly_wage: wage, salary_per_period: Number(r.salary_per_period) || 0, job_rates });
    if (!e && alsoCost) e = await saveCostRate(account, person.id, suggested);
    setBusy(false);
    if (e) { setErr(e); return; }
    const saved = { user_id: person.id, pay_type: r.pay_type, hourly_wage: wage, salary_per_period: Number(r.salary_per_period) || 0, job_rates };
    const name = (person.full_name || "They").split(" ")[0];
    const words = r.pay_type === "salary" ? `on salary${Number(r.salary_per_period) > 0 ? ` ($${Number(r.salary_per_period).toFixed(2)} a pay period)` : ""}` : `paid $${wage.toFixed(2)}/hour`;
    onSaved(`Saved — ${name} is ${words}.${alsoCost ? ` True cost set to $${suggested.toFixed(2)}/h.` : ""}`, saved);
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="dash-overlay pr-rate-overlay" onClick={onClose}>
      <div className="dash-sheet glass pr-rate" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Pay rate">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close" data-act="pay-x"><X size={22} /></button>
        <h2>Pay for {person.full_name || "this person"}</h2>
        <p className="muted small">Only owners and managers see this.</p>
        {queueLeft > 0 && <p className="pr-queue" data-act="pay-queue">{queueLeft} more after this one</p>}
        <div className="pr-seg" role="group" aria-label="How they're paid">
          <button className={r.pay_type === "hourly" ? "on" : ""} onClick={() => setR({ ...r, pay_type: "hourly" })} data-act="pay-hourly">Hourly</button>
          <button className={r.pay_type === "salary" ? "on" : ""} onClick={() => setR({ ...r, pay_type: "salary" })} data-act="pay-salary">Salary</button>
        </div>
        {r.pay_type === "hourly" ? (
          <>
            <label className="pr-amount">
              <span className="muted small">Hourly wage</span>
              <span className="pr-amount-box"><b>$</b><input type="number" inputMode="decimal" min="0" step="0.25" value={r.hourly_wage} onChange={(e) => setR({ ...r, hourly_wage: e.target.value })} placeholder="24.00" aria-label="Hourly wage in dollars" data-act="pay-amount" /><em>per hour</em></span>
            </label>
            <button type="button" className="pr-more" onClick={() => setShowJobs(!showJobs)} aria-expanded={showJobs} data-act="pay-jobrates-toggle">{showJobs ? "▾" : "▸"} Different rate for some jobs? (optional)</button>
            {showJobs && <>
            <p className="muted small">E.g. more for installs than for maintenance. Matches the job&rsquo;s service name.</p>
            {rows.map((x, i) => (
              <div key={i} className="pr-jobrate">
                <input list="pr-services" value={x.service} onChange={(e) => setRows(rows.map((y, j) => (j === i ? { ...y, service: e.target.value } : y)))} placeholder="Service, e.g. Sprinkler install" />
                <input type="number" inputMode="decimal" min="0" step="0.25" value={x.rate} onChange={(e) => setRows(rows.map((y, j) => (j === i ? { ...y, rate: e.target.value } : y)))} placeholder="$/h" />
                <button className="icon-plain" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove"><X size={16} /></button>
              </div>
            ))}
            <datalist id="pr-services">{services.map((s) => <option key={s} value={s} />)}</datalist>
            <button className="ghost-sm" onClick={() => setRows([...rows, { service: "", rate: "" }])} data-act="pay-jobrate-add"><Plus size={15} /> Add a job rate</button>
            </>}
          </>
        ) : (
          <label className="pr-amount">
            <span className="muted small">Salary</span>
            <span className="pr-amount-box"><b>$</b><input type="number" inputMode="decimal" min="0" step="1" value={r.salary_per_period} onChange={(e) => setR({ ...r, salary_per_period: e.target.value })} placeholder="2000" aria-label="Salary in dollars" data-act="pay-amount" /><em>per pay period</em></span>
          </label>
        )}

        {r.pay_type === "hourly" && wage > 0 && (
          <div className="pr-cost">
            <b>True cost for job profit</b>
            <p className="muted small">Wage plus CPP, EI, WSIB and vacation pay. Used for labour on jobs. Now: {cost != null ? `$${cost.toFixed(2)}/h` : "not set"}.</p>
            <div className="pr-row">
              <label className="field"><span>Extras on top of wage (%)</span><input type="number" inputMode="decimal" min="0" max="60" step="1" value={burden} onChange={(e) => setBurden(e.target.value)} /></label>
              <div className="pr-costval"><span className="muted small">True cost</span><b>${suggested.toFixed(2)}/h</b></div>
            </div>
          </div>
        )}

        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy} onClick={() => save(false)} data-act="pay-save">{busy ? <Loader2 size={18} className="spin" /> : null} Save pay</button>
        {r.pay_type === "hourly" && wage > 0 && <button className="ghost" disabled={busy} onClick={() => save(true)}>Save pay and set true cost to ${suggested.toFixed(2)}/h</button>}
      </div>
    </div>,
    document.body,
  );
}
