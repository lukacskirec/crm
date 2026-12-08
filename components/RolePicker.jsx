"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, X } from "lucide-react";

// A readable role chooser (sheet on phones, centred menu on computers). Tap a role, confirm, done.
export default function RolePicker({ person, roles, onPick, onClose }) {
  const [want, setWant] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  const name = person.full_name || "this person";
  const label = (key) => (roles.find((r) => r.key === key) || {}).label || key;

  return createPortal(
    <div className="dash-overlay role-overlay" onClick={onClose}>
      <div className="dash-sheet role-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`Role for ${name}`}>
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        {!want ? (
          <>
            <h2>Role for {name}</h2>
            <ul className="role-list" role="radiogroup">
              {roles.map((r) => (
                <li key={r.key}>
                  <button role="radio" aria-checked={person.role === r.key} className={person.role === r.key ? "on" : ""}
                    onClick={() => (person.role === r.key ? onClose() : setWant(r.key))}>
                    <span className="grow"><b>{r.label}</b><span>{r.hint}</span></span>
                    {person.role === r.key && <Check size={20} />}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2>Make {name} {/^[aeiou]/i.test(label(want)) ? "an" : "a"} {label(want)}?</h2>
            <p className="role-hint">{(roles.find((r) => r.key === want) || {}).hint}.</p>
            <button className="primary role-yes" disabled={busy} onClick={async () => { setBusy(true); await onPick(want); setBusy(false); }}>
              {busy ? <Loader2 size={18} className="spin" /> : <Check size={18} />} Yes, make them {label(want)}
            </button>
            <button className="ghost role-no" disabled={busy} onClick={() => setWant(null)}>Back</button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
