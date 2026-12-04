"use client";

import { useMemo, useState } from "react";
import { Search, ChevronDown, Plus, Check } from "lucide-react";

// A dropdown you can type into to filter. options: [{ value, label, hint }]. onAdd(term) shows "+ Add …".
export default function SearchSelect({ value, options, onChange, onAdd, addLabel = "Add new", placeholder = "Choose…", disabled, label }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const current = options.find((o) => o.value === value);
  const list = useMemo(() => {
    const t = term.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t)) : options;
  }, [term, options]);
  const exact = options.some((o) => o.label.toLowerCase() === term.trim().toLowerCase());

  return (
    <div className={`ssel${open ? " open" : ""}`}>
      <label className="ssel-box">
        <Search size={17} />
        <input value={open ? term : current ? current.label : ""} placeholder={current && open ? current.label : placeholder} disabled={disabled}
          onFocus={() => { setTerm(""); setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => setTerm(e.target.value)} aria-label={label} autoComplete="off" role="combobox" aria-expanded={open} />
        <ChevronDown size={17} className="ssel-chev" />
      </label>
      {open && (
        <ul className="csuggest qb-suggest ssel-list" role="listbox">
          {list.map((o) => (
            <li key={o.value || "_none"}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(o.value); setOpen(false); }} role="option" aria-selected={o.value === value}>
                <span className="grow"><b>{o.label}</b>{o.hint && <span className="muted small">{o.hint}</span>}</span>
                {o.value === value && <Check size={15} />}
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="muted small" style={{ padding: 12 }}>No match.</li>}
          {onAdd && !exact && (
            <li className="qb-suggest-new">
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onAdd(term.trim()); setOpen(false); }}>
                <span className="avatar sm"><Plus size={15} /></span>
                <span className="grow"><b>{term.trim() ? `${addLabel}: “${term.trim()}”` : addLabel}</b></span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
