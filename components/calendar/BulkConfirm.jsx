"use client";

import { useState } from "react";
import { X, Loader2, Send, ChevronRight } from "lucide-react";
import ConfirmSheet, { ConfirmTag } from "@/components/calendar/ConfirmSheet";
import { fillConfirm, pickTemplate, clock } from "@/lib/confirmMath";
import { loadClientContact, recordConfirmation } from "@/lib/confirmations";

// "Confirm tomorrow's jobs": pick which, then go through them one by one (or text them all at once once texting is connected).
export default function BulkConfirm({ day, jobs, account, confirm, svcLabel, ready, onClose, onSent }) {
  const [pick, setPick] = useState(() => new Set(jobs.map((j) => j.id)));
  const [walk, setWalk] = useState(null); // index while going through them
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const chosen = jobs.filter((j) => pick.has(j.id));

  async function textAll() {
    setBusy(true); setMsg("");
    let sent = 0; const skipped = [];
    for (const j of chosen) {
      const c = await loadClientContact(j.customer_id);
      if (!c || !c.phone || c.sms_consent === "no") { skipped.push(j.customer_name || "Job"); continue; }
      const tpl = pickTemplate(confirm, j.service);
      const body = fillConfirm(tpl.text, { job: j, client: c, company: account.company, service: svcLabel(j.service), window: (confirm && confirm.window) || "" });
      const { result, error } = await recordConfirmation(j.id, [{ channel: "sms", to: c.phone, body }], "queue");
      if (error) { setMsg(error); break; }
      sent += 1;
      onSent(j.id, { confirmation_sent_at: result.sent_at, confirmation_channel: result.channel, confirmation_for: result.for });
    }
    setBusy(false);
    setMsg((m) => m || `Texted ${sent} client${sent === 1 ? "" : "s"}.${skipped.length ? ` No phone (or opted out): ${skipped.join(", ")}.` : ""}`);
  }

  if (walk !== null && walk < chosen.length) {
    const j = chosen[walk];
    return <ConfirmSheet key={j.id} job={j} account={account} confirm={confirm} serviceLabel={svcLabel(j.service)} ready={ready}
      step={`${walk + 1} of ${chosen.length}`} onClose={() => setWalk(walk + 1)} onSent={(patch) => onSent(j.id, patch)} />;
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass cf-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Confirm tomorrow's jobs">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Confirm tomorrow&rsquo;s jobs</h2>
        <p className="muted small">{day}{walk !== null ? " · All done." : ""}</p>
        {!jobs.length ? <p className="muted">Every job tomorrow is already confirmed (or none are linked to a client).</p> : (
          <>
            <ul className="jp-list cf-bulk">
              {jobs.map((j) => (
                <li key={j.id}>
                  <label className="cf-bulk-row">
                    <input type="checkbox" checked={pick.has(j.id)} onChange={() => { const n = new Set(pick); n.has(j.id) ? n.delete(j.id) : n.add(j.id); setPick(n); }} />
                    <span className="grow">{j.customer_name || "Job"}<small className="muted"> · {[svcLabel(j.service), j.start_time ? clock(j.start_time) : ""].filter(Boolean).join(" · ")}</small></span>
                    <ConfirmTag job={j} compact />
                  </label>
                </li>
              ))}
            </ul>
            <div className="cf-actions">
              {ready && ready.sms && <button className="abtn" disabled={busy || !chosen.length} onClick={textAll}>{busy ? <Loader2 size={18} className="spin" /> : <Send size={18} />} Text all {chosen.length} now</button>}
              <button className={ready && ready.sms ? "ghost-sm" : "abtn"} disabled={busy || !chosen.length} onClick={() => setWalk(0)}>Go through {chosen.length} one by one <ChevronRight size={16} /></button>
            </div>
          </>
        )}
        {msg && <p className="muted small cf-msg">{msg}</p>}
      </div>
    </div>
  );
}
