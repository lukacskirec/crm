"use client";

import { Search, X } from "lucide-react";

// Search box used on Clients, Quotes, Jobs and Invoices.
export function SearchBar({ value, onChange, placeholder = "Search name, phone, email, address or company" }) {
  return (
    <label className="search-box">
      <Search size={18} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="Search" />
      {value && (
        <button className="icon-plain" onClick={() => onChange("")} aria-label="Clear search"><X size={16} /></button>
      )}
    </label>
  );
}

// Status filter chips with a count on each (same look as the Quotes page).
export function FilterChips({ filters, value, onChange, count }) {
  return (
    <div className="qfilters" role="tablist">
      {filters.map((f) => (
        <button key={f.key} role="tab" aria-selected={value === f.key} className={value === f.key ? "on" : ""} onClick={() => onChange(f.key)}>
          {f.label}
          <span>{count(f.key)}</span>
        </button>
      ))}
    </div>
  );
}

export function StatusPill({ label, hue }) {
  return <span className="qpill" style={{ "--h": hue }}>{label}</span>;
}
