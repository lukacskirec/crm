"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { PERIODS, withDefaults, periodFor, periodLabel, weekday } from "@/lib/payrollMath";
import { savePayrollSettings, browserTz } from "@/lib/payroll";
import { todayISO } from "@/lib/dashboard";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const GPS = [
  { key: "off", label: "Off", hint: "No location saved with clock taps." },
  { key: "record", label: "Record location", hint: "Saves where they were when they clock in and out. Shown on timesheets." },
  { key: "near", label: "Must be near the job", hint: "Clocking in or starting a job only works close to a job with a map pin." },
];

export default function PayrollSettings({ account, settings, first, onClose, onSaved }) {
  const [s, setS] = useState(withDefaults(settings));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k, v) => setS((x) => ({ ...x, [k]: v }));
  const preview = periodFor(todayISO(), s);

  async function save() {
    setBusy(true); setErr("");
    const next = { ...s, tz: s.tz || browserTz(), ot_after: Number(s.ot_after), ot_mult: Number(s.ot_mult), vacation_pct: Number(s.vacation_pct), near_m: Number(s.near_m), remind_hours: Number(s.remind_hours), week_start: Number(s.week_start) };
    const e = await savePayrollSettings(account, next);
    setBusy(false);
    if (e) setErr(e); else onSaved(withDefaults(next));
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass pr-settings" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Payroll settings">
        <div className="grab" />
        <h2>Payroll settings</h2>
        {first && <p className="muted small">Set these once. You can change them any time.</p>}

        <h3 className="pr-h3">Pay period</h3>
        <label className="field pr-field"><span>How often you pay</span>
          <select value={s.period} onChange={(e) => set("period", e.target.value)}>{PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        </label>
        {(s.period === "weekly" || s.period === "biweekly") && (
          <label className="field"><span>A day a pay period starts on</span>
            <input type="date" value={s.anchor} onChange={(e) => e.target.value && set("anchor", e.target.value)} />
          </label>
        )}
        <p className="muted small">This pay period: <b>{periodLabel(preview)}</b>{(s.period === "weekly" || s.period === "biweekly") ? ` (starts on ${DAYS[weekday(s.anchor)]}s)` : ""}</p>

        <h3 className="pr-h3">Overtime and vacation pay</h3>
        <div className="pr-row">
          <label className="field"><span>Overtime after (hours a week)</span><input type="number" inputMode="decimal" min="0" step="1" value={s.ot_after} onChange={(e) => set("ot_after", e.target.value)} /></label>
          <label className="field"><span>Overtime pay (× wage)</span><input type="number" inputMode="decimal" min="1" step="0.25" value={s.ot_mult} onChange={(e) => set("ot_mult", e.target.value)} /></label>
        </div>
        <label className="field pr-field"><span>Work week starts on</span>
          <select value={s.week_start} onChange={(e) => set("week_start", Number(e.target.value))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
        </label>
        <label className="field"><span>Vacation pay (%)</span><input type="number" inputMode="decimal" min="0" max="20" step="0.5" value={s.vacation_pct} onChange={(e) => set("vacation_pct", e.target.value)} /></label>
        <p className="muted small">Ontario defaults: overtime after 44 hours a week at 1.5×, and 4% vacation pay (6% after 5 years with you).</p>

        <h3 className="pr-h3">Time clock</h3>
        <div className="pr-choices">
          {GPS.map((g) => (
            <button key={g.key} className={s.gps === g.key ? "on" : ""} onClick={() => set("gps", g.key)}>
              <b>{g.label}</b><span className="muted small">{g.hint}</span>
            </button>
          ))}
        </div>
        {s.gps === "near" && <label className="field"><span>How close (metres)</span><input type="number" inputMode="numeric" min="50" step="50" value={s.near_m} onChange={(e) => set("near_m", e.target.value)} /></label>}
        <label className="field"><span>Ask &ldquo;Still on the clock?&rdquo; after (hours)</span><input type="number" inputMode="decimal" min="4" max="16" step="1" value={s.remind_hours} onChange={(e) => set("remind_hours", e.target.value)} /></label>
        <label className="pr-switch">
          <input type="checkbox" checked={!!s.show_pay} onChange={(e) => set("show_pay", e.target.checked)} />
          <span><b>Crew can see their own pay</b><span className="muted small">Shows their estimated gross pay in My hours. Off: they only see hours.</span></span>
        </label>

        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy} onClick={save}>{busy ? <Loader2 size={18} className="spin" /> : null} Save</button>
      </div>
    </div>
  );
}
