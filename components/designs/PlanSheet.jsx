"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Download, FileDown, UserCheck, Check, FileImage, FileText, Plus, Trash2, ListChecks } from "lucide-react";
import AddToQuote from "@/components/designs/AddToQuote";
import { loadTemplates } from "@/lib/quotePresentation";
import { mediaUrl } from "@/lib/quoteBuilder";
import { composePlanSheet, pdfFromCanvas, saveFile, saveToClient, toBlob, fileName, summaryRows } from "@/lib/designSheet";

// The finished picture: the AI render with labels and coverage, plus the title, client, zones and parts table.
export default function PlanSheet({ account, design, renderUrl, client, address, opts, onSaved, onClose, onData = null }) {
  // the lines on the sheet: tick any off, add your own (they show on the plan sheet, the client's copy and the quote)
  const lines = (design.data && design.data.sheetLines) || {};
  const [linesOpen, setLinesOpen] = useState(false);
  const [newLine, setNewLine] = useState({ label: "", value: "" });
  const setLines = (patch) => onData && onData((d) => ({ ...d, sheetLines: { off: [], extra: [], ...(d.sheetLines || {}), ...patch } }));
  const toggleLine = (label) => { const off = new Set(lines.off || []); off.has(label) ? off.delete(label) : off.add(label); setLines({ off: [...off] }); };
  const addLine = () => { const l = newLine.label.trim().slice(0, 60); if (!l) return; setLines({ extra: [...(lines.extra || []), { id: Math.random().toString(36).slice(2, 9), label: l, value: newLine.value.trim().slice(0, 80) }] }); setNewLine({ label: "", value: "" }); };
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
  }, [JSON.stringify(lines)]);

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
        {onData && (
          <div className="ps-lines">
            <button className="ghost-sm" onClick={() => setLinesOpen((o) => !o)} aria-expanded={linesOpen} data-act="ps-lines"><ListChecks size={15} /> Lines on the sheet{(lines.off || []).length || (lines.extra || []).length ? ` (${(lines.off || []).length} off, ${(lines.extra || []).length} added)` : ""}</button>
            {linesOpen && (
              <div className="ps-lines-box" data-act="ps-lines-box">
                <p className="muted small">Tick off what shouldn&rsquo;t show, add your own. This also changes the client&rsquo;s copy and the quote.</p>
                {summaryRows(design, { all: true }).filter(([l]) => !l.startsWith("  ") && !(lines.extra || []).some((x) => x.label === l)).map(([l, v]) => (
                  <label key={l} className="ps-line">
                    <input type="checkbox" checked={!(lines.off || []).includes(l)} onChange={() => toggleLine(l)} data-act={`ps-line-${l.replace(/[^\w]+/g, "-")}`} />
                    <span><b>{l}</b> <span className="muted small">{v}</span></span>
                  </label>
                ))}
                {(lines.extra || []).map((x) => (
                  <div key={x.id} className="ps-line extra">
                    <span><b>{x.label}</b> <span className="muted small">{x.value}</span></span>
                    <button className="icon-plain del" onClick={() => setLines({ extra: lines.extra.filter((y) => y.id !== x.id) })} aria-label={`Remove ${x.label}`} data-act="ps-line-del"><Trash2 size={15} /></button>
                  </div>
                ))}
                <div className="ps-add">
                  <input value={newLine.label} onChange={(e) => setNewLine((n) => ({ ...n, label: e.target.value }))} placeholder="Add a line, e.g. Rain sensor" style={{ fontSize: 16 }} data-act="ps-add-label" />
                  <input value={newLine.value} onChange={(e) => setNewLine((n) => ({ ...n, value: e.target.value }))} placeholder="Details, e.g. Hunter Mini-Clik" style={{ fontSize: 16 }} data-act="ps-add-value"
                    onKeyDown={(e) => { if (e.key === "Enter") addLine(); }} />
                  <button className="ghost-sm" onClick={addLine} disabled={!newLine.label.trim()} data-act="ps-add"><Plus size={14} /> Add</button>
                </div>
              </div>
            )}
          </div>
        )}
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
