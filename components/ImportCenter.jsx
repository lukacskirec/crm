"use client";

// Settings → Import: clients, quotes, invoices, jobs, payments, expenses and services from other apps.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Upload, Download, Loader2, Check, AlertTriangle, Undo2, ChevronRight, ChevronLeft, Users, FileText, Receipt, CalendarDays, Wallet, ShoppingCart, Tags, X, Pencil } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { readAny, pickFromZip, detectSource, SOURCES, KINDS, guessColumns, rememberedColumns, rememberColumns, dateOrder, buildRecords, clientIndex, templateCsv, parseDate, money } from "@/lib/importAll";
import { loadImports, undoImport, loadContext, checkRecords, runImport, clearPaidBefore } from "@/lib/importRun";
import { loadServices } from "@/lib/quoteBuilder";
import { celebrate } from "@/lib/celebrate";

const CARDS = [
  { kind: "clients", label: "Clients", icon: Users, color: "#2563eb", note: "Names, phones, emails, addresses" },
  { kind: "quotes", label: "Quotes", icon: FileText, color: "#7c3aed", note: "With line items and status" },
  { kind: "invoices", label: "Invoices", icon: Receipt, color: "#16a34a", note: "Paid, owing and overdue" },
  { kind: "jobs", label: "Jobs and visits", icon: CalendarDays, color: "#ea580c", note: "Past and upcoming" },
  { kind: "payments", label: "Payments", icon: Wallet, color: "#0891b2", note: "Matched to invoices" },
  { kind: "expenses", label: "Expenses", icon: ShoppingCart, color: "#dc2626", note: "Fuel, materials, receipts" },
  { kind: "services", label: "Services and prices", icon: Tags, color: "#ca8a04", note: "Your price list" },
];
const LINKS = { quotes: "/quotes", invoices: "/invoices", jobs: "/jobs", payments: "/invoices", expenses: "/expenses", services: "/settings?s=quotes" };

const HOWTO = {
  jobber: ["In Jobber, open the list you want (Clients, Quotes, Jobs or Invoices).", "Set the filter to show everything (All, any date).", "Tap Export (or the ⋯ menu → Export CSV) and save the file.", "Upload it here. A ZIP of several CSVs works too."],
  housecall: ["In Housecall Pro, open Customers, Estimates, Jobs or Invoices.", "Pick the date range you want (or all time).", "Use the Export / Download CSV button.", "Upload the CSV here."],
  quickbooks: ["In QuickBooks Online go to Reports.", "Invoices: run Invoice List (or Transaction Detail by Account). Quotes: Estimates by Customer. Expenses: Expenses by Vendor Summary or Transaction List.", "Set the date range to All Dates, then Export → Export to Excel.", "Upload the .xlsx here."],
  spreadsheet: ["Download the template below, or use your own spreadsheet.", "One row per line item is fine: rows with the same number are joined into one quote or invoice.", "Save it as CSV or Excel (.xlsx) and upload it here."],
};

