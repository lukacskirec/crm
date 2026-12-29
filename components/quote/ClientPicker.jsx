"use client";

import { useEffect, useState } from "react";
import { Search, UserPlus, Phone, Mail, MapPin, Building2, Home } from "lucide-react";
import ClientSearch from "@/components/ClientSearch";
import { supabase } from "@/lib/supabase";
import AddressInput from "@/components/AddressInput";
import { DoNotServiceWarning } from "@/components/Tags";
import { LEAD_SOURCES } from "@/lib/leadSources";
import StepHead from "@/components/quote/StepHead";
import { billTo, hasCompany } from "@/lib/billing";
import BillSwitch from "@/components/BillSwitch";

// "Who is this quote for?": pick an existing client (search as you type) or add a new one.
export default function ClientPicker({ q, set, customers, canEdit }) {
  const [mode, setMode] = useState(q.customer_id ? "existing" : q._newClient ? "new" : "existing");
  const [sites, setSites] = useState([]);
  const client = customers.find((c) => c.id === q.customer_id) || null;

  // job sites for the picked client
  useEffect(() => {
    if (!q.customer_id || !supabase) { setSites([]); return; }
    supabase.from("properties").select("id, label, address").eq("customer_id", q.customer_id).order("created_at")
      .then(({ data }) => setSites(data || []));
  }, [q.customer_id]);

  function pick(c) {
    set({ customer_id: c.id, ...billTo(c), phone: c.phone || "", email: c.email || "", address: c.address || "", property_id: null, _newClient: false });
  }
  // prefill = whatever they'd typed into the search: a phone number, an email, or a name
  function switchMode(m, prefill = "") {
    setMode(m);
    if (m === "new") {
      const t = prefill.trim();
      const isEmail = /@/.test(t);
      const isPhone = !isEmail && t.replace(/\D/g, "").length >= 7 && /^[\d\s()+.-]+$/.test(t);
      set({ customer_id: null, property_id: null, client_name: isEmail || isPhone ? "" : t, phone: isPhone ? t : "", email: isEmail ? t : "", address: "", _newClient: true, _nc: { company: "", lead_source: "", bill_to_company: false, attn_contact: false }, attn: "", contact_name: "", bill_as: "" });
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
              <b data-act="billto-name">{q.client_name}</b>
              {q.attn && <span className="attn-line" data-act="billto-attn">Attn: {q.attn}</span>}
              {client && client.company && <span className="ccompany"><Building2 size={12} /> {q.client_name === client.company ? client.name : client.company}</span>}
              {q.phone && <span className="muted small"><Phone size={12} /> {q.phone}</span>}
              {q.email && <span className="muted small"><Mail size={12} /> {q.email}</span>}
              {q.address && <span className="muted small"><MapPin size={12} /> {q.address}</span>}
            </div>
            {canEdit && <button type="button" className="ghost-sm" onClick={() => set({ customer_id: null, client_name: "", phone: "", email: "", address: "", property_id: null })}>Change</button>}
          </div>
        ) : canEdit ? (
          <ClientSearch customers={customers} onPick={pick} onNew={(t) => switchMode("new", t)} label="Pick from existing clients"
            placeholder="Start typing a client's name, phone, email or address…" />
        ) : null
      )}

      {mode === "existing" && client && hasCompany(client) && (
        <div className="billto-seg" role="group" aria-label="Bill to" data-act="billto">
          <span>Bill to:</span>
          {[["person", client.name], ["company", client.company]].map(([k, l]) => (
            <button type="button" key={k} className={q.client_name === (k === "company" ? billTo(client, "company").client_name : client.name) ? "on" : ""} disabled={!canEdit}
              onClick={() => set(billTo(client, k))} data-act={`billto-${k}`}>{l}</button>
          ))}
        </div>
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
          <label className="field"><span>Company name (optional)</span><input value={nc.company || ""} data-act="nc-company"
            onChange={(e) => { const v = e.target.value; set({ _nc: { ...nc, company: v, bill_to_company: nc._touched ? nc.bill_to_company : !!v.trim() } }); }} /></label>
          {(nc.company || "").trim() && <BillSwitch value={{ ...nc, name: q.client_name }} onChange={(patch) => set({ _nc: { ...nc, ...patch, _touched: true } })} />}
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
