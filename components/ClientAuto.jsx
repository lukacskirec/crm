"use client";

import { useState } from "react";
import { BellRing, Flag, X } from "lucide-react";
import { setClientAuto, clearFlag, APPT_TIMES, timeLabel } from "@/lib/followups";

// On the client page: automatic messages on/off, their appointment reminder times, and a "wants to reschedule / rebook" flag.
export default function ClientAuto({ client, onChange, canWrite }) {
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState(false);
  const prefs = client.reminder_prefs || {};
  const mode = prefs.mode || "default";
  const times = Array.isArray(prefs.times) ? prefs.times : [];
  async function patch(p) {
    const er = await setClientAuto(client.id, p);
    if (er) { setMsg(er); return; }
    setMsg("");
    onChange(p);
  }
  const setPrefs = (p) => patch({ reminder_prefs: { ...prefs, ...p, set_by: "team", at: new Date().toISOString() } });
  if (client.no_auto === undefined) return null; // database update 050 not run yet
  return (
    <section className="panel ca">
      <h2 className="card-label"><BellRing size={14} style={{ verticalAlign: -2, marginRight: 5 }} />Automatic messages</h2>
      {client.followup_flag && (
        <div className="ca-flag"><Flag size={15} /><span className="grow">{client.followup_flag === "reschedule" ? "Wants to reschedule" : "Wants to rebook"}</span>
          {canWrite && <button className="ghost-sm" onClick={async () => { const er = await clearFlag(client.id); if (!er) onChange({ followup_flag: null }); }}><X size={14} /> Done</button>}</div>
      )}
      <label className="toggle-row big"><input type="checkbox" disabled={!canWrite} checked={!client.no_auto} onChange={(e) => patch({ no_auto: !e.target.checked })} /> Send automatic reminders and follow-ups</label>
      {!client.no_auto && (
        <div className="ca-rem">
          <span className="muted small">Appointment reminders: <b>{mode === "none" ? "None" : mode === "custom" ? (times.map(timeLabel).join(", ") || "None") : "Company default"}</b>{prefs.set_by === "client" ? <em className="ca-by"> Set by client</em> : null}</span>
          {canWrite && <button className="ghost-sm" onClick={() => setEditing(!editing)}>{editing ? "Close" : "Change"}</button>}
        </div>
      )}
      {editing && !client.no_auto && (
        <div className="lead-chips ca-chips">
          <button type="button" className={mode === "default" ? "on" : ""} onClick={() => setPrefs({ mode: "default" })}>Company default</button>
          <button type="button" className={mode === "none" ? "on" : ""} onClick={() => setPrefs({ mode: "none" })}>No reminders</button>
          {APPT_TIMES.map(([k, l]) => <button type="button" key={k} className={mode === "custom" && times.includes(k) ? "on" : ""}
            onClick={() => { const t = mode === "custom" ? (times.includes(k) ? times.filter((x) => x !== k) : [...times, k]) : [k]; setPrefs({ mode: t.length ? "custom" : "none", times: t }); }}>{l}</button>)}
        </div>
      )}
      {msg && <p className="auth-msg">{msg}</p>}
    </section>
  );
}
