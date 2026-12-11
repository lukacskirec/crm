"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Trash2 } from "lucide-react";
import { deleteDesign } from "@/lib/designs";

// "Delete 'Front & back yard' for Linda?" — removes the drawing, its AI renders and the saved plan sheet,
// and the shared link stops working. onDone() after it's gone.
export default function DeleteDesign({ account, design, clientName, onDone, onClose }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const e = await deleteDesign(account, design);
    if (e) { setErr(e); setBusy(false); return; }
    onDone();
  }
  return createPortal(
    <div className="dash-overlay" onClick={busy ? undefined : onClose}>
      <div className="dash-sheet glass dd-sheet" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-labelledby="dd-h" aria-describedby="dd-p">
        <div className="grab" />
        <h2 id="dd-h">Delete &ldquo;{design.name || "Sprinkler layout"}&rdquo;{clientName ? ` for ${clientName}` : ""}?</h2>
        <p id="dd-p" className="muted">This removes the drawing, its AI renders and the plan sheet{design.share_token ? ", and the link you shared stops working" : ""}. It can&rsquo;t be undone.</p>
        {err && <p className="auth-msg">{err}</p>}
        <div className="dd-acts">
          <button className="ghost-sm" onClick={onClose} disabled={busy}>Keep it</button>
          <button className="danger-btn" onClick={go} disabled={busy} data-act="confirm-delete">{busy ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} Delete design</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
