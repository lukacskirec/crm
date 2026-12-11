"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { StickyNote, PenLine, Banknote, Loader2, X, Clock, AlertTriangle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import SignatureInput from "@/components/SignatureInput";
import { sendOrSave, listOutbox, readPack, isOffline, isNetError, OUTBOX_EVENT } from "@/lib/offline";

const METHODS = [["cash", "Cash"], ["cheque", "Cheque"], ["etransfer", "e-Transfer"], ["other", "Other"]];
const when = (t) => new Date(t).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
const money = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// What the crew records on a job: notes, the client's sign-off, and money collected on site.
// All three work with no signal (saved on the phone, sent in order later). Needs database update 056.
export default function JobFieldLog({ account, job, canAdd = true }) {
  const manager = isManager(account);
  const [rows, setRows] = useState(null);
  const [pending, setPending] = useState([]);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState(""); // note | signature | payment
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    let list = null;
    if (!isOffline()) {
      const { data, error } = await supabase.from("job_field_notes").select("*").eq("job_id", job.id).order("happened_at");
      if (error && /job_field_notes|schema cache|does not exist/i.test(error.message || "")) { setMissing(true); setRows([]); return; }
      if (!error) list = data || [];
      else if (!isNetError(error)) list = [];
    }
    if (list === null) { const pack = await readPack(account); list = pack ? pack.fieldNotes.filter((n) => n.job_id === job.id) : []; }
    setRows(list);
    setPending((await listOutbox()).filter((i) => i.type === "field" && i.jobId === job.id));
  }, [account, job.id]);
  useEffect(() => {
    load();
    window.addEventListener(OUTBOX_EVENT, load);
    return () => window.removeEventListener(OUTBOX_EVENT, load);
  }, [load]);

  if (!rows) return null;
  if (missing) return manager ? <section className="panel"><h2 className="card-label">From the field</h2><p className="muted small">Crew notes, client sign-off and paid on site need database update 056.</p></section> : null;

  const shown = [
    ...rows.map((r) => ({ ...r, at: r.happened_at })),
    ...pending.map((i) => ({ id: i.id, ...i.payload, by_name: i.userName, at: i.at, waiting: i.status === "failed" ? "failed" : "waiting" })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const signed = shown.some((r) => r.kind === "signature");

  return (
    <section className="panel jfl">
      <h2 className="card-label">From the field</h2>
      {msg && <p className="auth-msg">{msg}</p>}
      {shown.length === 0 ? <p className="muted small">No notes yet.</p> : (
        <ul className="jfl-list">
          {shown.map((r) => (
            <li key={r.id} className={`jfl-${r.kind}`}>
              <span className="jfl-ico">{r.kind === "payment" ? <Banknote size={16} /> : r.kind === "signature" ? <PenLine size={16} /> : <StickyNote size={16} />}</span>
              <span className="grow">
                {r.kind === "payment" && <b>Paid on site: {money(r.amount)} {(METHODS.find((m) => m[0] === r.method) || [0, r.method])[1].toLowerCase()}</b>}
                {r.kind === "signature" && <b>Signed off by {r.signer_name || "the client"}</b>}
                {r.body && <span className="jfl-body">{r.body}</span>}
                {r.kind === "signature" && r.signature && <img className="jfl-sig" src={r.signature} alt={`Signature of ${r.signer_name || "the client"}`} />}
                <small>
                  {r.waiting === "waiting" && <><Clock size={11} /> Saved on this phone · </>}
                  {r.waiting === "failed" && <><AlertTriangle size={11} /> Couldn&rsquo;t sync · </>}
                  {r.by_name || "Crew"} · {when(r.at)}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <div className="jfl-acts">
          <button className="ghost-sm" onClick={() => setForm("note")}><StickyNote size={15} /> Add a note</button>
          {!signed && <button className="ghost-sm" onClick={() => setForm("signature")}><PenLine size={15} /> Client sign-off</button>}
          <button className="ghost-sm" onClick={() => setForm("payment")}><Banknote size={15} /> Paid on site</button>
        </div>
      )}
      {form && <FieldForm account={account} job={job} kind={form} onClose={(r) => { setForm(""); if (r && r.queued) setMsg("Saved on this phone. It sends by itself when there's signal."); else if (r) setMsg(""); load(); }} />}
    </section>
  );
}

function FieldForm({ account, job, kind, onClose }) {
  const [body, setBody] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [signer, setSigner] = useState("");
  const [sig, setSig] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const title = { note: "Add a note", signature: "Client sign-off", payment: "Paid on site" }[kind];

  async function save(e) {
    e.preventDefault();
    if (kind === "note" && !body.trim()) return setErr("Write a note.");
    if (kind === "payment" && !(Number(amount) > 0)) return setErr("Enter the amount collected.");
    if (kind === "signature" && (!signer.trim() || !sig)) return setErr("Add the client's name and signature.");
    setBusy(true); setErr("");
    const payload = { job: job.id, kind, name: job.customer_name || "", body: body.trim(),
      ...(kind === "payment" ? { amount: Math.round(Number(amount) * 100) / 100, method } : {}),
      ...(kind === "signature" ? { signer_name: signer.trim(), signature: sig } : {}) };
    const r = await sendOrSave(account, "field", payload);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    onClose(r);
  }

  // on top of everything (job cards use frosted glass, which would otherwise trap the sheet inside the card)
  return createPortal(
    <div className="dash-overlay" onClick={() => onClose(null)}>
      <form className="dash-sheet glass jfl-sheet" onClick={(e) => e.stopPropagation()} onSubmit={save} role="dialog" aria-label={title}>
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={() => onClose(null)} aria-label="Close"><X size={22} /></button>
        <h2>{title}</h2>
        <p className="muted small">{job.customer_name || "This job"}{isOffline() ? " · No signal: this is saved on your phone and sent later." : ""}</p>
        {kind === "payment" && (
          <>
            <label className="field"><span>Amount collected</span><input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0.00" autoFocus /></label>
            <div className="jfl-methods" role="radiogroup" aria-label="How they paid">
              {METHODS.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={method === k} className={method === k ? "on" : ""} onClick={() => setMethod(k)}>{l}</button>)}
            </div>
            <p className="muted small">The office gets a heads-up so they can mark the invoice paid.</p>
          </>
        )}
        {kind === "signature" && (
          <>
            <label className="field"><span>Client&rsquo;s name</span><input value={signer} onChange={(e) => setSigner(e.target.value)} placeholder={job.customer_name || ""} autoFocus /></label>
            <SignatureInput name={signer} onChange={setSig} />
            <p className="muted small">By signing, the client agrees the work is done.</p>
          </>
        )}
        <label className="field"><span>{kind === "note" ? "Note" : "Note (optional)"}</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={kind === "note" ? 4 : 2} maxLength={4000} autoFocus={kind === "note"}
            placeholder={kind === "note" ? "e.g. Zone 4 head replaced, backflow tested OK" : kind === "payment" ? "e.g. Cheque #102" : ""} /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : null} Save</button>
      </form>
    </div>,
    document.body,
  );
}
