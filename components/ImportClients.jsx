"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Upload, FileSpreadsheet, Check, Loader2, AlertTriangle, Copy as Dup, Undo2, Download, Users, ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { readFile, guessMapping, toClients, checkClients, FIELDS } from "@/lib/importClients";
import { celebrate } from "@/lib/celebrate";

const TEMPLATE = "First name,Last name,Phone,Email,Street address,City,Province,Postal code,Notes,Tags\nMike,Thompson,905-555-0101,mike@example.com,12 Maple Cres,Stouffville,ON,L4A 1A1,Gate code 1234,VIP\n";

export default function ImportClients() {
  const account = useAccount();
  const [step, setStep] = useState(0);
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [mapping, setMapping] = useState([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [tag, setTag] = useState(true);
  const [withDups, setWithDups] = useState(false);
  const [checked, setChecked] = useState([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [progress, setProgress] = useState(0);
  const [inserted, setInserted] = useState([]);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  const headers = rows[0] || [];
  const sample = (j) => (rows.slice(hasHeader ? 1 : 0, (hasHeader ? 1 : 0) + 3).map((r) => r[j]).find((v) => String(v || "").trim()) || "");
  const counts = useMemo(() => ({
    ok: checked.filter((r) => r.status === "ok").length,
    dup: checked.filter((r) => r.status === "dup").length,
    skip: checked.filter((r) => r.status === "skip").length,
  }), [checked]);
  const toImport = checked.filter((r) => r.status === "ok" || (withDups && r.status === "dup"));
  const nameMapped = mapping.some((m) => m === "name" || m === "first" || m === "last" || m === "company");

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!canWriteWork(account) || account.mode !== "cloud") {
    return <div className="page"><header className="page-top"><h1>Import clients</h1></header><section className="panel"><p className="muted">Only owners, managers and reps on a signed-in account can import clients.</p></section></div>;
  }

  async function pick(f) {
    if (!f) return;
    setErr("");
    setBusy("read");
    try {
      const data = await readFile(f);
      if (data.length < 1) throw new Error("That file is empty.");
      setFile(f);
      setRows(data);
      setMapping(guessMapping(data[0]));
      setStep(1);
    } catch (e) {
      setErr(e.message || "Couldn't read that file.");
    }
    setBusy("");
  }

  async function review() {
    setBusy("check");
    setErr("");
    const records = toClients(rows, mapping, { hasHeader, extraTag: tag ? "Imported" : "" });
    const existing = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("customers").select("name, phone, email, address").range(from, from + 999);
      if (error) { setErr(error.message); break; }
      existing.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    setChecked(checkClients(records, existing));
    setBusy("");
    setStep(2);
  }

  async function run() {
    setBusy("import");
    setErr("");
    setProgress(0);
    const ids = [];
    // remembered as one import (database update 051) so it shows in Settings → Import and can be undone for 7 days
    const { data: imp } = await supabase.from("imports").insert({ company_id: account.company.id, kind: "clients", source: "spreadsheet", file_name: file ? file.name : "" }).select("id").single();
    const base = { company_id: account.company.id, created_by: account.user.id, lead_source: "import", ...(imp ? { import_id: imp.id } : {}) };
    const list = toImport.map(({ row, status, why, ...c }) => ({ ...base, ...c }));
    for (let i = 0; i < list.length; i += 200) {
      const chunk = list.slice(i, i + 200);
      let { data, error } = await supabase.from("customers").insert(chunk).select("id");
      if (error && /import_id/.test(error.message || "")) ({ data, error } = await supabase.from("customers").insert(chunk.map(({ import_id, ...rest }) => rest)).select("id"));
      if (error && /company|extra_phones|tags|lead_source/.test(error.message || "")) {
        // older database without the newer client columns: save the basics
        ({ data, error } = await supabase.from("customers").insert(chunk.map(({ company, extra_phones, tags, lead_source, lead_source_detail, ...rest }) => rest)).select("id"));
      }
      if (error) {
        setErr(`Stopped at row ${chunk[0] ? i + 1 : i}: ${error.message}. ${ids.length} clients were imported before that.`);
        break;
      }
      ids.push(...(data || []).map((d) => d.id));
      setProgress(Math.round(((i + chunk.length) / list.length) * 100));
    }
    if (imp) await supabase.from("imports").update({ counts: { added: ids.length } }).eq("id", imp.id);
    setInserted(ids);
    setBusy("");
    setStep(3);
    if (ids.length) celebrate({ sound: false });
  }

  async function undo() {
    if (!window.confirm(`Remove the ${inserted.length} clients you just imported?`)) return;
    setBusy("undo");
    for (let i = 0; i < inserted.length; i += 200) {
      await supabase.from("customers").delete().in("id", inserted.slice(i, i + 200));
    }
    setInserted([]);
    setBusy("");
    setStep(0);
    setRows([]);
    setFile(null);
  }

  function template() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv" }));
    a.download = "crewly-clients-template.csv";
    a.click();
  }

  return (
    <div className="page imp">
      <div className="page-top back-row"><Link href="/customers" className="back-link"><ArrowLeft size={17} /> Clients</Link></div>
      <header className="page-top"><h1 className="grow">Import clients</h1></header>

      <ol className="imp-steps">
        {["File", "Match columns", "Check", "Done"].map((s, i) => (
          <li key={s} className={i === step ? "on" : i < step ? "past" : ""}><span>{i < step ? <Check size={12} strokeWidth={3} /> : i + 1}</span>{s}</li>
        ))}
      </ol>
      {err && <p className="auth-msg">{err}</p>}

      {step === 0 && (
        <>
          <label className={`imp-drop ${drag ? "drag" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}>
            <input ref={inputRef} type="file" accept=".csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => pick(e.target.files[0])} hidden />
            <div className="imp-drop-icon">{busy === "read" ? <Loader2 size={30} className="spin" /> : <Upload size={30} />}</div>
            <b>Drop your client list here</b>
            <span>or tap to pick a file · CSV or Excel (.xlsx)</span>
          </label>
          <section className="panel imp-where">
            <h2>Coming from another app?</h2>
            <ul>
              <li><b>Jobber:</b> Clients → the ⋯ menu → Export to CSV.</li>
              <li><b>Housecall Pro:</b> Customers → Export.</li>
              <li><b>QuickBooks:</b> Sales → Customers → Export to Excel.</li>
              <li><b>Phone contacts or Google:</b> Google Contacts → Export → Google CSV.</li>
              <li><b>Your own spreadsheet:</b> any columns work. You&rsquo;ll match them next.</li>
            </ul>
            <button className="ghost slim" onClick={template}><Download size={15} /> Download a blank template</button>
          </section>
        </>
      )}

      {step === 1 && (
        <>
          <section className="panel">
            <div className="imp-file"><FileSpreadsheet size={20} /> <b>{file && file.name}</b> <span className="muted small">{Math.max(0, rows.length - (hasHeader ? 1 : 0))} rows</span></div>
            <p className="muted small">We matched what we could. Check each column and change anything that&rsquo;s off. Columns set to &ldquo;Don&rsquo;t import&rdquo; are left out.</p>
            <label className="toggle-row"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> First row is column names</label>
            <div className="imp-map">
              {headers.map((h, j) => (
                <div key={j} className={`imp-map-row ${mapping[j] ? "on" : ""}`}>
                  <div className="imp-map-col">
                    <b>{hasHeader ? h || `Column ${j + 1}` : `Column ${j + 1}`}</b>
                    <em>{String(hasHeader ? sample(j) : h).slice(0, 40) || "(empty)"}</em>
                  </div>
                  <ChevronRight size={16} className="muted" />
                  <select value={mapping[j] || ""} onChange={(e) => setMapping(mapping.map((m, k) => (k === j ? e.target.value : m)))}>
                    <option value="">Don&rsquo;t import</option>
                    {FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <label className="toggle-row"><input type="checkbox" checked={tag} onChange={(e) => setTag(e.target.checked)} /> Tag them &ldquo;Imported&rdquo; so they&rsquo;re easy to find</label>
            {!nameMapped && <p className="auth-msg">Pick which column has the client&rsquo;s name (Full name, or First and Last name).</p>}
          </section>
          <div className="imp-actions">
            <button className="ghost" onClick={() => { setStep(0); setRows([]); }}>Pick another file</button>
            <button className="primary" disabled={!nameMapped || busy === "check"} onClick={review}>{busy === "check" ? <Loader2 size={18} className="spin" /> : "Check for duplicates"}</button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <div className="imp-stats">
            <div className="ok"><b>{counts.ok}</b><span>new clients</span></div>
            <div className="dup"><b>{counts.dup}</b><span>duplicates</span></div>
            <div className="skip"><b>{counts.skip}</b><span>no name</span></div>
          </div>
          {counts.dup > 0 && (
            <label className="toggle-row"><input type="checkbox" checked={withDups} onChange={(e) => setWithDups(e.target.checked)} /> Import duplicates anyway</label>
          )}
          <section className="panel imp-preview">
            <ul>
              {checked.slice(0, 150).map((r) => (
                <li key={r.row} className={r.status}>
                  <span className="imp-badge">{r.status === "ok" ? <Check size={13} strokeWidth={3} /> : r.status === "dup" ? <Dup size={13} /> : <AlertTriangle size={13} />}</span>
                  <div className="grow">
                    <b>{r.name || <i>No name</i>}</b>
                    <em>{[r.phone, r.email, r.address].filter(Boolean).join(" · ") || "No details"}</em>
                    {r.why && <small>{r.why}{r.status === "dup" && !withDups ? " · skipped" : ""}</small>}
                  </div>
                  <span className="muted small">Row {r.row}</span>
                </li>
              ))}
            </ul>
            {checked.length > 150 && <p className="muted small">…and {checked.length - 150} more.</p>}
          </section>
          <div className="imp-actions">
            <button className="ghost" onClick={() => setStep(1)}>Back</button>
            <button className="primary" disabled={!toImport.length || busy === "import"} onClick={run}>
              {busy === "import" ? <><Loader2 size={18} className="spin" /> {progress}%</> : `Import ${toImport.length} client${toImport.length === 1 ? "" : "s"}`}
            </button>
          </div>
          {busy === "import" && <div className="gs-bar"><i style={{ width: `${progress}%` }} /></div>}
        </>
      )}

      {step === 3 && (
        <section className="panel imp-done">
          <div className="bk-done-check"><Users size={36} /></div>
          <h2>{inserted.length} client{inserted.length === 1 ? "" : "s"} imported</h2>
          <p className="muted">{tag ? "They're tagged “Imported”. " : ""}They&rsquo;re in your Clients list now, ready for quotes, jobs and texts.</p>
          <div className="imp-actions center">
            <Link href="/customers" className="primary">See clients</Link>
            {inserted.length > 0 && <button className="ghost" onClick={undo} disabled={busy === "undo"}>{busy === "undo" ? <Loader2 size={16} className="spin" /> : <Undo2 size={16} />} Undo import</button>}
          </div>
        </section>
      )}
    </div>
  );
}
