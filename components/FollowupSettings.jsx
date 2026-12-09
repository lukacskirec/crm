"use client";

import { useEffect, useState } from "react";
import { Loader2, Check, Send, SkipForward, Pencil, Play, MessageSquare, Mail, CheckCircle2, AlertCircle, FileText, Receipt, Repeat, BellRing, Plus, X } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadServices } from "@/lib/quoteBuilder";
import { smsHref, mailHref } from "@/lib/sales";
import {
  loadFollowupSettings, saveFollowupSettings, runNow, act, loadComing, APPT_TIMES, timeLabel, DEFAULT_TEXTS, MONTHS, KIND_LABEL,
} from "@/lib/followups";

const when = (iso) => new Date(iso).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Settings → Automatic follow-ups
export default function FollowupSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [s, setS] = useState(null);
  const [ready, setReady] = useState({ sms: false, email: false });
  const [services, setServices] = useState([]);
  const [coming, setComing] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState("");
  const [edit, setEdit] = useState(null);

  async function refresh() { const r = await loadComing(7); setComing(r.list); if (r.error) setMsg(r.error); }
  useEffect(() => {
    if (!allowed) return;
    loadFollowupSettings(account).then((r) => {
      if (r.error) { setMsg(r.error); return; }
      setS(r.s); setReady(r.ready);
      // keep the database's idea of what's connected (and the app's address for links) up to date
      if (!r.s.ready || r.s.ready.sms !== r.ready.sms || r.s.ready.email !== r.ready.email || r.s.site !== window.location.origin) saveFollowupSettings(account, r.s, r.ready);
    });
    loadServices(account).then((l) => setServices(l.filter((x) => x.key !== "other")));
    refresh();
  }, [allowed, account]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!allowed) return null;
  if (!s) return <section className="panel">{msg ? <p className="auth-msg">{msg}</p> : <Loader2 className="spin" size={18} />}</section>;

  const set = (sec, patch) => setS({ ...s, [sec]: { ...s[sec], ...patch } });
  const setText = (sec, k, v) => setS({ ...s, [sec]: { ...s[sec], texts: { ...s[sec].texts, [k]: v } } });
  async function save() {
    setBusy(true);
    const er = await saveFollowupSettings(account, s, ready);
    setBusy(false);
    setMsg(er || "Saved.");
    if (!er) { await runNow(); refresh(); }
  }
  async function run() {
    setBusy(true);
    const r = await runNow();
    setBusy(false);
    setMsg(r.error || (r.sent ? `Sent ${r.sent} now.` : "Nothing due right now."));
    refresh();
  }
  async function doAct(f, a, body) {
    const er = await act(f.id, a, body);
    if (er) setMsg(er);
    setEdit(null);
    refresh();
  }

  const due = (coming || []).filter((f) => f.status === "planned");
  const ok = (coming || []).filter((f) => f.status === "needs_ok");
  const manual = (coming || []).filter((f) => f.status === "manual");
  const dayNum = (sec, key, label) => (
    <label className="fu-num"><span>{label}</span><input type="number" min="0" max="60" value={s[sec][key]} onChange={(e) => set(sec, { [key]: Math.max(0, Number(e.target.value) || 0) })} /></label>
  );

  return (
    <>
      <section className="panel fu-card">
        <ul className="ms-status">
          <li>{ready.sms ? <CheckCircle2 size={15} className="ms-ok" /> : <AlertCircle size={15} className="ms-no" />} Texting {ready.sms ? "connected" : "not connected"}</li>
          <li>{ready.email ? <CheckCircle2 size={15} className="ms-ok" /> : <AlertCircle size={15} className="ms-no" />} Email {ready.email ? "connected" : "not connected"}</li>
        </ul>
        <p className="muted small">{ready.sms ? "Follow-ups go by text (email if a client has no mobile)." : ready.email ? "Follow-ups go by email until texting is connected." : "Until texting or email is connected, follow-ups wait in “Send these from your phone” below."}</p>
        <div className="form-2">
          <label className="field"><span>Send from</span><input type="time" value={s.start} onChange={(e) => setS({ ...s, start: e.target.value })} /></label>
          <label className="field"><span>Until</span><input type="time" value={s.end} onChange={(e) => setS({ ...s, end: e.target.value })} /></label>
        </div>
        <small className="muted">Monday to Saturday, never on Sundays or Ontario holidays. Appointment reminders can go any day between 7 am and 9 pm.</small>
      </section>

      <Card open={open} setOpen={setOpen} set={set} k="quotes" icon={FileText} title="Unanswered quotes" on={s.quotes.on}>
        <div className="fu-nums">{dayNum("quotes", "unopened_days", "Days after sending, not opened")}{dayNum("quotes", "opened_days", "Days after opening, no answer")}{dayNum("quotes", "expiring_days", "Days before it expires")}{dayNum("quotes", "max", "Most nudges per quote")}</div>
        <p className="muted small">Stops as soon as they approve, decline or write back. Re-sending a quote starts over. Turn it off for one quote on the quote page.</p>
        <TextBox value={s.quotes.texts["unopened"] || ""} onChange={(v) => setText("quotes", "unopened", v)} placeholder={DEFAULT_TEXTS.quotes["unopened"]} label="Not opened" tokens="{first} {company} {title} {link}" />
        <TextBox value={s.quotes.texts["opened"] || ""} onChange={(v) => setText("quotes", "opened", v)} placeholder={DEFAULT_TEXTS.quotes["opened"]} label="Opened, no answer" tokens="{first} {company} {title} {link}" />
        <TextBox value={s.quotes.texts["expiring"] || ""} onChange={(v) => setText("quotes", "expiring", v)} placeholder={DEFAULT_TEXTS.quotes["expiring"]} label="About to expire" tokens="{first} {company} {title} {expires} {link}" />
      </Card>

      <Card open={open} setOpen={setOpen} set={set} k="invoices" icon={Receipt} title="Unpaid invoices" on={s.invoices.on}>
        <div className="field"><span>When (days from the due date)</span>
          <div className="lead-chips">
            {s.invoices.steps.map((d, i) => (
              <span key={i} className="fu-chip">{d < 0 ? `${-d} before` : d === 0 ? "On the day" : `${d} after`}
                <button type="button" aria-label="Remove" onClick={() => set("invoices", { steps: s.invoices.steps.filter((_, j) => j !== i) })}><X size={12} /></button></span>
            ))}
            <AddDays onAdd={(n) => set("invoices", { steps: [...new Set([...s.invoices.steps, n])].sort((a, b) => a - b) })} />
          </div>
        </div>
        <label className="toggle-row big"><input type="checkbox" checked={!s.invoices.auto_last} onChange={(e) => set("invoices", { auto_last: !e.target.checked })} /> I approve the last (firmer) one before it goes</label>
        <p className="muted small">One reminder a day per client at most: everything they owe goes in one message. Pause it for one invoice on the invoice page.</p>
        <TextBox value={s.invoices.texts["normal"] || ""} onChange={(v) => setText("invoices", "normal", v)} placeholder={DEFAULT_TEXTS.invoices["normal"]} label="Reminder" tokens="{first} {company} {balance} {invoices} {link}" />
        <TextBox value={s.invoices.texts["last"] || ""} onChange={(v) => setText("invoices", "last", v)} placeholder={DEFAULT_TEXTS.invoices["last"]} label="Last one" tokens="{first} {company} {balance} {invoices} {link}" />
      </Card>

      <Card open={open} setOpen={setOpen} set={set} k="rebook" icon={Repeat} title="Time to book again" on={s.rebook.on}>
        <div className="fu-nums">{dayNum("rebook", "lead_weeks", "Weeks before it's due")}</div>
        <label className="toggle-row big"><input type="checkbox" checked={s.rebook.second !== false} onChange={(e) => set("rebook", { second: e.target.checked })} /> One more nudge a week later if they don&rsquo;t book</label>
        <ul className="fu-rules">
          {services.map((sv) => {
            const r = s.rebook.rules[sv.key] || { type: "none" };
            const setR = (p) => set("rebook", { rules: { ...s.rebook.rules, [sv.key]: { ...r, ...p } } });
            return (
              <li key={sv.key}>
                <b>{sv.label}</b>
                <select className="qb-select sm" value={r.type} onChange={(e) => setR({ type: e.target.value, months: e.target.value === "interval" ? r.months && !Array.isArray(r.months) ? r.months : 6 : e.target.value === "season" ? Array.isArray(r.months) ? r.months : [4] : undefined })}>
                  <option value="none">No reminder</option><option value="interval">Every few months</option><option value="season">Same time each year</option><option value="plan">Offer a regular plan</option>
                </select>
                {r.type === "interval" && <select className="qb-select sm" value={r.months} onChange={(e) => setR({ months: Number(e.target.value) })}>{[1, 2, 3, 4, 6, 9, 12, 18, 24].map((m) => <option key={m} value={m}>every {m} month{m > 1 ? "s" : ""}</option>)}</select>}
                {r.type === "season" && <div className="fu-months">{MONTHS.map((m, i) => <button type="button" key={m} className={(r.months || []).includes(i + 1) ? "on" : ""} onClick={() => setR({ months: (r.months || []).includes(i + 1) ? r.months.filter((x) => x !== i + 1) : [...(r.months || []), i + 1].sort((a, b) => a - b) })}>{m}</button>)}</div>}
              </li>
            );
          })}
        </ul>
        <p className="muted small">Skipped when they already have a plan or a job booked for it. The link opens your booking page with the service ticked. If they reply YES it&rsquo;s flagged in the Inbox.</p>
        <TextBox value={s.rebook.texts["normal"] || ""} onChange={(v) => setText("rebook", "normal", v)} placeholder={DEFAULT_TEXTS.rebook["normal"]} label="Reminder" tokens="{first} {company} {service} {link}" />
        <TextBox value={s.rebook.texts["plan"] || ""} onChange={(v) => setText("rebook", "plan", v)} placeholder={DEFAULT_TEXTS.rebook["plan"]} label="Offer a plan" tokens="{first} {company} {service}" />
      </Card>

      <Card open={open} setOpen={setOpen} set={set} k="appts" icon={BellRing} title="Appointment reminders" on={s.appts.on}>
        <TimePicker label="Remind clients" times={s.appts.times} onChange={(times) => set("appts", { times })} />
        <div className="form-2">
          <label className="field"><span>&ldquo;The day before&rdquo; at</span><input type="time" value={s.appts.day_before_time} onChange={(e) => set("appts", { day_before_time: e.target.value })} /></label>
          <label className="field"><span>&ldquo;The morning of&rdquo; at</span><input type="time" value={s.appts.morning_time} onChange={(e) => set("appts", { morning_time: e.target.value })} /></label>
        </div>
        <small className="muted">&ldquo;2 hours before&rdquo; needs a start time. Jobs with no time get it at the morning-of time instead.</small>
        <label className="toggle-row big"><input type="checkbox" checked={s.appts.reply_codes !== false} onChange={(e) => set("appts", { reply_codes: e.target.checked })} /> Add &ldquo;Reply C to confirm or R to reschedule&rdquo;</label>
        <div className="field"><span>Different times for a service</span>
          <ul className="fu-rules">
            {Object.entries(s.appts.per_service || {}).map(([k, times]) => (
              <li key={k}><b>{(services.find((x) => x.key === k) || {}).label || k}</b>
                <TimePicker times={times} onChange={(t) => set("appts", { per_service: { ...s.appts.per_service, [k]: t } })} />
                <button className="icon-plain" aria-label="Remove" onClick={() => { const n = { ...s.appts.per_service }; delete n[k]; set("appts", { per_service: n }); }}><X size={16} /></button></li>
            ))}
          </ul>
          <select className="qb-select sm" value="" onChange={(e) => e.target.value && set("appts", { per_service: { ...s.appts.per_service, [e.target.value]: s.appts.times } })}>
            <option value="">+ Add a service…</option>{services.filter((x) => !(s.appts.per_service || {})[x.key]).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </div>
        <p className="muted small">Clients can change their own times from the link in each reminder (or you can on their client page). When a job moves, its reminders move with it.</p>
        <TextBox value={s.appts.texts["default"] || ""} onChange={(v) => setText("appts", "default", v)} placeholder={DEFAULT_TEXTS.appts["default"]} label="Reminder (days or weeks before)" tokens="{first} {company} {service} {date} {at_time}" />
        <TextBox value={s.appts.texts["1d"] || ""} onChange={(v) => setText("appts", "1d", v)} placeholder={DEFAULT_TEXTS.appts["1d"]} label="The day before" tokens="{first} {company} {service} {at_time}" />
        <TextBox value={s.appts.texts["morning"] || ""} onChange={(v) => setText("appts", "morning", v)} placeholder={DEFAULT_TEXTS.appts["morning"]} label="The morning of" tokens="{first} {company} {service} {at_time}" />
        <TextBox value={s.appts.texts["2h"] || ""} onChange={(v) => setText("appts", "2h", v)} placeholder={DEFAULT_TEXTS.appts["2h"]} label="2 hours before" tokens="{first} {company} {time}" />
      </Card>

      {msg && <p className="auth-msg">{msg}</p>}
      <button className="abtn" disabled={busy} onClick={save}>{busy ? <Loader2 className="spin" size={18} /> : <Check size={18} />} Save</button>

      {ok.length > 0 && (
        <section className="panel fu-card">
          <h2>Needs your OK ({ok.length})</h2>
          <ul className="fu-list">{ok.map((f) => <Row key={f.id} f={f} edit={edit} setEdit={setEdit} onAct={doAct} />)}</ul>
        </section>
      )}
      {manual.length > 0 && (
        <section className="panel fu-card">
          <h2>Send these from your phone ({manual.length})</h2>
          <p className="muted small">Texting and email aren&rsquo;t connected, so tap to open Messages or Mail with it filled in.</p>
          <ul className="fu-list">{manual.map((f) => <Row key={f.id} f={f} edit={edit} setEdit={setEdit} onAct={doAct} />)}</ul>
        </section>
      )}
      <section className="panel fu-card">
        <div className="fu-head"><b className="grow">Coming up (next 7 days)</b><button className="ghost-sm" disabled={busy} onClick={run}><Play size={14} /> Run follow-ups now</button></div>
        {!coming ? <Loader2 className="spin" size={18} /> : !due.length ? <p className="muted small">Nothing planned for the next week.</p> : (
          <ul className="fu-list">{due.map((f) => <Row key={f.id} f={f} edit={edit} setEdit={setEdit} onAct={doAct} />)}</ul>
        )}
      </section>
    </>
  );
}

