"use client";

import { useEffect, useState } from "react";
import { CheckSquare, Square, Plus, X, Loader2, Clock } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadChecklistRules, checklistFor, setExtraChecks } from "@/lib/field";
import { sendOrSave, isOffline } from "@/lib/offline";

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
  useEffect(() => { setDone(job.checklist_done || {}); }, [job.checklist_done]);
  if (!rules) return null;
  const items = checklistFor({ ...job, checklist_extra: extra }, rules);
  if (!items.length && !manager) return null;
  const count = items.filter((i) => done[i]).length;

  // ticks save straight away with signal, or on this phone (sent in order) when there's none
  async function toggle(item) {
    setBusy(item); setErr("");
    const on = !done[item];
    const r = await sendOrSave(account, "check", { job: job.id, item, done: on, name: job.customer_name || "" });
    setBusy("");
    if (!r.ok) return setErr(/tick_job_check|schema cache/.test(r.error || "") ? "Checklists need database update 025." : r.error);
    if (r.queued) setDone((d) => { const n = { ...d }; if (on) n[item] = { by: (account.profile && account.profile.full_name) || "You", at: new Date().toISOString(), pending: true }; else delete n[item]; return n; });
    else setDone(r.data || {});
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
              <span className="grow">{i}{done[i] && <small>{done[i].pending ? <><Clock size={11} /> Saved on this phone · </> : null}{done[i].by} · {new Date(done[i].at).toLocaleString("en-CA", { timeStyle: "short", dateStyle: "short" })}</small>}</span>
            </button>
            {manager && extra.includes(i) && <button className="icon-plain" onClick={() => saveExtra(extra.filter((x) => x !== i))} aria-label={`Remove ${i}`}><X size={15} /></button>}
          </li>
        ))}
      </ul>
      {manager && !isOffline() && (
        <form className="qb-inline-add" onSubmit={(e) => { e.preventDefault(); const t = adding.trim(); if (t && !items.includes(t)) saveExtra([...extra, t]); setAdding(""); }}>
          <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add an item just for this job" maxLength={200} />
          <button className="ghost-sm" disabled={!adding.trim()}><Plus size={15} /> Add</button>
        </form>
      )}
    </section>
  );
}
