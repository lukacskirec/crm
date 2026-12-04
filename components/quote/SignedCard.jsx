"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, AlertTriangle, X, PenLine, FileSignature, Loader2, XCircle } from "lucide-react";
import { moneyIn } from "@/lib/quoteMath";
import { fmtStamp } from "@/components/PublicQuote";
import { loadSigning, reopenQuote, deviceOf } from "@/lib/signing";

// On a signed (or once-signed) quote: who signed, when, from what device, and whether it still matches.
export default function SignedCard({ q, canChange, onRef, onReopened }) {
  const [d, setD] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!q.id) return;
    loadSigning(q.id).then((r) => { setD(r); if (r.status && r.status.ref_code && onRef) onRef(r.status.ref_code, r.status.signed_at); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.id, q.status]);
  if (!d || (!d.records.length && !d.error)) return null;
  if (d.error) return q.status === "accepted" ? <p className="auth-msg">{d.error}</p> : null;
  const last = d.records[0];
  const signedRec = d.records.find((r) => r.action === "accepted");
  const matches = d.status && d.status.signed ? d.status.matches : true;
  const cur = q.currency || "CAD";

  return (
    <section className={`panel sc${q.status === "accepted" && !matches ? " bad" : ""}`}>
      {q.status === "accepted" && signedRec ? (
        <>
          <div className="sc-head"><ShieldCheck size={18} /><b className="grow">Signed</b><code>{signedRec.ref_code}</code></div>
          {signedRec.signature && <img className="sc-sig" src={signedRec.signature} alt={`Signature of ${signedRec.signed_name}`} />}
          <p className="sc-line"><b>{signedRec.signed_name}</b> · {fmtStamp(signedRec.signed_at)} · {deviceOf(signedRec.user_agent)}</p>
          {!matches && (
            <p className="sc-warn"><AlertTriangle size={15} /> This quote has changed since {signedRec.signed_name.split(" ")[0] || "the client"} signed it. It no longer matches what they approved.</p>
          )}
        </>
      ) : q.status === "declined" && last.action === "declined" ? (
        <div className="sc-head"><XCircle size={18} /><b className="grow">Declined {fmtStamp(last.signed_at)}</b><code>{last.ref_code}</code></div>
      ) : (
        <div className="sc-head"><FileSignature size={18} /><b className="grow">Signed before ({signedRec ? fmtStamp(signedRec.signed_at) : "declined"})</b>
          <small className="muted">Send it again for a new signature once you&rsquo;re done changing it.</small></div>
      )}
      <div className="row-actions" style={{ justifyContent: "flex-start" }}>
        <button className="ghost-sm" onClick={() => setSheet(true)}><FileSignature size={15} /> View signing record</button>
        {canChange && (q.status === "accepted" || q.status === "declined") && (
          <button className="ghost-sm" onClick={() => setConfirm(true)}><PenLine size={15} /> Change this quote</button>
        )}
      </div>
      {err && <p className="auth-msg">{err}</p>}

      {confirm && (
        <div className="dash-overlay" onClick={() => setConfirm(false)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-label="Change a signed quote">
            <div className="grab" />
            <h2><AlertTriangle size={18} style={{ verticalAlign: -3, marginRight: 6, color: "#fbbf24" }} />Change a {q.status === "accepted" ? "signed" : "declined"} quote?</h2>
            <p className="muted">{q.status === "accepted" ? `${q.signed_name || "The client"} signed this exact version. If you change it, it goes back to a draft and needs to be sent for signing again.` : "It goes back to a draft so you can change it and send it again."} The signing record stays saved either way.</p>
            {q.status === "accepted" && <p className="muted small">If a job was already created from this quote, update the job too.</p>}
            <div className="row-actions">
              <button className="ghost-sm" onClick={() => setConfirm(false)}>Keep it as is</button>
              <button className="primary-sm" disabled={busy} onClick={async () => {
                setBusy(true);
                const er = await reopenQuote(q.id);
                setBusy(false);
                setConfirm(false);
                if (er) return setErr(er);
                onReopened();
              }}>{busy ? <Loader2 size={15} className="spin" /> : "Change it and re-sign"}</button>
            </div>
          </div>
        </div>
      )}

      {sheet && (
        <div className="dash-overlay" onClick={() => setSheet(false)}>
          <div className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Signing record">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setSheet(false)} aria-label="Close"><X size={22} /></button>
            <h2>Signing record</h2>
            <p className="muted small">Saved when the client responded. It can&rsquo;t be changed or deleted by anyone.</p>
            <div className="sc-list">
              {d.records.map((r) => (
                <div key={r.id} className="sc-rec">
                  <div className="sc-head"><b className="grow">{r.action === "accepted" ? "Approved and signed" : "Declined"}</b><code>{r.ref_code}</code></div>
                  {r.signature && <img className="sc-sig" src={r.signature} alt="" />}
                  <dl>
                    <dt>Name typed</dt><dd>{r.signed_name || "—"}</dd>
                    <dt>Date and time</dt><dd>{fmtStamp(r.signed_at)}</dd>
                    <dt>Device</dt><dd>{deviceOf(r.user_agent)}</dd>
                    <dt>Network (IP)</dt><dd>{r.ip || "Not recorded"}</dd>
                    <dt>Total</dt><dd>{r.total != null ? moneyIn(r.total, cur) : "—"}</dd>
                    <dt>Add-ons chosen</dt><dd>{(r.chosen_optional || []).length ? ((r.snapshot && r.snapshot.items) || []).filter((it) => (r.chosen_optional || []).includes(it.id)).map((it) => it.description).join(", ") : "None"}</dd>
                    <dt>Fingerprint</dt><dd className="sc-hash">{r.content_hash}</dd>
                    <dt>Browser</dt><dd className="sc-ua">{r.user_agent || "—"}</dd>
                  </dl>
                </div>
              ))}
            </div>
            <small className="muted">The fingerprint is a code made from the exact items, prices, terms and payment schedule the client saw. If anything changes, the quote&rsquo;s code changes too.</small>
          </div>
        </div>
      )}
    </section>
  );
}
