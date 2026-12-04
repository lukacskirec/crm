"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, X, ListChecks, RotateCcw } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadChecklistRules, saveChecklistRules, STARTER_CHECKLISTS } from "@/lib/field";

// Owners and managers: the checklist crews see for each kind of work.
export default function ChecklistSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [rules, setRules] = useState(null);
  const [addTo, setAddTo] = useState({});
  const [newWhen, setNewWhen] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (allowed) loadChecklistRules(account).then(setRules); }, [allowed, account]);
  if (!allowed) return null;

  const add = (i) => {
    const t = (addTo[i] || "").trim();
    if (!t) return;
    setRules(rules.map((r, j) => (j === i && !r.items.includes(t) ? { ...r, items: [...r.items, t] } : r)));
    setAddTo({ ...addTo, [i]: "" });
  };
  async function save(list = rules) {
    setBusy(true);
    const er = await saveChecklistRules(account, list.map((r) => ({ when: r.when.trim() || "*", items: r.items.filter(Boolean) })).filter((r) => r.items.length));
    setBusy(false);
    setMsg(er || "Checklists saved.");
  }

  return (
    <section className="panel" id="checklists">
      <h2><ListChecks size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Job checklists</h2>
      <p className="muted small">Crews tick these off on the job page. A list shows on any job whose service, notes or line items mention its word. &ldquo;*&rdquo; means every job.</p>
      {!rules ? <Loader2 className="spin" size={18} /> : (
        <>
          <ul className="ups-rules">
            {rules.map((r, i) => (
              <li key={i}>
                <div className="ups-when">
                  <span className="muted small">{r.when === "*" ? "Every job" : "When it mentions"}</span>
                  <input value={r.when} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, when: e.target.value } : x)))} aria-label="Trigger word" />
                  <button className="icon-plain" onClick={() => setRules(rules.filter((_, j) => j !== i))} aria-label={`Remove list for ${r.when}`}><Trash2 size={16} /></button>
                </div>
                <div className="lead-chips ups-chips">
                  {r.items.map((x) => (
                    <span key={x} className="ups-chip">{x}<button type="button" onClick={() => setRules(rules.map((y, j) => (j === i ? { ...y, items: y.items.filter((z) => z !== x) } : y)))} aria-label={`Remove ${x}`}><X size={13} /></button></span>
                  ))}
                  <form className="ups-add" onSubmit={(e) => { e.preventDefault(); add(i); }}>
                    <input value={addTo[i] || ""} onChange={(e) => setAddTo({ ...addTo, [i]: e.target.value })} placeholder="+ item…" maxLength={200} aria-label={`Add an item for ${r.when}`} />
                  </form>
                </div>
              </li>
            ))}
          </ul>
          <form className="qb-inline-add" onSubmit={(e) => { e.preventDefault(); const w = newWhen.trim(); if (w) setRules([...rules, { when: w, items: [] }]); setNewWhen(""); }}>
            <input value={newWhen} onChange={(e) => setNewWhen(e.target.value)} placeholder="New list, e.g. snow" maxLength={40} />
            <button className="ghost-sm" disabled={!newWhen.trim()}><Plus size={15} /> Add</button>
          </form>
          <div className="row-actions">
            <button type="button" className="qb-mini" onClick={() => { setRules(STARTER_CHECKLISTS); save(STARTER_CHECKLISTS); }}><RotateCcw size={13} /> Starter lists</button>
            <span className="grow" />
            <button className="primary-sm" onClick={() => save()} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : "Save checklists"}</button>
          </div>
          {msg && <p className="muted small">{msg}</p>}
        </>
      )}
    </section>
  );
}
