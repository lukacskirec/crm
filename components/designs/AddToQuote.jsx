"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { X, Loader2, FileText, Plus, Check, ListPlus, Image as ImageIcon, RefreshCw } from "lucide-react";
import { money } from "@/lib/quoteMath";
import { openQuotes, uploadQuotePicture, attachToQuote, layoutCaption, quoteName, bestPictureBlob, loadRenders } from "@/components/designs/designPictures";

// "Add to quote": pick one of the client's open quotes (or a new one), then picture only or picture + parts.
// getBlob() = the picture to add (defaults to the design's best picture: plan sheet → chosen render → drawing).
export default function AddToQuote({ account, design, clientName, getBlob, onAdded, onClose }) {
  const router = useRouter();
  const [quotes, setQuotes] = useState(null);
  const [needsSql, setNeedsSql] = useState(false);
  const [pick, setPick] = useState(null); // a quote, or "new"
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null); // the quote it was added to

  useEffect(() => {
    if (!design.customer_id) { setQuotes([]); return; }
    openQuotes(design.customer_id).then(({ list, needsSql: n }) => { setQuotes(list); setNeedsSql(n); });
  }, [design.customer_id]);

  const already = pick && pick !== "new" && (pick.design_photos || []).some((p) => p.design_id === design.id);
  const blob = async () => (getBlob ? getBlob() : (await bestPictureBlob(design, (await loadRenders([design.id]))[design.id] || [])).blob);

  async function go(withLines) {
    setBusy(withLines ? "lines" : "pic"); setErr("");
    try {
      const path = await uploadQuotePicture(account, design, await blob());
      if (pick === "new") {
        const qs = new URLSearchParams({ customer: design.customer_id, design: design.id, dphoto: path, dcaption: layoutCaption(design) });
        if (!withLines) qs.set("nolines", "1");
        router.push(`/quotes/new?${qs}`);
        return;
      }
      await attachToQuote(pick, design, path);
      onAdded && onAdded(pick);
      if (withLines) { router.push(`/quotes/${pick.id}?addDesign=${design.id}`); return; }
      setDone(pick);
    } catch (e) { setErr(e.message || "Couldn't add it."); }
    setBusy("");
  }

  return createPortal(
    <div className="dash-overlay" onClick={busy ? undefined : onClose}>
      <div className="dash-sheet glass atq-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add to quote">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close" disabled={!!busy}><X size={22} /></button>
        <h2><FileText size={19} /> Add to quote</h2>
        {err && <p className="auth-msg">{err}</p>}
        {needsSql && <p className="auth-msg">Run database update 060 to put layout pictures on quotes (Settings → Setup &amp; updates).</p>}
        {done ? (
          <div className="atq-done">
            <p className="auth-msg ok"><Check size={16} /> Added to {quoteName(done)}.</p>
            <div className="atq-acts">
              <Link className="primary-sm" href={`/quotes/${done.id}`} data-act="open-quote"><FileText size={15} /> Open quote</Link>
              <button className="ghost-sm" onClick={onClose}>Done</button>
            </div>
          </div>
        ) : !pick ? (
          <>
            <p className="muted small">Which of {clientName ? `${clientName}'s` : "the client's"} quotes? The picture goes on it with &ldquo;{layoutCaption(design)}&rdquo;.</p>
            {quotes === null ? <Loader2 className="spin" /> : (
              <ul className="atq-list">
                {quotes.map((q) => {
                  const on = (q.design_photos || []).some((p) => p.design_id === design.id);
                  return (
                    <li key={q.id}><button onClick={() => setPick(q)} data-act="pick-quote">
                      <FileText size={18} />
                      <span className="grow"><b>{quoteName(q)}</b><em>{q.status === "draft" ? "Draft" : "Sent"} · {new Date(q.created_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}{on ? " · has this layout" : ""}</em></span>
                      <span className="atq-amt">{money(q.total)}</span>
                    </button></li>
                  );
                })}
                <li><button onClick={() => setPick("new")} className="atq-new" disabled={!design.customer_id} data-act="new-quote"><Plus size={18} /><span className="grow"><b>New quote</b><em>{design.customer_id ? `For ${clientName || "this client"}` : "This design has no client"}</em></span></button></li>
                {quotes.length === 0 && <li className="muted small">No open quotes for {clientName || "this client"} yet.</li>}
              </ul>
            )}
          </>
        ) : (
          <>
            <p className="atq-for">{pick === "new" ? <>A <b>new quote</b> for {clientName || "the client"}</> : <><b>{quoteName(pick)}</b>{already ? " already has this layout." : ""}</>}
              {" "}<button className="link" onClick={() => setPick(null)} disabled={!!busy}>Change</button></p>
            <p className="muted">{already ? "Update the picture on it?" : "Also add the parts and equipment as line items?"}</p>
            {already ? (
              <div className="atq-acts">
                <button className="primary-sm" onClick={() => go(false)} disabled={!!busy} data-act="update-picture">{busy ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />} Update the picture</button>
                <button className="ghost-sm" onClick={() => go(true)} disabled={!!busy} data-act="update-and-lines"><ListPlus size={15} /> Update and add the parts</button>
              </div>
            ) : (
              <div className="atq-acts">
                <button className="primary-sm" onClick={() => go(true)} disabled={!!busy} data-act="with-lines">{busy === "lines" ? <Loader2 size={15} className="spin" /> : <ListPlus size={15} />} Yes, add the parts</button>
                <button className="ghost-sm" onClick={() => go(false)} disabled={!!busy} data-act="picture-only">{busy === "pic" ? <Loader2 size={15} className="spin" /> : <ImageIcon size={15} />} Just the picture</button>
              </div>
            )}
            <p className="muted small">The parts use your price book prices where the names match, with the brands from Equipment.</p>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
