"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Send, ShieldCheck, ShieldOff, ShieldAlert, MessageSquare, X, AlertCircle, Check, CheckCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { textingReady, sendText, loadTemplates, fillTemplate, CONSENT_HOW, consentHowLabel, STARTER_TEMPLATES } from "@/lib/sms";
import { logPhoneText, INBOX_READ } from "@/lib/inbox";
import { smsHref } from "@/lib/sales";
import { ACTIVE_JOB } from "@/lib/clients";
import { setupMsg } from "@/lib/dbUpdates";

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

// Two-way texting with one client (Twilio), with CASL consent up top.
// inbox: shown inside the Inbox (reply box pinned to the bottom, phone fallback when Twilio isn't connected)
export default function ClientMessages({ account, client, jobs, canWrite, onClientChange, onRead, inbox }) {
  const cloud = account && account.mode === "cloud";
  const [ready, setReady] = useState(null);
  const [msgs, setMsgs] = useState(null);
  const [setupErr, setSetupErr] = useState("");
  const [templates, setTemplates] = useState([]);
  const [text, setText] = useState("");
  const [service, setService] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const [consentOpen, setConsentOpen] = useState(false);
  const [to, setTo] = useState("");
  const end = useRef(null);

  const phones = [client.phone, ...(client.extra_phones || []).map((p) => p.value)].filter((p) => (p || "").replace(/\D/g, "").length >= 10);
  const booked = (jobs || []).some((j) => ACTIVE_JOB.includes(j.status));
  const consent = client.sms_consent || "unknown";
  const digits = (client.phone || "").replace(/[^\d+]/g, "");

  async function load() {
    const { data, error } = await supabase.from("messages").select("*").eq("customer_id", client.id).order("created_at");
    if (error) { setSetupErr(/messages|does not exist|schema cache/.test(error.message) ? setupMsg("014") : error.message); setMsgs([]); return; }
    setMsgs(data || []);
    if ((data || []).some((m) => m.direction === "in" && !m.read_at)) {
      await supabase.rpc("mark_messages_read", { p_customer: client.id });
      window.dispatchEvent(new Event(INBOX_READ));
      if (onRead) onRead();
    }
  }

  useEffect(() => {
    if (!cloud) { setReady(false); setMsgs([]); return; }
    textingReady(account).then(setReady);
    // saved quick replies, plus "On my way" and "Running late" if they aren't already there
    loadTemplates(account).then((t) => setTemplates([...t, ...STARTER_TEMPLATES.slice(0, 2).filter((s) => !t.some((x) => x.label.toLowerCase() === s.label.toLowerCase()))]));
    load();
    const ch = supabase.channel(`msgs-${client.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `customer_id=eq.${client.id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id, cloud]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs]);
  useEffect(() => { if (!to && phones[0]) setTo(phones[0]); }, [phones, to]);

  const lastIn = (msgs || []).filter((m) => m.direction === "in").slice(-1)[0];
  const replyWindow = lastIn && Date.now() - new Date(lastIn.created_at).getTime() <= 30 * 86400000;
  const canSendNow = consent === "yes" || replyWindow || (service && booked);

  async function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setErr("");
    const res = await sendText({ customerId: client.id, body, to, service });
    setSending(false);
    if (res.error) return setErr(res.error);
    setText("");
    setService(false);
    if (!client.sms_intro_sent && onClientChange) onClientChange({ sms_intro_sent: true });
    load();
  }

  // a text that didn't go through: send it again
  const [retrying, setRetrying] = useState(null);
  async function retry(m) {
    setRetrying(m.id); setErr("");
    const res = await sendText({ customerId: client.id, body: m.body, to: m.to_phone || to, service: true });
    setRetrying(null);
    if (res.error) setErr(res.error); else load();
  }
  // Twilio not connected: open Messages on this phone with the text filled in, and keep a copy in the thread
  async function sentFromPhone() {
    const body = text.trim();
    if (!body) return;
    const er = await logPhoneText(client.id, body, to);
    if (er) { setErr(er); return; }
    setText(""); setService(false);
    load();
  }

  if (!cloud) {
    return (
      <section className="panel"><p className="muted">Sign in to text clients from Crewly.</p>
        {digits && <a className="primary-sm" href={`sms:${digits}`}><MessageSquare size={16} /> Text from my phone</a>}
      </section>
    );
  }

  return (
    <div className={`cmsgs${inbox ? " inbox" : ""}`}>
      {/* consent */}
      <section className={`panel consent c-${consent}`}>
        {consent === "yes" && <ShieldCheck size={20} />}
        {consent === "no" && <ShieldOff size={20} />}
        {consent === "unknown" && <ShieldAlert size={20} />}
        <div className="grow">
          <b>{consent === "yes" ? "Text consent on file" : consent === "no" ? "Opted out of texts" : "No text consent on file"}</b>
          <span className="muted small">
            {consent === "yes" && [consentHowLabel(client.sms_consent_how), client.sms_consent_at && day(client.sms_consent_at)].filter(Boolean).join(" · ")}
            {consent === "no" && "They texted STOP or asked not to be texted. You can't text them until they text START."}
            {consent === "unknown" && (booked ? "You can still send service texts about their booked job, or reply within 30 days of their last text." : "Ask before texting. You can reply within 30 days if they text you first.")}
          </span>
        </div>
        {canWrite && <button className="ghost-sm" onClick={() => setConsentOpen(true)}>{consent === "unknown" ? "Record" : "Change"}</button>}
      </section>

      {setupErr && <p className="auth-msg">{setupErr}</p>}
      {ready === false && !setupErr && (
        <section className="panel setup-note">
          <AlertCircle size={18} />
          <div className="grow">
            <b>Texting from Crewly isn&rsquo;t set up yet</b>
            <span className="muted small">{inbox ? "Replies open your phone\u2019s Messages app with the text filled in, and a copy is kept here." : "Once your Twilio number is connected, texts and replies show here. For now, text from your phone."}</span>
          </div>
          {digits && !inbox && <a className="primary-sm" href={`sms:${digits}`}><MessageSquare size={16} /> Text</a>}
        </section>
      )}

      {/* thread */}
      <section className="panel thread">
        {msgs === null ? <div className="center-pad"><Loader2 className="spin" /></div> : msgs.length === 0 ? (
          <p className="muted center-pad">No texts with this client yet.</p>
        ) : (
          msgs.map((m, i) => {
            const newDay = i === 0 || day(msgs[i - 1].created_at) !== day(m.created_at);
            const failed = ["failed", "undelivered"].includes(m.status);
            return (
              <div key={m.id}>
                {newDay && <p className="thread-day">{day(m.created_at)}</p>}
                <div className={`bubble ${m.direction}${failed ? " failed" : ""}`}>
                  <p>{m.body}</p>
                  <span className="bubble-meta">
                    {time(m.created_at)}
                    {m.direction === "out" && m.ai && " · ✨ assistant"}
                    {m.direction === "out" && m.sent_by_name && !m.ai && ` · ${m.sent_by_name}`}
                    {m.direction === "out" && (failed ? <> · <AlertCircle size={11} /> Not delivered</> : m.status === "from_phone" ? " · from phone" : m.status === "delivered" ? <> · <CheckCheck size={12} /></> : <> · <Check size={12} /></>)}
                  </span>
                  {failed && ready && consent !== "no" && (
                    <button type="button" className="bubble-retry" disabled={retrying === m.id} onClick={() => retry(m)}>
                      {retrying === m.id ? <Loader2 size={13} className="spin" /> : "Tap to retry"}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={end} />
      </section>

      {/* composer */}
      {consent === "no" && inbox && <p className="muted small optout-note">Opted out. You can&rsquo;t text them until they text START.</p>}
      {(ready || (inbox && ready === false)) && consent !== "no" && (
        <form className={`panel composer${inbox ? " inbox-composer" : ""}`} onSubmit={send}>
          {templates.length > 0 && (
            <div className="tmpl-row">
              {templates.map((t) => (
                <button type="button" key={t.id || t.label} onClick={() => setText(fillTemplate(t.body, { client, company: account.company }))}>{t.label}</button>
              ))}
            </div>
          )}
          {phones.length > 1 && (
            <label className="mini-select to-pick">
              <span>To</span>
              <select value={to} onChange={(e) => setTo(e.target.value)}>{phones.map((p) => <option key={p}>{p}</option>)}</select>
            </label>
          )}
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={`Text ${client.name.split(" ")[0]}…`} maxLength={1200} />
          {consent === "unknown" && booked && !replyWindow && (
            <label className="svc-toggle"><input type="checkbox" checked={service} onChange={(e) => setService(e.target.checked)} /> About their booked job (service message)</label>
          )}
          {!client.sms_intro_sent && <p className="muted small">&ldquo;Reply STOP to opt out&rdquo; is added to your first text.</p>}
          {err && <p className="auth-msg">{err}</p>}
          {ready ? (
            <button className="primary-sm send-btn" disabled={sending || !text.trim() || !canSendNow || phones.length === 0}>
              {sending ? <Loader2 size={16} className="spin" /> : <><Send size={16} /> Send</>}
            </button>
          ) : (
            <a className={`primary-sm send-btn${!text.trim() || !canSendNow || phones.length === 0 ? " disabled" : ""}`}
              href={text.trim() && canSendNow && phones.length ? smsHref(to, text.trim()) : undefined}
              onClick={(e) => { if (!text.trim() || !canSendNow || !phones.length) { e.preventDefault(); return; } sentFromPhone(); }}>
              <MessageSquare size={16} /> Open in Messages
            </a>
          )}
          {!canSendNow && text.trim() && <p className="muted small">No text consent on file: you can reply within 30 days of their last text, or tick &ldquo;About their booked job&rdquo;.</p>}
          {phones.length === 0 && <p className="muted small">Add a mobile number to this client to text them.</p>}
        </form>
      )}

      {consentOpen && (
        <ConsentSheet client={client} onClose={() => setConsentOpen(false)}
          onSaved={(patch) => { setConsentOpen(false); if (onClientChange) onClientChange(patch); }} />
      )}
    </div>
  );
}

function ConsentSheet({ client, onClose, onSaved }) {
  const [choice, setChoice] = useState(client.sms_consent === "no" ? "no" : "yes");
  const [how, setHow] = useState(client.sms_consent_how && CONSENT_HOW.some((c) => c.key === client.sms_consent_how) ? client.sms_consent_how : "verbal");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true);
    const p_how = choice === "yes" ? how : "";
    const { error } = await supabase.rpc("set_sms_consent", { p_customer: client.id, p_consent: choice, p_how });
    setBusy(false);
    if (error) return setErr(/set_sms_consent|function/.test(error.message) ? setupMsg("014") : error.message);
    onSaved({ sms_consent: choice, sms_consent_how: p_how, sms_consent_at: new Date().toISOString() });
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Text consent">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Text consent</h2>
        <p className="muted small">Canada&rsquo;s anti-spam law (CASL) needs a client&rsquo;s OK before you text them anything that isn&rsquo;t about a job they booked.</p>
        <div className="lead-chips" role="radiogroup" style={{ marginTop: 12 }}>
          <button type="button" role="radio" aria-checked={choice === "yes"} className={choice === "yes" ? "on" : ""} onClick={() => setChoice("yes")}>Yes, they agreed</button>
          <button type="button" role="radio" aria-checked={choice === "no"} className={choice === "no" ? "on" : ""} onClick={() => setChoice("no")}>No texts</button>
        </div>
        {choice === "yes" && (
          <div className="field"><span>How did they agree?</span>
            <div className="lead-chips">
              {CONSENT_HOW.map((c) => (
                <button type="button" key={c.key} className={how === c.key ? "on" : ""} onClick={() => setHow(c.key)}>{c.label}</button>
              ))}
            </div>
          </div>
        )}
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" onClick={save} disabled={busy}>{busy ? <Loader2 size={20} className="spin" /> : "Save"}</button>
      </div>
    </div>
  );
}