function Row({ f, edit, setEdit, onAct }) {
  const c = f.customers || {};
  const editing = edit && edit.id === f.id;
  const isEmail = /@/.test(f.to_addr || "");
  return (
    <li className="fu-row">
      <div className="fu-row-top">
        <em className={`fu-kind ${f.kind}`}>{KIND_LABEL[f.kind]}</em>
        <b className="grow">{c.name || "Client"}</b>
        <small className="muted">{f.status === "planned" ? when(f.due_at) : f.label}</small>
      </div>
      <small className="muted">{f.status === "planned" ? f.label.replace(/^Reminder · /, `Reminder · `) + (f.kind === "appt" ? ` (${timeLabel(f.label.replace("Reminder · ", ""))})` : "") : f.reason}</small>
      {f.body && !editing && <p className="fu-body-text">{f.body}</p>}
      {editing && <textarea rows={4} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />}
      <div className="fu-actions">
        {f.status === "planned" && <button className="ghost-sm" onClick={() => onAct(f, "send_now")}><Send size={14} /> Send now</button>}
        {f.status === "needs_ok" && (editing
          ? <button className="primary-sm" onClick={() => onAct(f, "send_now", edit.body)}><Send size={14} /> Send</button>
          : <><button className="primary-sm" onClick={() => onAct(f, "send_now")}><Send size={14} /> Send</button><button className="ghost-sm" onClick={() => setEdit({ id: f.id, body: f.body })}><Pencil size={14} /> Edit</button></>)}
        {f.status === "manual" && (
          <a className="primary-sm" href={isEmail ? mailHref(f.to_addr, f.subject, f.body) : smsHref(f.to_addr, f.body)} onClick={() => onAct(f, "sent_by_phone")}>
            {isEmail ? <Mail size={14} /> : <MessageSquare size={14} />} {isEmail ? "Open in Mail" : "Open in Messages"}
          </a>
        )}
        <button className="ghost-sm" onClick={() => onAct(f, "skip")}><SkipForward size={14} /> Skip</button>
      </div>
    </li>
  );
}

