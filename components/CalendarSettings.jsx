"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, CalendarRange, AlertCircle, CheckCircle2 } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { textingReady } from "@/lib/sms";
import { loadCalendarSettings, saveCalendarSettings, MESSAGE_KINDS, queueCounts } from "@/lib/calendar";
import { DEFAULT_CONFIRM, PLACEHOLDERS } from "@/lib/confirmMath";
import { loadServices } from "@/lib/quoteBuilder";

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
          <ConfirmTemplates cal={cal} setCal={setCal} account={account} />
          <div className="row-actions"><button className="primary-sm" onClick={() => save()} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : "Save calendar settings"}</button></div>
          {msg && <p className="muted small">{msg}</p>}
        </>
      )}
    </section>
  );
}

// Booking confirmations (Send confirmation in the calendar job popup): the default message, one per service if wanted,
// the arrival window used when a job has no time, and whether crew leads can send them.
function ConfirmTemplates({ cal, setCal, account }) {
  const [services, setServices] = useState([]);
  const [svc, setSvc] = useState("");
  const focus = useRef(null); // { el, apply(newValue) }
  useEffect(() => { loadServices(account).then(setServices); }, [account]);
  const conf = cal.confirm || {};
  const setConf = (patch) => setCal({ ...cal, confirm: { ...conf, ...patch } });
  const per = conf.services || {};
  const setPer = (key, patch) => setConf({ services: { ...per, [key]: { ...(per[key] || {}), ...patch } } });
  const dropPer = (key) => { const n = { ...per }; delete n[key]; setConf({ services: n }); };

  const track = (apply) => ({ onFocus: (e) => { focus.current = { el: e.target, apply }; } });
  const insert = (tok) => {
    const f = focus.current;
    if (!f || !f.el) return;
    const el = f.el;
    const a = el.selectionStart ?? el.value.length;
    const b = el.selectionEnd ?? el.value.length;
    const v = el.value.slice(0, a) + tok + el.value.slice(b);
    f.apply(v);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tok.length, a + tok.length); });
  };
  const Chips = () => (
    <div className="cf-chips" aria-label="Insert a detail">
      {PLACEHOLDERS.map((p) => <button type="button" key={p.key} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(p.key)} title={p.label}>{p.key}</button>)}
    </div>
  );
  const unused = services.filter((x) => !per[x.key]);

  return (
    <div className="field cf-settings" id="confirmations"><span>Booking confirmations</span>
      <small className="muted">What &ldquo;Send confirmation&rdquo; fills in when you tap a job on the Calendar. You can still change it before sending. Tap a detail to add it where your cursor is.</small>
      <label className="field"><span>Text and email message</span>
        <textarea rows={4} value={conf.text ?? DEFAULT_CONFIRM.text} {...track((v) => setConf({ text: v }))} onChange={(e) => setConf({ text: e.target.value })} spellCheck />
      </label>
      <label className="field"><span>Email subject</span>
        <input value={conf.subject ?? DEFAULT_CONFIRM.subject} {...track((v) => setConf({ subject: v }))} onChange={(e) => setConf({ subject: e.target.value })} />
      </label>
      <Chips />
      <small className="muted">{"{when}"} reads like &ldquo;on Tuesday, December 8 at 9:00 AM&rdquo;, or &ldquo;from Tuesday, December 8 to Thursday, December 10&rdquo; for multi-day jobs.</small>
      <label className="field"><span>Arrival window when a job has no start time (optional)</span>
        <input placeholder="e.g. 8 and 10 AM" value={conf.window || ""} onChange={(e) => setConf({ window: e.target.value })} />
        <small className="muted">Reads as &ldquo;arriving between 8 and 10 AM&rdquo;. Leave empty to leave the time out.</small>
      </label>

      {Object.keys(per).map((key) => {
        const label = (services.find((x) => x.key === key) || {}).label || key;
        return (
          <div key={key} className="cs-msg cf-svc">
            <div className="cf-svc-head"><b className="grow">{label}</b><button type="button" className="ghost-sm" onClick={() => dropPer(key)}>Use the default</button></div>
            <textarea rows={4} placeholder={conf.text || DEFAULT_CONFIRM.text} value={per[key].text || ""} {...track((v) => setPer(key, { text: v }))} onChange={(e) => setPer(key, { text: e.target.value })} spellCheck />
            <input placeholder={conf.subject || DEFAULT_CONFIRM.subject} value={per[key].subject || ""} {...track((v) => setPer(key, { subject: v }))} onChange={(e) => setPer(key, { subject: e.target.value })} />
          </div>
        );
      })}
      {unused.length > 0 && (
        <div className="cf-svc-add">
          <select className="qb-select sm" value={svc} onChange={(e) => setSvc(e.target.value)} aria-label="Service">
            <option value="">Different message for a service…</option>
            {unused.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
          <button type="button" className="ghost-sm" disabled={!svc} onClick={() => { setPer(svc, { text: conf.text || DEFAULT_CONFIRM.text, subject: conf.subject || DEFAULT_CONFIRM.subject }); setSvc(""); }}>Add</button>
        </div>
      )}

      <label className="toggle-row">
        <input type="checkbox" checked={!!conf.crew} onChange={(e) => setConf({ crew: e.target.checked })} />
        <span><b>Crew can send confirmations</b><small className="muted"> Only the crew lead (the first crew member on the job). Off: owners, managers and office staff only.</small></span>
      </label>
    </div>
  );
}
