"use client";

import { useState } from "react";
import { changeWhen, addDaysISO, DAY_CHIPS, TIME_CHIPS, spanDays, lengthMins, whenSummary, plusMins } from "@/lib/when";

// Start date + time, end date + time, quick buttons and a summary line. value: { scheduled_on, start_time, end_on, end_time }
export default function WhenFields({ value: v, onChange, allowUnscheduled = false }) {
  const [note, setNote] = useState("");
  const put = (key, val) => { const r = changeWhen(v, key, val); setNote(r.note); onChange(r.v); };
  const days = spanDays(v);
  const len = lengthMins(v);
  const allDay = !v.start_time;
  return (
    <div className="when" data-act="when">
      <div className="form-2">
        <label className="field"><span>Start date{allowUnscheduled ? " (optional)" : ""}</span>
          <input type="date" value={v.scheduled_on || ""} onChange={(e) => put("scheduled_on", e.target.value)} required={!allowUnscheduled} data-act="when-start-date" /></label>
        <label className="field"><span>Start time <em className="muted small">(optional)</em></span>
          <input type="time" value={v.start_time || ""} onChange={(e) => put("start_time", e.target.value)} data-act="when-start-time" /></label>
      </div>
      {v.scheduled_on && (
        <>
          <div className="form-2">
            <label className="field"><span>End date</span>
              <input type="date" value={v.end_on || v.scheduled_on} min={v.scheduled_on} onChange={(e) => put("end_on", e.target.value)} data-act="when-end-date" /></label>
            <label className="field"><span>End time</span>
              <input type="time" value={v.end_time || ""} onChange={(e) => put("end_time", e.target.value)} disabled={allDay && days === 0} placeholder="—" data-act="when-end-time" /></label>
          </div>
          <div className="when-chips" role="group" aria-label="How many days">
            {DAY_CHIPS.map(([n, l]) => (
              <button type="button" key={l} className={days === n ? "on" : ""} onClick={() => { setNote(""); onChange({ ...v, end_on: addDaysISO(v.scheduled_on, n) }); }} data-act={`when-days-${n + 1}`}>{l}</button>
            ))}
          </div>
          <div className="when-chips" role="group" aria-label="How long">
            {TIME_CHIPS.map(([m, l]) => (
              <button type="button" key={l} className={days === 0 && len === m ? "on" : ""} onClick={() => { setNote(""); const st = v.start_time || "08:00"; onChange({ ...v, start_time: st, end_time: plusMins(st, m) }); }} data-act={`when-len-${m}`}>{l}</button>
            ))}
            <button type="button" className={allDay ? "on" : ""} onClick={() => { setNote(""); onChange({ ...v, start_time: "", end_time: "" }); }} data-act="when-allday">All day</button>
          </div>
          <p className="when-sum" data-act="when-sum">{whenSummary(v)}</p>
          {note && <p className="when-note" role="status" data-act="when-note">{note}</p>}
        </>
      )}
    </div>
  );
}
