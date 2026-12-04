"use client";

import { useEffect, useState } from "react";
import { Loader2, CalendarRange, AlertCircle, CheckCircle2 } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { textingReady } from "@/lib/sms";
import { loadCalendarSettings, saveCalendarSettings, MESSAGE_KINDS, queueCounts } from "@/lib/calendar";

// Owners and managers: who sees the calendar, and the automatic client messages.
export default function CalendarSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [cal, setCal] = useState(null);
  const [ready, setReady] = useState(null);
  const [queue, setQueue] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!allowed) return;
    loadCalendarSettings(account).then(({ cal: c, error }) => { setCal(c); if (error) setMsg(error); });
    textingReady(account).then(setReady);
    queueCounts().then(setQueue);
  }, [allowed, account]);
  if (!allowed) return null;

  const m = (k) => ({ on: true, text: "", ...((cal && cal.messages && cal.messages[k]) || {}) });
  const setM = (k, patch) => setCal({ ...cal, messages: { ...((cal && cal.messages) || {}), [k]: { ...m(k), ...patch } } });
  async function save(patch = {}) {
    setBusy(true);
    const er = await saveCalendarSettings(account, { ...cal, ...patch });
    setBusy(false);
    if (!er && Object.keys(patch).length) setCal({ ...cal, ...patch });
    setMsg(er || "Calendar settings saved.");
  }

  return (
    <section className="panel" id="calendar">
      <h2><CalendarRange size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Calendar</h2>
      {!cal ? <Loader2 className="spin" size={18} /> : (
        <>
          <label className="toggle-row">
            <input type="checkbox" checked={!!cal.employees} onChange={(e) => save({ employees: e.target.checked })} />
            <span><b>Employees can see the calendar</b><small className="muted"> Read-only. Off: they only see their own jobs.</small></span>
          </label>

          <div className="field"><span>Automatic messages to clients</span>
            <div className={`cs-status ${ready ? "ok" : ""}`}>
              {ready ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{ready === null ? "Checking texting…" : ready ? "Texting is connected." : "Texting not set up yet."} Email not set up yet.
                {" "}{queue ? `${queue.queued} waiting${queue.sent ? ` · ${queue.sent} sent` : ""}${queue.failed ? ` · ${queue.failed} failed` : ""}.` : ""} Messages wait in a queue and nothing is sent until texting or email is connected.</span>
            </div>
            <small className="muted">You can use {"{first}"}, {"{name}"}, {"{company}"}, {"{dates}"}, {"{time}"} and {"{address}"}. Texts skip clients who opted out.</small>
          </div>
          {MESSAGE_KINDS.map((k) => (
            <div key={k.key} className="cs-msg">
              <label className="toggle-row"><input type="checkbox" checked={m(k.key).on !== false} onChange={(e) => setM(k.key, { on: e.target.checked })} /><span><b>{k.label}</b></span></label>
              {m(k.key).on !== false && <textarea rows={3} value={m(k.key).text || k.def} onChange={(e) => setM(k.key, { text: e.target.value })} spellCheck />}
            </div>
          ))}
          <div className="row-actions"><button className="primary-sm" onClick={() => save()} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : "Save calendar settings"}</button></div>
          {msg && <p className="muted small">{msg}</p>}
        </>
      )}
    </section>
  );
}
