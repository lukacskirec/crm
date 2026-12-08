"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, X, MessageSquare, Mail, Copy, Check, Send, CheckCircle2, AlertTriangle, ChevronRight } from "lucide-react";
import { smsHref, mailHref } from "@/lib/sales";
import { fillConfirm, pickTemplate, whenText, confirmState, sentLabel } from "@/lib/confirmMath";
import { loadClientContact, recordConfirmation } from "@/lib/confirmations";
import { sendEmail } from "@/lib/email";
import { copyText } from "@/lib/copy";

const isTouch = () => typeof window !== "undefined" && ("ontouchstart" in window || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches));

// The small "Confirmed ✓" / "Date changed" tag used in the popup, job page and list rows.
export function ConfirmTag({ job, onResend, compact }) {
  const st = confirmState(job);
  if (st === "none") return null;
  if (st === "stale") {
    return onResend
      ? <button type="button" className="cf-tag stale" onClick={onResend}><AlertTriangle size={14} /> Date changed – resend confirmation?</button>
      : <span className="cf-tag stale"><AlertTriangle size={13} /> {compact ? "Date changed" : "Date changed since confirming"}</span>;
  }
  return <span className="cf-tag ok"><CheckCircle2 size={13} /> Confirmed{compact ? "" : ` ✓ ${sentLabel(job.confirmation_sent_at)}`}</span>;
}

