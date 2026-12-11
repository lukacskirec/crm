"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Copy, Check, Share2, MessageSquare, Eye, Link2Off, ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { copyText } from "@/lib/copy";
import { shareLink, newShareToken } from "@/lib/designs";
import { setupMsg } from "@/lib/dbUpdates";

// Share with client: a link (/d/<token>) where the client sees the AI picture, the exact drawing and the parts.
export default function ShareDesign({ design, client, onChange, onClose }) {
  const [token, setToken] = useState(design.share_token || "");
  const [busy, setBusy] = useState(!design.share_token);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  // first time: make the link
  useEffect(() => {
    if (design.share_token) return;
    (async () => {
      const t = newShareToken();
      const patch = { share_token: t, shared_at: new Date().toISOString() };
      const { error } = await supabase.from("designs").update(patch).eq("id", design.id);
      if (error) setErr(/share_token|schema cache|column/.test(error.message) ? setupMsg("058") : error.message);
      else { setToken(t); onChange(patch); }
      setBusy(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const link = token ? shareLink(token) : "";
  const first = client && client.name ? client.name.trim().split(" ")[0] : "";
  const text = `Hi${first ? ` ${first}` : ""}, here's the sprinkler layout for your property: ${link}`;

  async function stop() {
    if (!window.confirm("Stop sharing? The link stops working. You can share again later (it gets a new link).")) return;
    setBusy(true);
    const { error } = await supabase.from("designs").update({ share_token: null }).eq("id", design.id);
    setBusy(false);
    if (error) return setErr(error.message);
    onChange({ share_token: null });
    onClose();
  }

  return createPortal(
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass dr-share" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share with client">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2><Share2 size={20} /> Share with client</h2>
        <p className="muted small">{client ? `${client.name} sees` : "Your client sees"} {design.chosen_render_id ? "the AI picture, " : ""}the exact layout, each zone and the parts list. No prices or costs, and nothing they can change.</p>
        {!design.chosen_render_id && <p className="small dr-tip">Tip: make an AI render and tap <b>Use this one</b> to show it at the top.</p>}
        {err && <p className="auth-msg">{err}</p>}
        {busy && !token ? <Loader2 className="spin" /> : token && (
          <>
            <div className="dr-link"><span>{link}</span></div>
            <div className="dr-acts">
              <button className="primary-sm" onClick={async () => { if (await copyText(link)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy link"}</button>
              {client && client.phone && <a className="ghost-sm" href={`sms:${client.phone.replace(/[^\d+]/g, "")}${/iPhone|iPad/.test(typeof navigator !== "undefined" ? navigator.userAgent : "") ? "&" : "?"}body=${encodeURIComponent(text)}`}><MessageSquare size={15} /> Text it</a>}
              {typeof navigator !== "undefined" && navigator.share && <button className="ghost-sm" onClick={() => navigator.share({ title: design.name, text, url: link }).catch(() => {})}><Share2 size={15} /> Share…</button>}
              <a className="ghost-sm" href={link} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Preview</a>
            </div>
            <p className="muted small dr-opened"><Eye size={14} /> {design.client_opened_at ? `Opened by the client ${new Date(design.client_opened_at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}` : "Not opened yet"}</p>
            <button className="link-btn dr-stop" onClick={stop} disabled={busy}><Link2Off size={14} /> Stop sharing</button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