const fmt = (n) => (n == null || isNaN(n) ? "—" : `$${Number(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const ago = (d) => new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });

function download(kind) {
  const blob = new Blob([templateCsv(kind)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `crewly-${kind}-template.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function History({ list, onUndo, busy }) {
  if (!list.length) return null;
  return (
    <section className="panel ic">
      <h2>Past imports</h2>
      <ul className="ic-hist">
        {list.map((x) => {
          const c = x.counts || {};
          const fresh = !x.undone_at && Date.now() - new Date(x.created_at).getTime() < 7 * 86400000;
          return (
            <li key={x.id}>
              <span className="grow">
                <b>{(KINDS[x.kind] && KINDS[x.kind].label) || "Clients"}</b>{c.added || 0} added{c.clients_added ? ` + ${c.clients_added} new clients` : ""}
                <small className="muted">{ago(x.created_at)}{x.source ? ` · ${SOURCES[x.source] || x.source}` : ""}{x.file_name ? ` · ${x.file_name}` : ""}{x.undone_at ? " · undone" : ""}</small>
              </span>
              {fresh && <button className="ghost slim" disabled={busy === x.id} onClick={() => onUndo(x)}>{busy === x.id ? <Loader2 size={15} className="spin" /> : <Undo2 size={15} />} Undo</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function ImportCenter({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [kind, setKind] = useState("");
  const [hist, setHist] = useState([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const refresh = () => loadImports().then((r) => { setHist(r.list); if (r.error) setMsg(r.error); });
  useEffect(() => { if (allowed) refresh(); }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!allowed) return <section className="panel"><p className="muted">Only owners and managers on a signed-in account can import.</p></section>;

  async function undo(x) {
    if (!window.confirm(`Undo this import? Everything it added is removed (clients it added stay if something else uses them).`)) return;
    setBusy(x.id);
    const r = await undoImport(x.id);
    setBusy("");
    if (r.error) { setMsg(r.error); return; }
    const c = r.result || {};
    setMsg(`Removed ${Object.entries(c).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing"}.`);
    refresh();
  }

  if (kind) return <Wizard account={account} kind={kind} onClose={() => { setKind(""); refresh(); }} />;
  return (
    <>
      <section className="panel ic">
        <h2>Import from another app</h2>
        <p className="muted small">Bring over what you had in Jobber, Housecall Pro, QuickBooks or a spreadsheet. Importing the same file twice skips what&rsquo;s already here, nothing imported sends texts or emails, and you can undo an import for 7 days.</p>
        <div className="ic-grid">
          {CARDS.map((c) => {
            const Icon = c.icon;
            const inner = (<><span className="ic-ico" style={{ background: c.color }}><Icon size={18} /></span><span className="grow"><b>{c.label}</b><small className="muted">{c.note}</small></span><ChevronRight size={16} className="muted" /></>);
            return c.kind === "clients"
              ? <Link key={c.kind} href="/customers/import" className="ic-card">{inner}</Link>
              : <button key={c.kind} className="ic-card" onClick={() => setKind(c.kind)}>{inner}</button>;
          })}
        </div>
        <p className="muted small">Start with clients, then quotes, jobs and invoices, then payments. Each one finds its client by the other app&rsquo;s client ID, email, phone, or name and address.</p>
      </section>
      {msg && <p className="auth-msg">{msg}</p>}
      <History list={hist} onUndo={undo} busy={busy} />
    </>
  );
}

function Wizard({ account, kind, onClose }) {
  const K = KINDS[kind];
  const today = new Date().toISOString().slice(0, 10);
  const [step, setStep] = useState("pick"); // pick → zip → map → check → run → done
  const [how, setHow] = useState("jobber");
  const [file, setFile] = useState(null);
  const [zip, setZip] = useState(null);
  const [rows, setRows] = useState([]);
  const [mapping, setMapping] = useState([]);
  const [order, setOrder] = useState("mdy");
  const [askOrder, setAskOrder] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [services, setServices] = useState([]);
  const [recs, setRecs] = useState([]);
  const [createClients, setCreateClients] = useState(true);
  const [addSvc, setAddSvc] = useState(true);
  const [remindOld, setRemindOld] = useState(false);
  const [fixing, setFixing] = useState(-1);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef(null);
  const headers = rows[0] || [];
  const source = useMemo(() => detectSource(headers), [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  function takeRows(data) {
    if (!data || data.length < 2) { setErr("That file has no rows under the headings."); return; }
    setRows(data);
    setMapping(rememberedColumns(kind, data[0]) || guessColumns(kind, data[0]));
    setStep("map");
  }
  async function pick(f) {
    if (!f) return;
    setErr(""); setBusy(true);
    try {
      const r = await readAny(f);
      setFile(f);
      if (r.zip) {
        const best = pickFromZip(r.zip.names, kind);
        setZip(r.zip);
        if (best) takeRows(await r.zip.read(best)); else setStep("zip");
      } else takeRows(r.rows);
    } catch (e) { setErr(e.message || "Couldn't read that file."); }
    setBusy(false);
  }

  const missing = K.required.filter((f) => !mapping.includes(f) && !(f === "client" && (mapping.includes("email") || mapping.includes("client_id"))));
  const preview = rows.slice(1, 6);

  async function check(ord) {
    setErr(""); setBusy(true);
    const dateCols = mapping.map((m, j) => (["date", "due", "end", "expires"].includes(m) ? j : -1)).filter((j) => j >= 0);
    const o = ord || dateOrder(rows.slice(1).flatMap((r) => dateCols.map((j) => r[j])));
    if (o === "ask" && !ord) { setAskOrder(true); setBusy(false); return; }
    setOrder(o); setAskOrder(false);
    rememberColumns(kind, headers, mapping);
    const [c, svc] = await Promise.all([loadContext(kind), kind === "jobs" ? loadServices(account) : Promise.resolve([])]);
    if (c.error && !c.customers) { setErr(c.error); setBusy(false); return; }
    setCtx(c); setServices(svc || []);
    const built = buildRecords(kind, rows, mapping, { order: o, today });
    setRecs(checkRecords(kind, built, c, clientIndex(c.customers || []), source, { today, services: svc || [] }));
    setStep("check"); setBusy(false);
  }

  const groups = useMemo(() => ({
    new: recs.filter((r) => r.state === "new" && !r.skip),
    already: recs.filter((r) => r.state === "already"),
    problem: recs.filter((r) => r.state === "problem" && !r.skip),
    skipped: recs.filter((r) => r.skip),
  }), [recs]);
  const toSave = groups.new;
  const newClients = ["quotes", "invoices", "jobs"].includes(kind) ? new Set(toSave.filter((r) => !r.client).map((r) => r.email || r.phone || `${r.client_name}|${r.address}`)).size : 0;
  const newSvc = kind === "jobs" ? [...new Set(toSave.map((r) => String(r.service || "").trim()).filter((l) => l && !services.some((s) => s.label.toLowerCase() === l.toLowerCase() || l.toLowerCase().includes(s.label.toLowerCase()))))].slice(0, 20) : [];
  const oldOverdue = kind === "invoices" ? toSave.filter((r) => r.due && r.due < new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10) && r.total - (r.paid || 0) > 0).length : 0;

  function patch(i, p) {
    setRecs((list) => list.map((r, j) => {
      if (j !== i) return r;
      const n = { ...r, ...p };
      const probs = r.problems.filter((x) => !(("date" in p && /date/.test(x)) || ("total" in p && /total|Items/.test(x)) || ("amount" in p && /amount/.test(x)) || ("client_name" in p && /client/.test(x))));
      return { ...n, problems: probs, state: probs.length ? "problem" : "new", diff: "total" in p ? 0 : n.diff };
    }));
  }

  async function go() {
    setStep("run"); setErr(""); setProgress(0);
    const list = toSave.map((r) => ({ ...r }));
    if (kind === "payments") await clearPaidBefore([...new Set(list.map((r) => r.invoice_id).filter(Boolean))]);
    const r = await runImport(account, kind, list, { source, fileName: file ? file.name : "", mapping, createClients, addServices: addSvc ? newSvc : [], services: [...services], team: (ctx && ctx.team) || [], remindOld, today, onProgress: setProgress });
    setResult(r);
    if (r.error) setErr(r.error);
    if (r.added) celebrate({ sound: false });
    setStep("done");
  }

  return (
    <section className="panel ic">
      <div className="ic-head">
        <button className="icon-plain" onClick={onClose} aria-label="Back"><ChevronLeft size={20} /></button>
        <h2 className="grow">Import {K.label.toLowerCase()}</h2>
        {step !== "pick" && step !== "run" && step !== "done" && <button className="ghost slim" onClick={() => { setStep("pick"); setRows([]); setZip(null); setFile(null); }}>Start over</button>}
      </div>

      {step === "pick" && <>
        <div className={`ic-drop${drag ? " on" : ""}`} onClick={() => input.current && input.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}>
          {busy ? <Loader2 className="spin" /> : <Upload size={26} />}
          <b>Choose a file</b>
          <small className="muted">CSV, Excel (.xlsx) or a ZIP export</small>
          <input ref={input} type="file" hidden accept=".csv,.xlsx,.zip,text/csv" onChange={(e) => pick(e.target.files[0])} />
        </div>
        <button className="ghost slim" onClick={() => download(kind)}><Download size={15} /> Download the template</button>
        <div className="ic-how">
          <div className="seg">
            {Object.keys(HOWTO).map((k) => <button key={k} className={how === k ? "on" : ""} onClick={() => setHow(k)}>{SOURCES[k]}</button>)}
          </div>
          <ol>{HOWTO[how].map((s, i) => <li key={i}>{s}</li>)}</ol>
        </div>
      </>}

      {step === "zip" && zip && <>
        <p className="muted small">That ZIP has several files. Which one has your {K.label.toLowerCase()}?</p>
        <ul className="ic-hist">{zip.names.map((n) => <li key={n}><button className="ic-card" onClick={async () => takeRows(await zip.read(n))}><span className="grow">{n.split("/").pop()}</span><ChevronRight size={16} /></button></li>)}</ul>
      </>}

      {step === "map" && <>
        <p className="muted small">{file && file.name} · {rows.length - 1} rows{source !== "spreadsheet" ? ` · looks like ${SOURCES[source]}` : ""}. Match each column to what it holds; we remember this for next time.</p>
        <div className="ic-map">
          {headers.map((h, j) => (
            <div key={j} className="ic-col">
              <div className="ic-colhead"><b>{h || `Column ${j + 1}`}</b>
                <select value={mapping[j] || ""} onChange={(e) => { const m = [...mapping]; const v = e.target.value; if (v) m.forEach((x, i) => { if (x === v) m[i] = ""; }); m[j] = v; setMapping(m); }}>
                  <option value="">Don&rsquo;t import</option>
                  {K.fields.map(([f, label]) => <option key={f} value={f}>{label}</option>)}
                </select>
              </div>
              {preview.map((r, i) => <div key={i} className="ic-cell">{String(r[j] ?? "") || <span className="muted">—</span>}</div>)}
            </div>
          ))}
        </div>
        {missing.length > 0 && <p className="auth-msg">Pick a column for: {missing.map((f) => (K.fields.find((x) => x[0] === f) || [, f])[1]).join(", ")}</p>}
        {askOrder ? (
          <div className="ic-ask">
            <b>How are dates written in this file?</b>
            <p className="muted small">A date like {rows.slice(1).map((r) => r[mapping.indexOf("date")]).find((v) => /^\d{1,2}[/.-]\d{1,2}/.test(String(v || ""))) || "04/05/2026"} could be either.</p>
            <div className="ic-btns">
              <button className="primary-sm" onClick={() => check("mdy")}>Month first (US, QuickBooks)</button>
              <button className="primary-sm" onClick={() => check("dmy")}>Day first</button>
            </div>
          </div>
        ) : <button className="primary" disabled={missing.length > 0 || busy} onClick={() => check()}>{busy ? <Loader2 size={16} className="spin" /> : null} Check {K.label.toLowerCase()}</button>}
      </>}

      {step === "check" && <>
        <div className="ic-sum">
          <div><b>{groups.new.length}</b><small>new</small></div>
          <div><b>{groups.already.length}</b><small>already in Crewly</small></div>
          <div className={groups.problem.length ? "bad" : ""}><b>{groups.problem.length}</b><small>need a look</small></div>
        </div>
        {groups.already.length > 0 && <p className="muted small">The {groups.already.length} already here are skipped, so nothing is doubled.</p>}
        {groups.problem.length > 0 && (
          <ul className="ic-probs">
            {recs.map((r, i) => (r.state !== "problem" || r.skip ? null : (
              <li key={i}>
                <div className="ic-prob-row">
                  <AlertTriangle size={15} className="ic-warn" />
                  <span className="grow"><b>{r.number ? `#${r.number} ` : ""}{r.client_name || r.vendor || r.name || ""}</b><small className="muted">{r.problems.join(" · ")}</small></span>
                  <button className="icon-plain" onClick={() => setFixing(fixing === i ? -1 : i)} aria-label="Fix"><Pencil size={15} /></button>
                  <button className="ghost slim" onClick={() => patch(i, { skip: true })}>Skip</button>
                </div>
                {fixing === i && (
                  <div className="ic-fix">
                    {r.problems.some((x) => /client/.test(x)) && <label className="field"><span>Client name</span><input defaultValue={r.client_name || ""} onBlur={(e) => e.target.value.trim() && patch(i, { client_name: e.target.value.trim(), client: null })} /></label>}
                    {r.problems.some((x) => /date/.test(x)) && <label className="field"><span>Date</span><input type="date" onChange={(e) => e.target.value && patch(i, { date: parseDate(e.target.value) })} /></label>}
                    {r.problems.some((x) => /total|Items/.test(x)) && <label className="field"><span>Total</span><input inputMode="decimal" defaultValue={r.total ?? ""} onBlur={(e) => { const t = money(e.target.value); if (t != null) patch(i, { total: t, tax: r.subtotal != null ? Math.max(0, Math.round((t - r.subtotal) * 100) / 100) : r.tax }); }} /></label>}
                    {r.problems.some((x) => /amount/.test(x)) && <label className="field"><span>Amount</span><input inputMode="decimal" onBlur={(e) => { const t = money(e.target.value); if (t) patch(i, { amount: t }); }} /></label>}
                    {r.problems.some((x) => /No invoice/.test(x)) && <p className="muted small">Import the invoices first, then this payment will find it.</p>}
                  </div>
                )}
              </li>
            )))}
          </ul>
        )}
        {groups.skipped.length > 0 && <p className="muted small">{groups.skipped.length} skipped. <button className="link" onClick={() => setRecs((l) => l.map((r) => ({ ...r, skip: false })))}>Bring them back</button></p>}
        {newClients > 0 && <label className="toggle-row big"><input type="checkbox" checked={createClients} onChange={(e) => setCreateClients(e.target.checked)} /> Add {newClients} client{newClients === 1 ? "" : "s"} who aren&rsquo;t in Crewly yet{!createClients ? " (otherwise their rows are skipped)" : ""}</label>}
        {newSvc.length > 0 && <label className="toggle-row big"><input type="checkbox" checked={addSvc} onChange={(e) => setAddSvc(e.target.checked)} /> Add service types: {newSvc.slice(0, 6).join(", ")}{newSvc.length > 6 ? ` +${newSvc.length - 6}` : ""}</label>}
        {oldOverdue > 0 && <label className="toggle-row big"><input type="checkbox" checked={remindOld} onChange={(e) => setRemindOld(e.target.checked)} /> Send payment reminders for the {oldOverdue} invoice{oldOverdue === 1 ? "" : "s"} more than 60 days overdue too</label>}
        {kind === "payments" && <p className="muted small">Invoices that came in marked as paid get these real payments instead of the &ldquo;paid before import&rdquo; amount, so nothing is counted twice.</p>}
        <SampleList kind={kind} list={groups.new.slice(0, 5)} />
        <button className="primary" disabled={!groups.new.length} onClick={go}>Import {groups.new.length} {groups.new.length === 1 ? K.one : K.label.toLowerCase()}</button>
      </>}

      {step === "run" && <div className="ic-run"><Loader2 className="spin" /><b>Importing… {progress}%</b><div className="ic-bar"><span style={{ width: `${progress}%` }} /></div><small className="muted">Keep this screen open.</small></div>}

      {step === "done" && result && <div className="ic-run">
        {result.added ? <Check size={28} className="ic-ok" /> : <X size={28} className="ic-warn" />}
        <b>{result.added || 0} {result.added === 1 ? K.one : K.label.toLowerCase()} imported{result.clientsAdded ? `, plus ${result.clientsAdded} new clients` : ""}</b>
        {err && <p className="auth-msg">{err}</p>}
        <div className="ic-btns">
          {LINKS[kind] && result.added > 0 && <Link className="primary-sm" href={LINKS[kind]}>See them</Link>}
          {result.importId && result.added > 0 && <button className="ghost slim" onClick={async () => { if (!window.confirm("Undo this import?")) return; const u = await undoImport(result.importId); if (u.error) setErr(u.error); else onClose(); }}><Undo2 size={15} /> Undo this import</button>}
          <button className="ghost slim" onClick={onClose}>Done</button>
        </div>
        <small className="muted">You can undo it from Settings → Import for 7 days.</small>
      </div>}

      {err && step !== "done" && <p className="auth-msg">{err}</p>}
    </section>
  );
}

function SampleList({ kind, list }) {
  if (!list.length) return null;
  return (
    <div className="ic-sample">
      <small className="muted">First few:</small>
      {list.map((r, i) => (
        <div key={i} className="ic-srow">
          {kind === "quotes" || kind === "invoices" ? <><span className="grow">{r.number ? `#${r.number} · ` : ""}{r.client_name}{r.client ? "" : <em className="muted"> (new client)</em>}<small className="muted">{r.date} · {r.items.length} item{r.items.length === 1 ? "" : "s"} · {kind === "invoices" ? r.status.replace("_", " ") : r.status}</small></span><b>{fmt(r.total)}</b></>
            : kind === "jobs" ? <><span className="grow">{r.client_name}{r.client ? "" : <em className="muted"> (new client)</em>}<small className="muted">{r.date || "unscheduled"}{r.time ? ` ${r.time}` : ""} · {r.service || "job"} · {r.status}</small></span><b>{fmt(r.price)}</b></>
            : kind === "payments" ? <><span className="grow">Invoice #{r.invoice}<small className="muted">{r.date} · {r.method || "payment"}</small></span><b>{fmt(r.amount)}</b></>
            : kind === "expenses" ? <><span className="grow">{r.vendor || "Expense"}<small className="muted">{r.date} · {r.category || "other"}</small></span><b>{fmt(r.amount)}</b></>
            : <><span className="grow">{r.name}<small className="muted">{r.unit ? `per ${r.unit}` : r.description}</small></span><b>{fmt(r.price)}</b></>}
        </div>
      ))}
    </div>
  );
}
