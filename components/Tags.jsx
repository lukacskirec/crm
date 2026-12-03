"use client";

import { useEffect, useState } from "react";
import { Check, X, Ban } from "lucide-react";
import { loadTags, tagColor, DO_NOT_SERVICE, STARTER_TAGS } from "@/lib/tags";

export function useTags(account) {
  const [tags, setTags] = useState(STARTER_TAGS);
  useEffect(() => {
    let live = true;
    loadTags(account).then((t) => live && setTags(t));
    return () => { live = false; };
  }, [account]);
  return tags;
}

// Small coloured chips. max: show that many, then "+N".
export function TagChips({ names, list, max = 99, onRemove }) {
  if (!names || names.length === 0) return null;
  const shown = names.slice(0, max);
  return (
    <span className="tagchips">
      {shown.map((n) => (
        <span key={n} className={`tagchip${n === DO_NOT_SERVICE ? " dns" : ""}`} style={{ "--t": tagColor(n, list) }}>
          {n === DO_NOT_SERVICE && <Ban size={11} />}{n}
          {onRemove && <button type="button" onClick={(e) => { e.preventDefault(); onRemove(n); }} aria-label={`Remove ${n}`}><X size={11} /></button>}
        </span>
      ))}
      {names.length > shown.length && <span className="tagchip more">+{names.length - shown.length}</span>}
    </span>
  );
}

// Tap tags on or off.
export function TagPicker({ value, onChange, list }) {
  const on = new Set(value || []);
  const toggle = (n) => onChange(on.has(n) ? (value || []).filter((x) => x !== n) : [...(value || []), n]);
  return (
    <div className="tagpick">
      {list.map((t) => (
        <button type="button" key={t.name} className={on.has(t.name) ? "on" : ""} style={{ "--t": t.color }} onClick={() => toggle(t.name)} aria-pressed={on.has(t.name)}>
          {on.has(t.name) && <Check size={13} />}{t.name}
        </button>
      ))}
    </div>
  );
}

export function DoNotServiceWarning({ client }) {
  if (!client || !Array.isArray(client.tags) || !client.tags.includes(DO_NOT_SERVICE)) return null;
  return (
    <p className="dns-warn" role="alert"><Ban size={16} /> {client.name} is tagged <b>Do not service</b>. Check with the office before booking.</p>
  );
}