// pick reminder times: the presets plus any custom one
function TimePicker({ label, times, onChange }) {
  const [n, setN] = useState("");
  const [u, setU] = useState("h");
  const t = times || [];
  return (
    <div className="field">{label && <span>{label}</span>}
      <div className="lead-chips">
        {APPT_TIMES.map(([k, l]) => <button type="button" key={k} className={t.includes(k) ? "on" : ""} onClick={() => onChange(t.includes(k) ? t.filter((x) => x !== k) : [...t, k])}>{l}</button>)}
        {t.filter((k) => k.startsWith("c:")).map((k) => <span key={k} className="fu-chip">{timeLabel(k)}<button type="button" aria-label="Remove" onClick={() => onChange(t.filter((x) => x !== k))}><X size={12} /></button></span>)}
      </div>
      <div className="fu-custom">
        <input type="number" min="1" max="999" value={n} onChange={(e) => setN(e.target.value)} placeholder="Custom" aria-label="Custom amount" />
        <select className="qb-select sm" value={u} onChange={(e) => setU(e.target.value)} aria-label="Unit"><option value="m">minutes</option><option value="h">hours</option><option value="d">days</option><option value="w">weeks</option></select>
        <span className="muted small">before</span>
        <button type="button" className="ghost-sm" disabled={!(Number(n) > 0)} onClick={() => { const k = `c:${Math.round(Number(n))}${u}`; if (!t.includes(k)) onChange([...t, k]); setN(""); }}><Plus size={14} /> Add</button>
      </div>
    </div>
  );
}

