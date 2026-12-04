"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Upload, X, Loader2, Sparkles, Plus, Trash2, Check, Receipt, Search, FileText } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { EXPENSE_CATS, prepareReceipt, uploadReceipt, scanReceipt, saveExpense, splitEvenly, receiptUrls } from "@/lib/expenses";
import { todayISO } from "@/lib/dashboard";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Snap a receipt → AI fills it in → pick where it goes → save. Built to take seconds on a phone.
export default function AddExpense({ account, onClose, onSaved, presetJobId = null, existing = null }) {
  const manager = isManager(account);
  const me = account.user ? account.user.id : null;
  const [step, setStep] = useState(existing ? "form" : "photo");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState("");
  const [scanned, setScanned] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [jobTerm, setJobTerm] = useState("");
  const [pickJob, setPickJob] = useState(false);
  const fileCam = useRef(null);
  const fileUp = useRef(null);
  const [f, setF] = useState(() => existing ? {
    id: existing.id, vendor: existing.vendor || "", spent_on: existing.spent_on, subtotal: existing.subtotal ?? "", tax: existing.tax ?? "",
    amount: existing.amount, category: existing.category, description: existing.description || "", scope: existing.scope || "overhead",
    customer_id: existing.customer_id || "", reimbursable: !!existing.reimbursable, receipt_path: existing.receipt_path || "",
    splits: (existing.expense_allocations || []).filter((a) => a.job_id).map((a) => ({ job_id: a.job_id, customer_id: a.customer_id, amount: a.amount })),
  } : {
    vendor: "", spent_on: todayISO(), subtotal: "", tax: "", amount: "", category: "materials", description: "",
    scope: presetJobId ? "job" : "job", customer_id: "", reimbursable: !manager, receipt_path: "",
    splits: presetJobId ? [{ job_id: presetJobId, amount: "" }] : [],
  });
  const set = (patch) => setF((x) => ({ ...x, ...patch }));

  // jobs to pick from: today's (yours first), then active, then recent
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
      const [j, c] = await Promise.all([
        supabase.from("jobs").select("id, customer_id, customer_name, service, address, scheduled_on, status, crew_ids").or(`scheduled_on.gte.${since},scheduled_on.is.null`).order("scheduled_on", { ascending: false, nullsFirst: true }).limit(300),
        supabase.from("customers").select("id, name, address").order("name").limit(1000),
      ]);
      const list = j.data || [];
      const today = todayISO();
      const score = (x) => (x.scheduled_on === today ? ((x.crew_ids || []).includes(me) ? 0 : 1) : ["in_progress", "scheduled"].includes(x.status) ? 2 : 3);
      list.sort((a, b) => score(a) - score(b));
      setJobs(list);
      setCustomers(c.data || []);
      // an employee with exactly one job today: put the receipt on it
      if (!existing && !presetJobId) {
        const mineToday = list.filter((x) => x.scheduled_on === today && (x.crew_ids || []).includes(me));
        if (mineToday.length === 1) setF((x) => (x.splits.length ? x : { ...x, splits: [{ job_id: mineToday[0].id, customer_id: mineToday[0].customer_id, amount: "" }] }));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (existing && existing.receipt_path) receiptUrls([existing.receipt_path]).then((u) => setPreview(u[existing.receipt_path] || ""));
  }, [existing]);

  const jobById = useMemo(() => Object.fromEntries(jobs.map((j) => [j.id, j])), [jobs]);
  const jobLabel = (j) => (j ? `${j.customer_name || "Job"}${j.service ? ` · ${j.service}` : ""}${j.scheduled_on ? ` · ${new Date(`${j.scheduled_on}T12:00:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : ""}` : "Job");
  const shownJobs = jobs.filter((j) => !f.splits.some((s) => s.job_id === j.id) && (!jobTerm || [j.customer_name, j.service, j.address].some((v) => (v || "").toLowerCase().includes(jobTerm.toLowerCase())))).slice(0, 8);

  async function onPhoto(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setErr("");
    setBusy("upload");
    try {
      const prepared = await prepareReceipt(file);
      if (!prepared.pdf) setPreview(URL.createObjectURL(prepared.blob));
      const [path, data] = await Promise.all([uploadReceipt(account, prepared), (setBusy("scan"), scanReceipt(account, prepared))]);
      const patch = { receipt_path: path };
      if (data) {
        if (data.vendor) patch.vendor = data.vendor;
        if (data.date) patch.spent_on = data.date;
        if (data.subtotal != null) patch.subtotal = data.subtotal;
        if (data.tax != null) patch.tax = data.tax;
        if (data.total != null) patch.amount = data.total;
        else if (data.subtotal != null) patch.amount = r2(data.subtotal + (data.tax || 0));
        if (data.category && EXPENSE_CATS.some((c) => c.key === data.category)) patch.category = data.category;
        setScanned(true);
      }
      setF((x) => {
        const next = { ...x, ...patch };
        if (next.splits.length === 1 && patch.amount != null) next.splits = [{ ...next.splits[0], amount: patch.amount }];
        return next;
      });
      setStep("form");
    } catch (x) {
      setErr(x.message || "Couldn't use that photo.");
    }
    setBusy("");
  }

  // keep a single job's amount in step with the total
  function setTotal(v) {
    setF((x) => ({ ...x, amount: v, splits: x.splits.length === 1 ? [{ ...x.splits[0], amount: v }] : x.splits }));
  }
  function setSubTax(patch) {
    setF((x) => {
      const n = { ...x, ...patch };
      if (n.subtotal !== "" && n.tax !== "") {
        n.amount = r2(Number(n.subtotal) + Number(n.tax));
        if (n.splits.length === 1) n.splits = [{ ...n.splits[0], amount: n.amount }];
      }
      return n;
    });
  }
  function addJob(j) {
    setF((x) => {
      const splits = [...x.splits, { job_id: j.id, customer_id: j.customer_id, amount: "" }];
      const even = splitEvenly(x.amount || 0, splits.length);
      return { ...x, scope: "job", splits: splits.map((s, i) => ({ ...s, amount: even[i] })) };
    });
    setJobTerm("");
    setPickJob(false);
  }
  const splitSum = r2(f.splits.reduce((s, x) => s + r2(x.amount), 0));
  const left = r2(r2(f.amount) - splitSum);

  async function save() {
    setBusy("save");
    setErr("");
    const e = await saveExpense(account, f);
    setBusy("");
    if (e) return setErr(e);
    onSaved && onSaved();
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass ax" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={existing ? "Edit expense" : "Add expense"}>
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{existing ? "Edit expense" : "Add expense"}</h2>

        {step === "photo" && (
          <>
            <div className="ax-snap">
              <button type="button" className="ax-cam" onClick={() => fileCam.current && fileCam.current.click()} disabled={!!busy}>
                {busy ? <Loader2 size={34} className="spin" /> : <Camera size={34} />}
                <b>{busy === "scan" ? "Reading the receipt…" : busy === "upload" ? "Saving the photo…" : "Snap the receipt"}</b>
                <span>{busy ? "Hang tight" : "Opens your camera"}</span>
              </button>
              <div className="ax-alt">
                <button type="button" className="ghost-sm" onClick={() => fileUp.current && fileUp.current.click()} disabled={!!busy}><Upload size={15} /> Upload a photo or PDF</button>
                <button type="button" className="ghost-sm" onClick={() => setStep("form")} disabled={!!busy}><FileText size={15} /> No receipt</button>
              </div>
            </div>
            <input ref={fileCam} type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} />
            <input ref={fileUp} type="file" accept="image/*,application/pdf" hidden onChange={onPhoto} />
            {err && <p className="auth-msg">{err}</p>}
          </>
        )}

        {step === "form" && (
          <>
            {preview ? (
              <a className="ax-receipt" href={preview} target="_blank" rel="noreferrer"><img src={preview} alt="Receipt" /></a>
            ) : f.receipt_path ? <p className="muted small"><Receipt size={14} /> Receipt saved (PDF)</p> : (
              <p className="ax-noreceipt"><Receipt size={15} /> No receipt attached. <button type="button" className="link" onClick={() => setStep("photo")}>Add one</button></p>
            )}
            {scanned && <p className="ax-scanned"><Sparkles size={14} /> Filled in from the receipt. Check it before saving.</p>}

            <div className="form-2">
              <label className="field"><span>Total</span>
                <input type="number" inputMode="decimal" step="0.01" min="0" value={f.amount} onChange={(e) => setTotal(e.target.value)} placeholder="0.00" autoFocus={!scanned} /></label>
              <label className="field"><span>Date</span><input type="date" value={f.spent_on} onChange={(e) => set({ spent_on: e.target.value })} /></label>
            </div>
            <label className="field"><span>Vendor</span><input value={f.vendor} onChange={(e) => set({ vendor: e.target.value })} placeholder="e.g. Home Depot" /></label>
            <div className="form-2">
              <label className="field"><span>Subtotal</span><input type="number" inputMode="decimal" step="0.01" value={f.subtotal} onChange={(e) => setSubTax({ subtotal: e.target.value })} placeholder="optional" /></label>
              <label className="field"><span>Sales tax</span><input type="number" inputMode="decimal" step="0.01" value={f.tax} onChange={(e) => setSubTax({ tax: e.target.value })} placeholder="optional" /></label>
            </div>

            <div className="field"><span>Category</span>
              <div className="ax-cats">
                {EXPENSE_CATS.map((c) => (
                  <button type="button" key={c.key} className={f.category === c.key ? "on" : ""} style={{ "--c": c.color }} onClick={() => set({ category: c.key })}>{c.label}</button>
                ))}
              </div>
            </div>

            <div className="field"><span>What is it for?</span>
              <div className="segx ax-scope">
                {[["job", "A job"], ["client", "A client"], ["overhead", "Overhead"]].map(([k, l]) => (
                  <button type="button" key={k} className={f.scope === k ? "on" : ""} onClick={() => set({ scope: k })}>{l}</button>
                ))}
              </div>
            </div>

            {f.scope === "job" && (
              <div className="ax-splits">
                {f.splits.map((s, i) => (
                  <div className="ax-split" key={s.job_id}>
                    <span className="grow">{jobLabel(jobById[s.job_id])}</span>
                    {f.splits.length > 1 && (
                      <input type="number" inputMode="decimal" step="0.01" value={s.amount} aria-label="Amount for this job"
                        onChange={(e) => setF((x) => ({ ...x, splits: x.splits.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)) }))} />
                    )}
                    <button type="button" className="icon-plain" onClick={() => setF((x) => {
                      const rest = x.splits.filter((_, j) => j !== i);
                      const even = splitEvenly(x.amount || 0, rest.length);
                      return { ...x, splits: rest.map((y, j) => ({ ...y, amount: even[j] })) };
                    })} aria-label="Remove job"><Trash2 size={16} /></button>
                  </div>
                ))}
                {f.splits.length > 1 && (
                  <p className={`ax-left ${Math.abs(left) > 0.009 ? "bad" : ""}`}>
                    {Math.abs(left) > 0.009 ? `$${Math.abs(left).toFixed(2)} ${left > 0 ? "not assigned yet" : "too much"}` : "Split adds up"}
                    <button type="button" className="link" onClick={() => setF((x) => { const even = splitEvenly(x.amount || 0, x.splits.length); return { ...x, splits: x.splits.map((y, j) => ({ ...y, amount: even[j] })) }; })}>Split evenly</button>
                  </p>
                )}
                {!pickJob ? (
                  <button type="button" className="add-more" onClick={() => setPickJob(true)}><Plus size={15} /> {f.splits.length ? "Split with another job" : "Pick the job"}</button>
                ) : (
                  <div className="ax-jobpick">
                    <label className="search-box"><Search size={16} /><input value={jobTerm} onChange={(e) => setJobTerm(e.target.value)} placeholder="Client, service or address" autoFocus /></label>
                    <ul>
                      {shownJobs.map((j) => <li key={j.id}><button type="button" onClick={() => addJob(j)}>{jobLabel(j)}</button></li>)}
                      {shownJobs.length === 0 && <li className="muted small" style={{ padding: 10 }}>No matching jobs.</li>}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {f.scope === "client" && (
              <label className="field"><span>Client</span>
                <select className="qb-select" value={f.customer_id} onChange={(e) => set({ customer_id: e.target.value })}>
                  <option value="">Choose a client</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            )}
            {f.scope === "overhead" && <p className="muted small">Counts toward running the business, not a specific job.</p>}

            <label className="field"><span>Note <em className="opt">optional</em></span><input value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="What was it for?" /></label>
            <label className="qb-switch ax-reimb"><input type="checkbox" checked={f.reimbursable} onChange={(e) => set({ reimbursable: e.target.checked })} /><span>I paid with my own money: pay me back</span></label>

            {err && <p className="auth-msg">{err}</p>}
            <button className="primary" onClick={save} disabled={busy === "save" || !(Number(f.amount) > 0)}>
              {busy === "save" ? <Loader2 size={20} className="spin" /> : <><Check size={18} /> {existing ? "Save changes" : manager ? "Save expense" : "Submit for approval"}</>}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
