"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, UserPlus, X } from "lucide-react";

// Search-as-you-type over the company's own customers. Used by the quote builder and the invoice editor.
// customers: [{ id, name, company, phone, email, address }]
// onPick(customer) · onNew(typedText) shows "+ Add … as a new client" at the bottom of the list.
const squash = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");
const digitsOf = (s) => String(s || "").replace(/\D/g, "");

export function rankCustomers(customers, term, limit = 8) {
  const t = squash(term);
  if (!t) return [];
  const words = String(term).toLowerCase().trim().split(/\s+/).filter(Boolean);
  const d = digitsOf(term);
  const scored = [];
  for (const c of customers) {
    const name = squash(c.name);
    const nameWords = String(c.name || "").toLowerCase().split(/\s+/);
    let s = 0;
    if (name.startsWith(t)) s = 100;
    else if (nameWords.some((w) => w.startsWith(words[0] || t)) && name.includes(t)) s = 85;
    else if (name.includes(t)) s = 70;
    else if (squash(c.company).includes(t)) s = 50;
    else if (squash(c.address).includes(t)) s = 40;
    else if (squash(c.email).includes(t)) s = 35;
    else if (d.length >= 3 && digitsOf(c.phone).includes(d)) s = 35;
    if (s) scored.push([s, c]);
  }
  scored.sort((a, b) => b[0] - a[0] || String(a[1].name || "").localeCompare(String(b[1].name || "")));
  return scored.slice(0, limit).map((x) => x[1]);
}

// bold the part of `text` that matches what was typed (first match, ignoring capitals)
function Mark({ text, term }) {
  const s = String(text || "");
  const t = String(term || "").trim();
  if (!t) return s;
  const i = s.toLowerCase().indexOf(t.toLowerCase());
  if (i < 0) return s;
  return <>{s.slice(0, i)}<mark>{s.slice(i, i + t.length)}</mark>{s.slice(i + t.length)}</>;
}

export default function ClientSearch({ customers, onPick, onNew, autoFocus, label = "Pick from existing customers",
  placeholder = "Start typing a name, phone, email or address…", newLabel = "New client" }) {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const box = useRef(null);
  const input = useRef(null);
  const list = useMemo(() => rankCustomers(customers, term), [customers, term]);
  const typed = term.trim();
  const rows = [...list.map((c) => ({ c })), ...(onNew ? [{ add: true }] : [])];

  useEffect(() => { if (autoFocus && input.current) input.current.focus({ preventScroll: true }); }, [autoFocus]);
  useEffect(() => { setHi(list.length ? 0 : -1); }, [term, list.length]);
  // keep the box and its list in view above the phone keyboard
  useEffect(() => {
    if (!open || !box.current) return;
    const t = setTimeout(() => { if (box.current) box.current.scrollIntoView({ block: "start", behavior: "smooth" }); }, 250);
    return () => clearTimeout(t);
  }, [open]);

  const choose = (row) => {
    if (!row) return;
    if (row.add) onNew && onNew(typed);
    else onPick(row.c);
    setTerm(""); setOpen(false);
  };
  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(rows.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { if (open && hi >= 0) { e.preventDefault(); choose(rows[hi]); } }
    else if (e.key === "Escape") { setOpen(false); }
  };

  return (
    <div className="csearch" ref={box}>
      <span className="csearch-label">{label}</span>
      <label className="search-box">
        <Search size={18} />
        <input ref={input} value={term} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={open && !!typed}
          aria-label={label} aria-autocomplete="list" enterKeyHint="search"
          onChange={(e) => { setTerm(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
          onBlur={() => setTimeout(() => setOpen(false), 150)} />
        {term && <button type="button" className="icon-plain" onMouseDown={(e) => e.preventDefault()} onClick={() => setTerm("")} aria-label="Clear"><X size={16} /></button>}
      </label>
      {open && typed && (
        <ul className="csuggest qb-suggest csearch-list" role="listbox">
          {list.length === 0 && <li className="csearch-none">No customer called &ldquo;{typed}&rdquo;</li>}
          {list.map((c, i) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={hi === i} className={hi === i ? "hi" : ""}
                onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setHi(i)} onClick={() => choose({ c })}>
                <span className="avatar sm">{(c.name || "?").slice(0, 1).toUpperCase()}</span>
                <span className="grow">
                  <b><Mark text={c.name} term={typed} /></b>
                  <span className="muted small">{[c.phone, c.address].filter(Boolean).length
                    ? <Mark text={[c.phone, c.address].filter(Boolean).join(" · ")} term={typed} />
                    : c.email ? <Mark text={c.email} term={typed} /> : c.company || "No details yet"}</span>
                </span>
              </button>
            </li>
          ))}
          {onNew && (
            <li className="qb-suggest-new csearch-new">
              <button type="button" role="option" aria-selected={hi === list.length} className={hi === list.length ? "hi" : ""}
                onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setHi(list.length)} onClick={() => choose({ add: true })}>
                <span className="avatar sm"><UserPlus size={15} /></span>
                <span className="grow"><b>{list.length === 0 ? <>+ Add &ldquo;{typed}&rdquo; as a new client</> : `+ ${newLabel}`}</b></span>
              </button>
            </li>
          )}
        </ul>
      )}
      {open && !typed && onNew && (
        <button type="button" className="csearch-addlink" onMouseDown={(e) => e.preventDefault()} onClick={() => choose({ add: true })}><UserPlus size={15} /> {newLabel}</button>
      )}
    </div>
  );
}