// Send a booking confirmation by text, email or both.
// ready: { sms, email } — true when a service can send for us; otherwise the phone's Messages / Mail opens filled in.
export default function ConfirmSheet({ job, account, confirm, serviceLabel, ready, onClose, onSent, step }) {
  const [client, setClient] = useState(undefined);
  const [use, setUse] = useState({ sms: false, email: false });
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState({});
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const company = account && account.company;
  const touch = useMemo(isTouch, []);

  useEffect(() => {
    let live = true;
    setClient(undefined); setDone({}); setMsg("");
    loadClientContact(job.customer_id).then((c) => {
      if (!live) return;
      setClient(c);
      const tpl = pickTemplate(confirm, job.service);
      const ctx = { job, client: c, company, service: serviceLabel, window: (confirm && confirm.window) || "" };
      setBody(fillConfirm(tpl.text, ctx));
      setSubject(fillConfirm(tpl.subject, ctx));
      setUse({ sms: !!(c && c.phone && c.sms_consent !== "no"), email: !!(c && c.email) });
    });
    return () => { live = false; };
  }, [job.id, confirm, company, serviceLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  const phone = client && client.phone;
  const email = client && client.email;
  const optedOut = client && client.sms_consent === "no";
  const emailBody = `${(company && company.name) || ""}\n\n${body}`.trim();
  const sends = (chs) => chs.map((ch) => (ch === "sms" ? { channel: "sms", to: phone, body } : { channel: "email", to: email, subject, body: emailBody }));

  // send now: texts through the queue (Twilio), email straight from the app (Resend), then mark the job
  async function sendNow(chs) {
    setBusy(chs.join("+")); setMsg("");
    if (chs.includes("email")) {
      const r = await sendEmail({ to: email, subject, text: body });
      if (r.error) { setBusy(""); setMsg(r.error); return; }
    }
    const texts = chs.filter((c) => c === "sms");
    if (texts.length) { const ok = await record(texts, "queue", true); if (!ok) return; }
    if (chs.includes("email")) await record(["email"], "device", true, "Emailed from the app.");
    setBusy("");
  }
  async function record(chs, via, keepBusy, note) {
    if (!keepBusy) setBusy(chs.join("+"));
    setMsg("");
    const { result, error } = await recordConfirmation(job.id, sends(chs), via);
    if (!keepBusy) setBusy("");
    if (error) { setBusy(""); setMsg(error); return false; }
    setDone((d) => { const next = { ...d }; chs.forEach((c) => { next[c] = via; }); return next; });
    onSent && onSent({ confirmation_sent_at: result.sent_at, confirmation_channel: result.channel, confirmation_for: result.for, confirmation_sent_by: account.user && account.user.id });
    setMsg(note ? `${note} Marked as confirmed ✓ ${sentLabel(result.sent_at)}.` : via === "queue" ? "Sent. The client gets it in the next few minutes." : `Marked as confirmed ✓ ${sentLabel(result.sent_at)}.`);
    return true;
  }
  async function copy() {
    if (await copyText(body)) { setCopied(true); setTimeout(() => setCopied(false), 2000); } else setMsg("Couldn't copy here. Select the message and copy it yourself.");
  }

  const chosen = ["sms", "email"].filter((c) => use[c]);
  const queueAll = chosen.length > 0 && chosen.every((c) => ready && ready[c]);
  const prior = confirmState(job);

  return (
    <div className="dash-overlay cf-overlay" onClick={onClose}>
      <div className="dash-sheet glass cf-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Send confirmation">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Send confirmation{step ? <small className="muted"> · {step}</small> : null}</h2>
        <p className="muted small cf-when">{job.customer_name || "Job"} · {whenText(job, (confirm && confirm.window) || "").replace(/^on /, "") || "Not booked yet"}</p>
        {prior !== "none" && <ConfirmTag job={job} />}

        {!job.scheduled_on ? <p className="auth-msg">Book a date for this job first, then send the confirmation.</p>
          : !job.customer_id ? <p className="auth-msg">This job isn&rsquo;t linked to a client, so there&rsquo;s no one to send it to.</p>
          : client === undefined ? <div className="center-pad"><Loader2 className="spin" /></div>
          : !client ? <p className="auth-msg">Couldn&rsquo;t load this client.</p>
          : (
            <>
              <div className="cf-to">
                <b>{client.name || job.customer_name}</b>
                <label className={`cf-ch${!phone || optedOut ? " off" : ""}`}>
                  <input type="checkbox" checked={use.sms} disabled={!phone || optedOut} onChange={(e) => setUse({ ...use, sms: e.target.checked })} />
                  <MessageSquare size={16} /><span className="grow">Text{phone ? <small className="muted"> {phone}</small> : null}</span>
                  {!phone ? <><small className="muted">No phone on file</small><Link className="link small" href={`/customers/${client.id}`}>Add</Link></>
                    : optedOut ? <small className="muted">Opted out of texts</small> : null}
                  {done.sms && <Check size={16} className="cf-done" />}
                </label>
                <label className={`cf-ch${!email ? " off" : ""}`}>
                  <input type="checkbox" checked={use.email} disabled={!email} onChange={(e) => setUse({ ...use, email: e.target.checked })} />
                  <Mail size={16} /><span className="grow">Email{email ? <small className="muted"> {email}</small> : null}</span>
                  {!email && <><small className="muted">No email on file</small><Link className="link small" href={`/customers/${client.id}`}>Add</Link></>}
                  {done.email && <Check size={16} className="cf-done" />}
                </label>
              </div>

              {use.email && (
                <label className="field"><span>Email subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
              )}
              <label className="field"><span>Message</span>
                <textarea rows={7} value={body} onChange={(e) => setBody(e.target.value)} spellCheck />
              </label>
              {use.email && <small className="muted cf-note">The email starts with {(company && company.name) || "your company name"} at the top.</small>}

              <div className="cf-actions">
                {queueAll ? (
                  <button className="abtn" disabled={!!busy || !body.trim()} onClick={() => sendNow(chosen)}>
                    {busy ? <Loader2 size={18} className="spin" /> : <Send size={18} />} Send now
                  </button>
                ) : (
                  <>
                    {use.sms && (ready && ready.sms
                      ? <button className="abtn" disabled={!!busy || !body.trim()} onClick={() => sendNow(["sms"])}>{busy === "sms" ? <Loader2 size={18} className="spin" /> : <Send size={18} />} Send text now</button>
                      : <a className={`abtn${!body.trim() ? " disabled" : ""}`} href={smsHref(phone, body)} onClick={() => record(["sms"], "device")}><MessageSquare size={18} /> {done.sms ? "Open in Messages again" : "Open in Messages"}</a>)}
                    {use.email && (ready && ready.email
                      ? <button className={`abtn${use.sms ? " ghost" : ""}`} disabled={!!busy || !body.trim()} onClick={() => sendNow(["email"])}>{busy === "email" ? <Loader2 size={18} className="spin" /> : <Send size={18} />} {done.email ? "Email again" : "Send email now"}</button>
                      : <a className={`abtn${use.sms ? " ghost" : ""}${!body.trim() ? " disabled" : ""}`} href={mailHref(email, subject, emailBody)} onClick={() => record(["email"], "device")}><Mail size={18} /> {done.email ? "Open in Mail again" : "Open in Mail"}</a>)}
                  </>
                )}
                {!touch && <button className="ghost-sm" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy message"}</button>}
              </div>
              {!chosen.length && <p className="muted small">Tick Text or Email to send.</p>}
              {chosen.length > 0 && !queueAll && <p className="muted small">{use.sms && !(ready && ready.sms) ? "Your phone’s Messages app opens with the text filled in. Just tap send." : ""}{use.email && !(ready && ready.email) ? " Your Mail app opens with the email filled in until email is connected." : ""}{use.email && ready && ready.email ? " The email sends straight from the app." : ""}</p>}
            </>
          )}
        {msg && <p className="muted small cf-msg">{msg}</p>}
        {step && <div className="row-actions"><button className="primary-sm" onClick={onClose}>Next <ChevronRight size={15} /></button></div>}
      </div>
    </div>
  );
}
