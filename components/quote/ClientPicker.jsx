"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, UserPlus, X, Phone, Mail, MapPin, Building2, Home } from "lucide-react";
import { supabase } from "@/lib/supabase";
import AddressInput from "@/components/AddressInput";
import { DoNotServiceWarning } from "@/components/Tags";
import { LEAD_SOURCES } from "@/lib/leadSources";
import StepHead from "@/components/quote/StepHead";

// "Who is this quote for?": pick an existing client (search as you type) or add a new one.
export default function ClientPicker({ q, set, customers, canEdit }) {
  const [mode, setMode] = useState(q.customer_id ? "existing" : q._newClient ? "new" : "existing");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [sites, setSites] = useState([]);
  const client = customers.find((c) => c.id === q.customer_id) || null;

  // job sites for the picked client
  useEffect(() => {
    if (!q.customer_id || !supabase) { setSites([]); return; }
    supabase.from("properties").select("id, label, address").eq("customer_id", q.customer_id).order("created_at")
      .then(({ data }) => setSites(data || []));
  }, [q.customer_id]);

  const matches = useMemo(() => {
    const t = term.trim().toLowerCase();
    if (!t) return customers.slice(0, 6);
    const digits = t.replace(/\D/g, "");
    return customers.filter((c) =>
      [c.name, c.company, c.address, c.email].some((v) => (v || "").toLowerCase().includes(t)) ||
      (digits.length >= 3 && (c.phone || "").replace(/\D/g, "").includes(digits))
    ).slice(0, 8);
  }, [term, customers]);

  function pick(c) {
    set({ customer_id: c.id, client_name: c.name || "", phone: c.phone || "", email: c.email || "", address: c.address || "", property_id: null, _newClient: false });
    setTerm("");
    setOpen(false);
  }
  // prefill = whatever they'd typed into the search: a phone number, an email, or a name
  function switchMode(m, prefill = "") {
    setMode(m);
    if (m === "new") {
      const t = prefill.trim();
      const isEmail = /@/.test(t);
      const isPhone = !isEmail && t.replace(/\D/g, "").length >= 7 && /^[\d\s()+.-]+$/.test(t);
      set({ customer_id: null, property_id: null, client_name: isEmail || isPhone ? "" : t, phone: isPhone ? t : "", email: isEmail ? t : "", address: "", _newClient: true, _nc: { company: "", lead_source: "" } });
      setTerm("");
      setOpen(false);
    } else set({ _newClient: false });
  }
  const nc = q._nc || {};

  return (
    <section className="panel qb-client">
      <StepHead n={1} title="Customer Information" sub="Who is this quote for?" />
      {canEdit && (
        <div className="qb-modecards" role="radiogroup" aria-label="Existing or new client">
          <button type="button" role="radio" aria-checked={mode === "existing"} className={mode === "existing" ? "on" : ""} onClick={() => switchMode("existing")}>
            <Search size={20} /><span><b>Pick from existing clients</b><small>Search all clients</small></span>
          </button>
          <button type="button" role="radio" aria-checked={mode === "new"} className={mode === "new" ? "on" : ""} onClick={() => switchMode("new")}>
            <UserPlus size={20} /><span><b>Add new client</b><small>Create a client</small></span>
          </button>
        </div>
      )}

      {mode === "existing" && (
        client || (!canEdit && q.client_name) ? (
          <div className="qb-card">
            <div className="avatar">{(q.client_name || "?").slice(0, 1).toUpperCase()}</div>
            <div className="grow">
              <b>{q.client_name}</b>
              {client && client.company && <span className="ccompany"><Building2 size={12} /> {client.company}</span>}
              {q.phone && <span className="muted small"><Phone size={12} /> {q.phone}</span>}
              {q.email && <span className="muted small"><Mail size={12} /> {q.email}</span>}
              {q.address && <span className="muted small"><MapPin size={12} /> {q.address}</span>}
            </div>
            {canEdit && <button type="button" className="ghost-sm" onClick={() => set({ customer_id: null, client_name: "", phone: "", email: "", address: "", property_id: null })}>Change</button>}
          </div>
        ) : canEdit ? (
          <div className="qb-search">
            <label className="search-box">
              <Search size={18} />
              <input value={term} onChange={(e) => { setTerm(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Start typing a client's name, phone or address" autoComplete="off" />
              {term && <button type="button" className="icon-plain" onClick={() => setTerm("")} aria-label="Clear"><X size={16} /></button>}
            </label>
            {open && (
              <ul className="csuggest qb-suggest">
                <li className="qb-suggest-new">
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => switchMode("new", term)}>
                    <span className="avatar sm"><UserPlus size={15} /></span>
                    <span className="grow"><b>{term.trim() ? <>Add &ldquo;{term.trim()}&rdquo; as a new client</> : "Add a new client"}</b></span>
                  </button>
                </li>
                {matches.length === 0 && term.trim() && <li className="muted small" style={{ padding: 12 }}>No existing client matches.</li>}
                {matches.map((c) => (
                  <li key={c.id}>
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                      <span className="avatar sm">{(c.name || "?").slice(0, 1).toUpperCase()}</span>
                      <span className="grow">
                        <b>{c.name}</b>
                        <span className="muted small">{[c.company, c.phone, c.address].filter(Boolean).join(" · ") || "No details yet"}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null
      )}

      {mode === "existing" && client && sites.length > 0 && (
        <div className="field"><span><Home size={14} /> Job site</span>
          <div className="lead-chips">
            <button type="button" className={!q.property_id ? "on" : ""} disabled={!canEdit}
              onClick={() => set({ property_id: null, address: client.address || "" })}>Billing address</button>
            {sites.map((s) => (
              <button type="button" key={s.id} className={q.property_id === s.id ? "on" : ""} disabled={!canEdit}
                onClick={() => set({ property_id: s.id, address: s.address || q.address })}>{s.label || s.address}</button>
            ))}
          </div>
        </div>
      )}
      {client && <DoNotServiceWarning client={client} />}

      {mode === "new" && canEdit && (
        <div className="qb-new">
          <label className="field"><span>Name</span><input value={q.client_name} onChange={(e) => set({ client_name: e.target.value })} autoFocus /></label>
          <label className="field"><span>Company (optional)</span><input value={nc.company || ""} onChange={(e) => set({ _nc: { ...nc, company: e.target.value } })} /></label>
          <div className="form-2">
            <label className="field"><span>Phone</span><input type="tel" value={q.phone || ""} onChange={(e) => set({ phone: e.target.value })} /></label>
            <label className="field"><span>Email</span><input type="email" value={q.email || ""} onChange={(e) => set({ email: e.target.value })} /></label>
          </div>
          <div className="field"><span>Address</span><AddressInput value={q.address || ""} onChange={(v) => set({ address: v })} /></div>
          <div className="field"><span>How did they hear about you?</span>
            <div className="lead-chips">
              {LEAD_SOURCES.map((s) => (
                <button type="button" key={s.key} className={nc.lead_source === s.key ? "on" : ""}
                  onClick={() => set({ _nc: { ...nc, lead_source: nc.lead_source === s.key ? "" : s.key } })}>{s.label}</button>
              ))}
            </div>
          </div>
          <p className="muted small">They&rsquo;re saved to your clients when you save the quote.</p>
        </div>
      )}
    </section>
  );
}
