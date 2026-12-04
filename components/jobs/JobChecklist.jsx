"use client";

import { useEffect, useState } from "react";
import { CheckSquare, Square, Plus, X, Loader2 } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadChecklistRules, checklistFor, tickCheck, setExtraChecks } from "@/lib/field";

// The crew's checklist for this job: items for this kind of work (Settings → Job checklists) plus any added here.
export default function JobChecklist({ account, job, onChange }) {
  const manager = isManager(account);
  const [rules, setRules] = useState(null);
  const [done, setDone] = useState(job.checklist_done || {});
  const [extra, setExtra] = useState(job.checklist_extra || []);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { loadChecklistRules(account).then(setRules); }, [account]);
  if (!rules) return null;
  const items = checklistFor({ ...job, checklist_extra: extra }, rules);
  if (!items.length && !manager) return null;
  const count = items.filter((i) => done[i]).length;

  async function toggle(item) {
    setBusy(item);
    const r = await tickCheck(job.id, item, !done[item]);
    setBusy("");
    if (r.error) return setErr(r.error);
    setDone(r.done || {});
    if (onChange) onChange();
  }
  async function saveExtra(list) {
    const er = await setExtraChecks(job.id, list);
    if (er) return setErr(er);
    setExtra(list);
  }

  return (
    <section className="panel">
      <div className="sec-head"><h2 className="card-label">Checklist</h2>{items.length > 0 && <span className={`jcl-count${count === items.length ? " all" : ""}`}>{count}/{items.length}</span>}</div>
      {err && <p className="auth-msg">{err}</p>}
      <ul className="jcl">
        {items.map((i) => (
          <li key={i}>
            <button className={done[i] ? "on" : ""} onClick={() => toggle(i)} disabled={busy === i} aria-pressed={!!done[i]}>
              {busy === i ? <Loader2 size={20} className="spin" /> : done[i] ? <CheckSquare size={20} /> : <Square size={20} />}
              <span className="grow">{i}{done[i] && <small>{done[i].by} · {new Date(done[i].at).toLocaleString("en-CA", { timeStyle: "short", dateStyle: "short" })}</small>}</span>
            </button>
            {manager && extra.includes(i) && <button className="icon-plain" onClick={() => saveExtra(extra.filter((x) => x !== i))} aria-label={`Remove ${i}`}><X size={15} /></button>}
          </li>
        ))}
      </ul>
      {manager && (
        <form className="qb-inline-add" onSubmit={(e) => { e.preventDefault(); const t = adding.trim(); if (t && !items.includes(t)) saveExtra([...extra, t]); setAdding(""); }}>
          <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add an item just for this job" maxLength={200} />
          <button className="ghost-sm" disabled={!adding.trim()}><Plus size={15} /> Add</button>
        </form>
      )}
    </section>
  );
}
