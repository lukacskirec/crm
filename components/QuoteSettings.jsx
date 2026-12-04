"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, FileText, X } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadQuoteSettings, saveQuoteSettings, loadServices, addService, removeService } from "@/lib/quoteBuilder";

// Owners and managers: defaults every new quote starts with, service types, salespeople.
export default function QuoteSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [s, setS] = useState(null);
  const [services, setServices] = useState([]);
  const [newSvc, setNewSvc] = useState("");
  const [newPerson, setNewPerson] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [termsFor, setTermsFor] = useState("");

  useEffect(() => {
    if (!allowed) return;
    loadQuoteSettings(account).then(setS);
    loadServices(account).then(setServices);
  }, [allowed, account]);
  if (!allowed) return null;

  async function save() {
    setBusy(true);
    const err = await saveQuoteSettings(account, {
      validDays: Math.max(1, Number(s.validDays) || 30), approveDays: Math.max(1, Number(s.approveDays) || 7),
      currency: s.currency, hst: Math.max(0, Number(s.hst) || 0), depositPercent: Math.max(0, Number(s.depositPercent) || 0),
      salespeople: s.salespeople || [], terms: s.terms || {},
    });
    setBusy(false);
    setMsg(err || "Quote settings saved.");
  }

  async function addSvc(e) {
    e.preventDefault();
    if (!newSvc.trim()) return;
    const res = await addService(account, newSvc);
    if (res.error) return setMsg(res.error);
    setServices((x) => [...x, res.service]);
    setNewSvc("");
  }
  async function delSvc(svc) {
    const err = await removeService(svc.id);
    if (err) return setMsg(err);
    setServices((x) => x.filter((y) => y.key !== svc.key));
  }

  return (
    <section className="panel">
      <h2><FileText size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Quotes</h2>
      {!s ? <Loader2 className="spin" size={18} /> : (
        <>
          <div className="form-2">
            <label className="field"><span>Quotes valid for (days)</span>
              <input type="number" min="1" value={s.validDays} onChange={(e) => setS({ ...s, validDays: e.target.value })} /></label>
            <label className="field"><span>Start date holds if approved within (days)</span>
              <input type="number" min="1" value={s.approveDays} onChange={(e) => setS({ ...s, approveDays: e.target.value })} /></label>
          </div>
          <div className="form-2">
            <label className="field"><span>HST rate (%)</span>
              <input type="number" min="0" step="0.5" value={Math.round((Number(s.hst) || 0) * 1000) / 10} onChange={(e) => setS({ ...s, hst: (Number(e.target.value) || 0) / 100 })} /></label>
            <label className="field"><span>Default deposit (%)</span>
              <input type="number" min="0" max="100" value={s.depositPercent} onChange={(e) => setS({ ...s, depositPercent: e.target.value })} /></label>
          </div>
          <label className="field"><span>Currency</span>
            <select className="qb-select" value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })}>
              <option value="CAD">CAD (Canadian dollars)</option>
              <option value="USD">USD (US dollars)</option>
            </select></label>

          <div className="field"><span>Service types</span>
            <div className="tagchips qs-list">
              {services.map((v) => (
                <span key={v.key} className="tagchip" style={{ "--t": v.custom ? "#22c55e" : "#60a5fa" }}>
                  {v.label}{v.custom && <button type="button" onClick={() => delSvc(v)} aria-label={`Remove ${v.label}`}><X size={11} /></button>}
                </span>
              ))}
            </div>
            <form className="qb-inline-add" onSubmit={addSvc}>
              <input value={newSvc} onChange={(e) => setNewSvc(e.target.value)} placeholder="Add a service type, e.g. Turf" maxLength={40} />
              <button className="primary-sm" disabled={!newSvc.trim()}><Plus size={15} /> Add</button>
            </form>
            <small className="muted">Blue ones come from the services you picked when you set up (change those under your account). Green ones you added.</small>
          </div>

          <div className="field"><span>Salespeople (not on the app)</span>
            {(s.salespeople || []).length === 0 ? <small className="muted">Your team shows up automatically. Add anyone else who sells for you.</small> : (
              <ul className="tag-rows">
                {s.salespeople.map((n) => (
                  <li key={n}><span>{n}</span><button className="icon-plain" onClick={() => setS({ ...s, salespeople: s.salespeople.filter((x) => x !== n) })} aria-label={`Remove ${n}`}><Trash2 size={16} /></button></li>
                ))}
              </ul>
            )}
            <form className="qb-inline-add" onSubmit={(e) => { e.preventDefault(); const n = newPerson.trim(); if (n && !(s.salespeople || []).includes(n)) setS({ ...s, salespeople: [...(s.salespeople || []), n] }); setNewPerson(""); }}>
              <input value={newPerson} onChange={(e) => setNewPerson(e.target.value)} placeholder="Name" maxLength={60} />
              <button className="ghost-sm" disabled={!newPerson.trim()}><Plus size={15} /> Add</button>
            </form>
          </div>

          <div className="field"><span>Terms and conditions</span>
            <div className="lead-chips">
              <button type="button" className={(termsFor || "") === "" ? "on" : ""} onClick={() => setTermsFor("")}>All services</button>
              {services.map((v) => <button type="button" key={v.key} className={termsFor === v.key ? "on" : ""} onClick={() => setTermsFor(v.key)}>{v.label}</button>)}
            </div>
            <textarea rows={6} spellCheck value={((s.terms || {})[termsFor || "_all"]) || ""} style={{ marginTop: 8 }}
              placeholder={termsFor ? "Terms just for this service (leave empty to use the All services terms)" : "Terms used on every quote unless a service has its own"}
              onChange={(e) => setS({ ...s, terms: { ...(s.terms || {}), [termsFor || "_all"]: e.target.value } })} />
          </div>

          <div className="row-actions">
            <button className="primary-sm" onClick={save} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : "Save quote settings"}</button>
          </div>
          {msg && <p className="muted small">{msg}</p>}
        </>
      )}
    </section>
  );
}
