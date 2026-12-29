"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { X, Plus, Trash2, Check, Loader2, Users, ChevronLeft } from "lucide-react";
import { CREW_SWATCHES, newCrew, saveCrews } from "@/lib/crews";

// Crews: add, rename, colour and pick who's on each one. Owners and managers change them; others just see them.
export default function CrewsSheet({ account, crews: start, team, canManage, onSaved, onClose }) {
  const [crews, setCrews] = useState(start);
  const [open, setOpen] = useState(null); // the crew being edited (a copy)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const nameOf = (id) => (team.find((t) => t.id === id) || {}).full_name || "Teammate";

  async function persist(next) {
    setBusy(true); setErr("");
    const e = await saveCrews(account, next);
    setBusy(false);
    if (e) { setErr(e); return false; }
    setCrews(next); onSaved(next);
    return true;
  }
  async function saveOne() {
    if (!open.name.trim()) { setErr("Give the crew a name."); return; }
    const next = crews.some((c) => c.id === open.id) ? crews.map((c) => (c.id === open.id ? { ...open, name: open.name.trim() } : c)) : [...crews, { ...open, name: open.name.trim() }];
    if (await persist(next)) setOpen(null);
  }
  async function remove(c) {
    if (!window.confirm(`Delete ${c.name}? Its jobs stay on the schedule, just not in a crew.`)) return;
    if (await persist(crews.filter((x) => x.id !== c.id))) setOpen(null);
  }

  return createPortal(
    <div className="dash-overlay" onClick={busy ? undefined : onClose}>
      <div className="dash-sheet glass crews-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Crews" data-act="crews-sheet">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close" data-act="crews-x"><X size={22} /></button>
        {!open ? (
          <>
            <h2><Users size={19} /> Crews</h2>
            <p className="muted small">Group your team into crews, then drag jobs to a crew on the schedule.{!canManage ? " Only owners and managers can change crews." : ""}</p>
            {crews.length === 0 && <p className="muted small crews-empty">No crews yet.</p>}
            <ul className="crews-list">
              {crews.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => canManage && setOpen({ ...c })} disabled={!canManage} data-act="crew-row">
                    <i className="crew-dot" style={{ background: c.color }} />
                    <span className="grow"><b>{c.name}</b><em className="muted small">{c.members.length ? c.members.map(nameOf).join(", ") : "No one yet"}</em></span>
                    {canManage && <span className="link small">Edit</span>}
                  </button>
                </li>
              ))}
            </ul>
            {canManage && <button type="button" className="primary crews-add" onClick={() => setOpen(newCrew(crews))} data-act="crew-add"><Plus size={17} /> Add a crew</button>}
          </>
        ) : (
          <>
            <h2><button type="button" className="icon-plain" onClick={() => setOpen(null)} aria-label="Back" data-act="crew-back"><ChevronLeft size={22} /></button> {crews.some((c) => c.id === open.id) ? "Edit crew" : "New crew"}</h2>
            <label className="field"><span>Name</span><input value={open.name} onChange={(e) => setOpen({ ...open, name: e.target.value.slice(0, 40) })} placeholder="e.g. Install crew" data-act="crew-name" style={{ fontSize: 16 }} /></label>
            <div className="field"><span>Colour</span>
              <div className="crew-swatches">
                {CREW_SWATCHES.map((col) => (
                  <button type="button" key={col} className={open.color === col ? "on" : ""} style={{ background: col }} onClick={() => setOpen({ ...open, color: col })} aria-label={`Colour ${col}`} aria-pressed={open.color === col} data-act="crew-colour">{open.color === col && <Check size={16} />}</button>
                ))}
              </div>
            </div>
            <div className="field"><span>Who's on it</span>
              <div className="exp-cats">
                {team.map((t) => (
                  <button type="button" key={t.id} className={open.members.includes(t.id) ? "on" : ""} onClick={() => setOpen({ ...open, members: open.members.includes(t.id) ? open.members.filter((x) => x !== t.id) : [...open.members, t.id] })} data-act="crew-member">{t.full_name || "No name"}</button>
                ))}
              </div>
            </div>
            <div className="crews-acts">
              {crews.some((c) => c.id === open.id) && <button type="button" className="ghost-sm danger" onClick={() => remove(open)} disabled={busy} data-act="crew-delete"><Trash2 size={15} /> Delete crew</button>}
              <button type="button" className="primary" onClick={saveOne} disabled={busy} data-act="crew-save">{busy ? <Loader2 size={18} className="spin" /> : <><Check size={17} /> Save crew</>}</button>
            </div>
          </>
        )}
        {err && <p className="auth-msg" role="alert">{err}</p>}
      </div>
    </div>,
    document.body,
  );
}
