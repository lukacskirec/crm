"use client";

// "Use the company name on quotes, invoices and receipts" (+ "Attn:" the contact)
export default function BillSwitch({ value, onChange }) {
  return (
    <div className="bill-switch" data-act="bill-switch">
      <label className="toggle-row">
        <input type="checkbox" checked={!!value.bill_to_company} onChange={(e) => onChange({ bill_to_company: e.target.checked })} data-act="bill-company" />
        <span>Use the company name on quotes, invoices and receipts</span>
      </label>
      {value.bill_to_company && (
        <label className="toggle-row sub">
          <input type="checkbox" checked={!!value.attn_contact} onChange={(e) => onChange({ attn_contact: e.target.checked })} data-act="bill-attn" />
          <span>Show {String(value.name || "").trim() ? `${String(value.name).trim()}'s` : "the contact's"} name as &ldquo;Attn:&rdquo; under the company</span>
        </label>
      )}
    </div>
  );
}

