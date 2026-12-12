"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Download, FileDown, UserCheck, Check, FileImage, FileText } from "lucide-react";
import AddToQuote from "@/components/designs/AddToQuote";
import { loadTemplates } from "@/lib/quotePresentation";
import { mediaUrl } from "@/lib/quoteBuilder";
import { composePlanSheet, pdfFromCanvas, saveFile, saveToClient, toBlob, fileName } from "@/lib/designSheet";

// The finished picture: the AI render with labels and coverage, plus the title, client, zones and parts table.
export default function PlanSheet({ account, design, renderUrl, client, address, opts, onSaved, onClose }) {
  const [canvas, setCanvas] = useState(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [onClient, setOnClient] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const cloud = account && account.mode === "cloud";

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        let logoUrl = "", color = "#2563eb";
        if (cloud) {
          const ts = await loadTemplates();
          const t = ts.find((x) => x.is_default) || ts[0];
          if (t) { if (t.logo_path) logoUrl = mediaUrl(t.logo_path); if (t.color) color = t.color; }
        }
        const c = await composePlanSheet({ design, renderUrl, client, address, company: account.company && account.company.name, logoUrl, color, opts });
        if (!live) return;
        setCanvas(c);
        setPreview(c.toDataURL("image/jpeg", 0.85));
      } catch (e) {
        if (live) setErr(e.message || "Couldn't make the plan sheet.");
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function png() {
    setBusy("png"); setMsg("");
    const r = await saveFile(await toBlob(canvas, "image/png"), fileName(design, "plan", "png"));
    setBusy(""); if (r === "downloaded") setMsg("Downloaded.");
  }
  async function pdf() {
    setBusy("pdf"); setMsg("");
    const r = await saveFile(await pdfFromCanvas(canvas), fileName(design, "plan", "pdf"));
    setBusy(""); if (r === "downloaded") setMsg("PDF downloaded.");
  }
  async function toClient() {
    setBusy("save"); setMsg(""); setErr("");
    try {
      const { path, photo } = await saveToClient(account, design, await toBlob(canvas, "image/jpeg", 0.9));
      onSaved(path);
      setOnClient(true);
      setMsg(`It's on ${client ? `${client}'s` : "the client's"} Designs list${photo ? " and the job site photos" : ""}, and on the shared link.`);
    } catch (e) { setErr(e.message || "Couldn't save it."); }
    setBusy("");
  }

  return createPortal(
    <div className="dash-overlay ps-overlay" onClick={busy || quoteOpen ? undefined : onClose}>
      <div className="dash-sheet glass ps-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Plan sheet">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close" disabled={!!busy}><X size={22} /></button>
        <h2><FileImage size={20} /> Plan sheet</h2>
        <p className="muted small">The render with your labels and coverage, the zones and the parts table, ready to send or print.</p>
        {err && <p className="auth-msg">{err}</p>}
        {preview ? <img className="ps-img" src={preview} alt="Plan sheet preview" /> : !err && <div className="ps-wait"><Loader2 className="spin" /> Putting it together&hellip;</div>}
        <div className="ps-acts">
          <button className="ghost-sm" onClick={png} disabled={!canvas || !!busy} data-act="png">{busy === "png" ? <Loader2 size={15} className="spin" /> : <Download size={15} />} PNG</button>
          <button className="ghost-sm" onClick={pdf} disabled={!canvas || !!busy} data-act="pdf">{busy === "pdf" ? <Loader2 size={15} className="spin" /> : <FileDown size={15} />} PDF</button>
          {cloud && (onClient
            ? <span className="dr-chosen" data-act="on-client"><Check size={15} /> On {client ? `${client.split(" ")[0]}'s` : "the client's"} designs</span>
            : <button className="primary-sm" onClick={toClient} disabled={!canvas || !!busy} data-act="save">{busy === "save" ? <Loader2 size={15} className="spin" /> : <UserCheck size={15} />} Add to client&rsquo;s designs</button>)}
          {cloud && design.customer_id && <button className="ghost-sm" onClick={() => setQuoteOpen(true)} disabled={!canvas || !!busy} data-act="quote"><FileText size={15} /> Add to quote</button>}
        </div>
        {msg && <p className="auth-msg ok"><Check size={15} /> {msg}</p>}
      </div>
      {quoteOpen && canvas && <AddToQuote account={account} design={design} clientName={client} onClose={() => setQuoteOpen(false)} getBlob={() => toBlob(canvas, "image/jpeg", 0.9)} />}
    </div>,
    document.body,
  );
}
