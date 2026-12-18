"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { MoreHorizontal, ExternalLink, Copy, Trash2, Loader2, X, FileText } from "lucide-react";
import AddToQuote from "@/components/designs/AddToQuote";
import { duplicateDesign } from "@/lib/designs";
import DeleteDesign from "@/components/designs/DeleteDesign";
import { studioOf } from "@/lib/studios";

// The "…" on a design in a list: Open, Duplicate, Delete. onChanged() after a copy or delete so the list reloads.
export default function DesignMenu({ account, design, clientName, from, canWrite, onChanged }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [del, setDel] = useState(false);
  const [toQuote, setToQuote] = useState(false);
  const [err, setErr] = useState("");
  const btn = useRef(null);
  const [at, setAt] = useState(null);

  useEffect(() => {
    if (!open) return;
    const r = btn.current.getBoundingClientRect();
    setAt({ top: Math.min(window.innerHeight - 170, r.bottom + 6), right: Math.max(8, window.innerWidth - r.right) });
    const close = () => setOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);

  const href = `/designs/${design.id}${from ? `?from=${from}` : ""}`;
  async function dup() {
    setBusy("dup"); setErr("");
    try { await duplicateDesign(account, design); setOpen(false); onChanged && onChanged(); }
    catch (e) { setErr(e.message || "Couldn't copy it."); }
    setBusy("");
  }

  return (
    <>
      <button ref={btn} type="button" className="icon-plain ds-more" data-tour="ds-menu" aria-label={`More for ${design.name}`} aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}><MoreHorizontal size={20} /></button>
      {open && at && createPortal(
        <div className="ds-menu-layer" onClick={() => setOpen(false)}>
          <div className="ds-menu glass" role="menu" style={{ top: at.top, right: at.right }} onClick={(e) => e.stopPropagation()}>
            <button role="menuitem" onClick={() => { setOpen(false); router.push(href); }}><ExternalLink size={16} /> Open</button>
            {canWrite && account.mode === "cloud" && design.customer_id && studioOf(design) === "sprinkler" && <button role="menuitem" onClick={() => { setOpen(false); setToQuote(true); }}><FileText size={16} /> Add to quote</button>}
            {canWrite && <button role="menuitem" onClick={dup} disabled={!!busy}>{busy === "dup" ? <Loader2 size={16} className="spin" /> : <Copy size={16} />} Duplicate</button>}
            {canWrite && <button role="menuitem" className="danger" onClick={() => { setOpen(false); setDel(true); }}><Trash2 size={16} /> Delete</button>}
            {err && <p className="auth-msg small">{err}</p>}
          </div>
        </div>, document.body)}
      {toQuote && <AddToQuote account={account} design={design} clientName={clientName} onClose={() => setToQuote(false)} onAdded={() => onChanged && onChanged()} />}
      {del && <DeleteDesign account={account} design={design} clientName={clientName} onClose={() => setDel(false)} onDone={() => { setDel(false); onChanged && onChanged(); }} />}
    </>
  );
}

// Full-screen view of a saved plan sheet (tap the thumbnail on the client's Designs list).
export function SheetViewer({ url, title, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="sv" role="dialog" aria-label={title} onClick={onClose}>
      <button className="sf-round sv-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
      <img src={url} alt={title} onClick={(e) => e.stopPropagation()} />
    </div>,
    document.body,
  );
}
