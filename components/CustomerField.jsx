"use client";

import { X, UserPlus } from "lucide-react";
import ClientSearch from "@/components/ClientSearch";
import BillSwitch from "@/components/BillSwitch";
import { withCompany } from "@/lib/billing";

// One customer box for forms (job, calendar add): search as you type, recent customers when empty, and
// "+ New customer: …" which opens name / phone / address right here. value: { customer_id, customer_name,
// address, phone, newCustomer } — newCustomer is true while the person is typing a new one in.
export default function CustomerField({ customers, value, onChange, label = "Customer", optional = false, autoFocus }) {
  const picked = value.customer_id ? (customers || []).find((c) => c.id === value.customer_id) : null;
  if (picked) {
    return (
      <div className="field cfield" data-act="cfield-picked">
        <span>{label}</span>
        <div className="cfield-chip">
          <span className="avatar sm">{(picked.name || "?").slice(0, 1).toUpperCase()}</span>
          <span className="grow"><b>{withCompany(picked)}</b><small className="muted">{[picked.phone, picked.address].filter(Boolean).join(" · ") || picked.email || ""}</small></span>
          <button type="button" className="ghost-sm" onClick={() => onChange({ customer_id: undefined, customer_name: "", newCustomer: false })} data-act="cfield-change">Change</button>
        </div>
      </div>
    );
  }
  if (value.newCustomer) {
    return (
      <div className="field cfield cfield-new" data-act="cfield-new">
        <span><UserPlus size={14} /> New customer</span>
        <input value={value.customer_name || ""} onChange={(e) => onChange({ ...value, customer_name: e.target.value })} placeholder="Name" aria-label="New customer's name" required={!optional} data-act="cfield-name" />
        <input value={value.company || ""} onChange={(e) => { const v = e.target.value; onChange({ ...value, company: v, bill_to_company: value._billTouched ? value.bill_to_company : !!v.trim() }); }} placeholder="Company name (optional)" aria-label="Company name" data-act="cfield-company" />
        {(value.company || "").trim() && <BillSwitch value={{ ...value, name: value.customer_name }} onChange={(patch) => onChange({ ...value, ...patch, _billTouched: true })} />}
        <input value={value.phone || ""} onChange={(e) => onChange({ ...value, phone: e.target.value })} placeholder="Phone" inputMode="tel" aria-label="Phone" data-act="cfield-phone" />
        <input value={value.address || ""} onChange={(e) => onChange({ ...value, address: e.target.value })} placeholder="Address" aria-label="Address" data-act="cfield-address" />
        <button type="button" className="ghost-sm cfield-back" onClick={() => onChange({ customer_id: undefined, customer_name: "", newCustomer: false })} data-act="cfield-cancel"><X size={14} /> Pick an existing customer instead</button>
      </div>
    );
  }
  return (
    <div className="field cfield">
      <ClientSearch customers={customers || []} label={`${label}${optional ? " (optional)" : ""}`} autoFocus={autoFocus}
        onPick={(c) => onChange({ customer_id: c.id, customer_name: c.name, address: c.address || "", phone: c.phone || "", newCustomer: false })}
        onNew={(typed) => onChange({ customer_id: undefined, customer_name: typed, newCustomer: true, phone: "", address: "" })} />
    </div>
  );
}