function AddDays({ onAdd }) {
  const [v, setV] = useState("");
  return (
    <span className="fu-adddays">
      <input type="number" value={v} onChange={(e) => setV(e.target.value)} placeholder="±days" aria-label="Days from the due date (negative = before)" />
      <button type="button" className="ghost-sm" disabled={v === "" || isNaN(Number(v))} onClick={() => { onAdd(Math.round(Number(v))); setV(""); }}><Plus size={14} /></button>
    </span>
  );
}

function Card({ k, icon: Icon, title, on, open, setOpen, set, children }) {
  return (
    <section className="panel fu-card">
      <div className="fu-head">
        <Icon size={18} />
        <b className="grow">{title}</b>
        <label className="fu-switch"><input type="checkbox" checked={!!on} onChange={(e) => set(k, { on: e.target.checked })} aria-label={`${title} on`} /><span>{on ? "On" : "Off"}</span></label>
        <button className="ghost-sm" onClick={() => setOpen(open === k ? "" : k)}>{open === k ? "Close" : "Edit"}</button>
      </div>
      {open === k && <div className="fu-body">{children}</div>}
    </section>
  );
}

function TextBox({ label, tokens, value, onChange, placeholder }) {
  return (
    <label className="field"><span>{label}</span>
      <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <small className="muted">Blank uses the wording shown. Fill-ins: {tokens}</small>
    </label>
  );
}
