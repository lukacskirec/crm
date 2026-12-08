"use client";

import { useState } from "react";
import { Plus, Loader2, History, Check } from "lucide-react";
import { addService } from "@/lib/quoteBuilder";
import StepHead from "@/components/quote/StepHead";
import PaymentSchedule from "@/components/quote/PaymentSchedule";
import SearchSelect from "@/components/quote/SearchSelect";
import SuggestText from "@/components/SuggestText";
import { QUOTE_DESCRIPTION, QUOTE_NOTES } from "@/lib/suggestions";

// Title, service type, salesperson, valid until, currency, project description, notes.
export default function QuoteDetails({ q, set, canEdit, account, services, setServices, salespeople, setSalespeople, memory, TextTools, totals, savedSchedules, onSaveSchedule }) {
  const [addingSvc, setAddingSvc] = useState(false);
  const [svcName, setSvcName] = useState("");
  const [svcBusy, setSvcBusy] = useState(false);
  const [svcErr, setSvcErr] = useState("");
  const [addingPerson, setAddingPerson] = useState(false);
  const [personName, setPersonName] = useState("");
  const lastDesc = q.service && memory.descriptions[q.service];
  const Tools = TextTools || (() => null);

  async function saveService(e) {
    e.preventDefault();
    if (!svcName.trim()) return;
    setSvcBusy(true);
    setSvcErr("");
    const res = await addService(account, svcName);
    setSvcBusy(false);
    if (res.error) return setSvcErr(res.error);
    setServices((s) => [...s, res.service]);
    set({ service: res.service.key });
    setSvcName("");
    setAddingSvc(false);
  }

  function pickPerson(v) {
    if (v === "__add") { setAddingPerson(true); return; }
    const p = salespeople.find((x) => (x.id || x.name) === v);
    set({ salesperson_id: p && p.id ? p.id : null, salesperson_name: p ? p.name : "" });
  }
  function addPerson(e) {
    e.preventDefault();
    const n = personName.trim();
    if (!n) return;
    if (!salespeople.some((x) => x.name === n)) setSalespeople((s) => [...s, { id: null, name: n, team: false, isNew: true }]);
    set({ salesperson_id: null, salesperson_name: n, _newSalesperson: n });
    setPersonName("");
    setAddingPerson(false);
  }

  return (
    <section className="panel qb-details">
      <StepHead n={2} title="Service Type & Project Description" sub="What work are you quoting?" />
      <label className="field"><span>Quote title <em className="req">*</em></span>
        <input value={q.title || ""} onChange={(e) => set({ title: e.target.value })} disabled={!canEdit} placeholder="e.g. Backyard interlock patio" required /></label>

      <div className="form-2 qd-pair">
        <div className="field"><span>Service type</span>
          {!addingSvc ? (
            <SearchSelect label="Service type" value={q.service || ""} disabled={!canEdit} placeholder="Choose a service"
              options={services.map((sv) => ({ value: sv.key, label: sv.label }))}
              onChange={(v) => set({ service: v })}
              onAdd={canEdit ? (t) => { setSvcName(t); setAddingSvc(true); } : null} addLabel="Add new service type" />
          ) : (
            <form className="qb-inline-add" onSubmit={saveService}>
              <input value={svcName} onChange={(e) => setSvcName(e.target.value)} placeholder="e.g. Turf install" autoFocus maxLength={40} />
              <button className="primary-sm" disabled={svcBusy || !svcName.trim()}>{svcBusy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}</button>
              <button type="button" className="ghost-sm" onClick={() => { setAddingSvc(false); setSvcErr(""); }}>Cancel</button>
            </form>
          )}
          {svcErr && <small className="field-hint">{svcErr}</small>}
        </div>

        <div className="field"><span>Salesperson</span>
          {!addingPerson ? (
            <SearchSelect label="Salesperson" value={q.salesperson_id || q.salesperson_name || ""} disabled={!canEdit} placeholder="No salesperson"
              options={[{ value: "", label: "No salesperson" }, ...salespeople.map((p) => ({ value: p.id || p.name, label: p.name, hint: p.team ? "" : "Not on the app" }))]}
              onChange={pickPerson}
              onAdd={canEdit ? (t) => { setPersonName(t); setAddingPerson(true); } : null} addLabel="Add someone" />
          ) : (
            <form className="qb-inline-add" onSubmit={addPerson}>
              <input value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder="Their name" autoFocus maxLength={60} />
              <button className="primary-sm" disabled={!personName.trim()}><Check size={15} /></button>
              <button type="button" className="ghost-sm" onClick={() => setAddingPerson(false)}>Cancel</button>
            </form>
          )}
        </div>
      </div>

      <div className="form-2 qd-pair">
        <label className="field"><span>Valid until</span>
          <input type="date" value={q.valid_until || ""} onChange={(e) => set({ valid_until: e.target.value })} disabled={!canEdit} /></label>
        <label className="field"><span>Currency</span>
          <select className="qb-select" value={q.currency || "CAD"} onChange={(e) => set({ currency: e.target.value })} disabled={!canEdit}>
            <option value="CAD">CAD Canadian Dollar</option>
            <option value="USD">USD US Dollar</option>
          </select></label>
      </div>

      <div className="field">
        <span className="qb-label-row">Project description
          {canEdit && lastDesc && lastDesc !== q.description && (
            <button type="button" className="qb-mini" onClick={() => set({ description: lastDesc })}><History size={13} /> Use last for this service</button>
          )}
        </span>
        <SuggestText multiline rows={4} value={q.description || ""} onChange={(e) => set({ description: e.target.value })} disabled={!canEdit} spellCheck
          suggestion={QUOTE_DESCRIPTION} />
        {canEdit && <Tools value={q.description || ""} onChange={(v) => set({ description: v })} />}
      </div>

      {totals && <PaymentSchedule q={q} set={set} canEdit={canEdit} totals={totals} services={services} saved={savedSchedules} onSaveForService={onSaveSchedule} />}

      <div className="field">
        <span>Customer notes <em className="opt">shown to the client</em></span>
        <SuggestText multiline rows={3} value={q.notes || ""} onChange={(e) => set({ notes: e.target.value })} disabled={!canEdit} spellCheck
          suggestion={QUOTE_NOTES} />
        {canEdit && <Tools value={q.notes || ""} onChange={(v) => set({ notes: v })} />}
      </div>
    </section>
  );
}
