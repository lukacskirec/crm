"use client";

import { useState } from "react";
import { Plus, Loader2, History, Check } from "lucide-react";
import { addService } from "@/lib/quoteBuilder";

// Title, service type, salesperson, valid until, currency, project description, notes.
export default function QuoteDetails({ q, set, canEdit, account, services, setServices, salespeople, setSalespeople, memory, TextTools }) {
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
      <h2>Quote details</h2>
      <label className="field"><span>Quote title</span>
        <input value={q.title || ""} onChange={(e) => set({ title: e.target.value })} disabled={!canEdit} placeholder="e.g. Backyard sprinkler system" /></label>

      <div className="form-2">
        <div className="field"><span>Service type</span>
          {!addingSvc ? (
            <select className="qb-select" value={q.service || ""} disabled={!canEdit}
              onChange={(e) => (e.target.value === "__add" ? setAddingSvc(true) : set({ service: e.target.value }))}>
              <option value="">Choose a service</option>
              {services.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              {canEdit && <option value="__add">+ Add new service type</option>}
            </select>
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
            <select className="qb-select" value={q.salesperson_id || q.salesperson_name || ""} disabled={!canEdit} onChange={(e) => pickPerson(e.target.value)}>
              <option value="">No salesperson</option>
              {salespeople.map((p) => <option key={p.id || p.name} value={p.id || p.name}>{p.name}{p.team ? "" : " (added)"}</option>)}
              {canEdit && <option value="__add">+ Add someone</option>}
            </select>
          ) : (
            <form className="qb-inline-add" onSubmit={addPerson}>
              <input value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder="Their name" autoFocus maxLength={60} />
              <button className="primary-sm" disabled={!personName.trim()}><Check size={15} /></button>
              <button type="button" className="ghost-sm" onClick={() => setAddingPerson(false)}>Cancel</button>
            </form>
          )}
        </div>
      </div>

      <div className="form-2">
        <label className="field"><span>Valid until</span>
          <input type="date" value={q.valid_until || ""} onChange={(e) => set({ valid_until: e.target.value })} disabled={!canEdit} /></label>
        <label className="field"><span>Currency</span>
          <select className="qb-select" value={q.currency || "CAD"} onChange={(e) => set({ currency: e.target.value })} disabled={!canEdit}>
            <option value="CAD">CAD (Canadian dollars)</option>
            <option value="USD">USD (US dollars)</option>
          </select></label>
      </div>

      <div className="field">
        <span className="qb-label-row">Project description
          {canEdit && lastDesc && lastDesc !== q.description && (
            <button type="button" className="qb-mini" onClick={() => set({ description: lastDesc })}><History size={13} /> Use last for this service</button>
          )}
        </span>
        <textarea rows={4} value={q.description || ""} onChange={(e) => set({ description: e.target.value })} disabled={!canEdit} spellCheck
          placeholder="What you'll do, what's included, how long it takes." />
        {canEdit && <Tools value={q.description || ""} onChange={(v) => set({ description: v })} />}
      </div>

      <div className="field">
        <span>Customer notes <em className="opt">shown to the client</em></span>
        <textarea rows={3} value={q.notes || ""} onChange={(e) => set({ notes: e.target.value })} disabled={!canEdit} spellCheck
          placeholder="e.g. Please keep pets inside on the install day." />
        {canEdit && <Tools value={q.notes || ""} onChange={(v) => set({ notes: v })} />}
      </div>
    </section>
  );
}
