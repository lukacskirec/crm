"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Link2, Unlink, RefreshCw, Check, AlertTriangle, Download, Mail, ListChecks, Users, X, BookOpen } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { EXPENSE_CATS } from "@/lib/expenses";
import {
  loadAccounting, saveAccounting, qbCall, syncAll, syncLog, SYNC_SWITCHES, METHODS, buildPackage, emailPackage, packageName, lastMonth,
} from "@/lib/accounting";

const MODES = [
  { key: "quickbooks", label: "QuickBooks Online", hint: "Connect your QuickBooks and Crewly keeps it up to date." },
  { key: "accountant", label: "My accountant", hint: "Crewly packages each month's books for your accountant." },
  { key: "none", label: "Nothing for now", hint: "Keep everything in Crewly." },
];
const ago = (ts) => {
  if (!ts) return "never";
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(ts).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
};

export default function AccountingSettings({ account }) {
  const owner = account.profile && account.profile.role === "owner";
  const [s, setS] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function load() {
    const r = await loadAccounting(account);
    if (r.error) { setErr(r.error); setS(null); return; }
    setErr(""); setS(r.settings);
  }
  useEffect(() => {
    load();
    try { const p = new URLSearchParams(window.location.search); if (p.get("qb") === "connected") setMsg(`Connected to QuickBooks${p.get("name") ? `: ${p.get("name")}` : ""}. Now pick your mappings, then Sync now.`); } catch { /* server */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(patch, ok) {
    if (!owner) return;
    setS((x) => ({ ...x, ...patch }));
    const e = await saveAccounting(account, patch);
    setMsg(e || ok || "Saved.");
  }

  if (err) return <section className="panel"><p className="auth-msg">{err}</p></section>;
  if (!s) return <section className="panel"><Loader2 className="spin" /></section>;

  return (
    <>
      <section className="panel">
        <h2>How your books get done</h2>
        {!owner && <p className="muted small">Only the owner can change this.</p>}
        <div className="pr-choices">
          {MODES.map((m) => (
            <button key={m.key} className={s.mode === m.key ? "on" : ""} disabled={!owner} onClick={() => save({ mode: m.key }, `${m.label} chosen.`)}>
              <b>{m.label}</b><span className="muted small">{m.hint}</span>
            </button>
          ))}
        </div>
        {msg && <p className="auth-msg">{msg}</p>}
      </section>
      {s.mode === "quickbooks" && <QuickBooksPanel account={account} owner={owner} s={s} save={save} reload={load} setMsg={setMsg} />}
      {s.mode === "accountant" && <AccountantPanel account={account} owner={owner} s={s} save={save} />}
    </>
  );
}

// ---------------- QuickBooks ----------------
function QuickBooksPanel({ account, owner, s, save, reload, setMsg }) {
  const [st, setSt] = useState(null);
  const [test, setTest] = useState(false);
  const [busy, setBusy] = useState("");
  const [log, setLog] = useState([]);
  const [sheet, setSheet] = useState("");
  const [sure, setSure] = useState(false);
  const [progress, setProgress] = useState("");

  async function load() {
    const r = await qbCall("status");
    setSt(r);
    if (!r.error && r.connection) setLog(await syncLog(50));
    if (!r.error && r.keys && !r.keys.production && r.keys.sandbox) setTest(true);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function connect() {
    setBusy("connect");
    const r = await qbCall("connect_url", { environment: test ? "sandbox" : "production" });
    if (r.error || !r.url) { setBusy(""); setMsg(r.error || "Couldn't start connecting."); return; }
    window.location.href = r.url;
  }
  async function disconnect() {
    if (!sure) return setSure(true);
    setBusy("disconnect");
    const r = await qbCall("disconnect");
    setBusy(""); setSure(false);
    setMsg(r.error || "Disconnected from QuickBooks. Nothing in QuickBooks was deleted.");
    load();
  }
  async function syncNow(force = true) {
    setBusy("sync"); setProgress("Sending…");
    const r = await syncAll({ force, onProgress: (p) => setProgress(`Sent ${p.done}${p.errors ? `, ${p.errors} need attention` : ""}…`) });
    setBusy(""); setProgress("");
    setMsg(r.error || r.skipped || (r.done || r.errors ? `Sent ${r.done} to QuickBooks${r.errors ? `. ${r.errors} need attention (below).` : "."}` : "Everything is already up to date."));
    load();
  }
  async function retry(l) {
    setBusy(l.id);
    const r = await qbCall("retry", { entity: l.entity, key: l.record_key });
    setBusy("");
    setMsg(r.error || (r.errors ? "Still didn't go through. See the message below." : "Sent."));
    load();
  }

  if (!st) return <section className="panel"><Loader2 className="spin" /></section>;
  if (st.error) return <section className="panel"><p className="auth-msg">{st.error}</p><p className="muted small">The QuickBooks function needs to be deployed to Supabase first.</p></section>;
  const c = st.connection;
  const m = s.mappings || {};
  // latest entry per record, errors first
  const latest = [];
  const seen = new Set();
  for (const l of log) { const k = `${l.entity}:${l.record_key}`; if (!seen.has(k)) { seen.add(k); latest.push(l); } }
  const problems = latest.filter((l) => l.status === "error");

  return (
    <>
      <section className="panel acc-conn">
        {!c ? (
          <>
            <h2>Connect to QuickBooks</h2>
            <p className="muted small">You&rsquo;ll sign in to QuickBooks and approve Crewly. Crewly never sees your QuickBooks password.</p>
            {owner ? (
              <>
                <label className="pr-switch"><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />
                  <span><b>Test mode</b><span className="muted small">Connect an Intuit test company (sandbox) while Crewly&rsquo;s QuickBooks keys are waiting for approval.</span></span></label>
                {st.keys && !(test ? st.keys.sandbox : st.keys.production) && <p className="tc-warn"><AlertTriangle size={15} /> <span className="grow">{test ? "The test keys (QB_DEV_CLIENT_ID and QB_DEV_CLIENT_SECRET)" : "The QuickBooks keys (QB_CLIENT_ID and QB_CLIENT_SECRET)"} aren&rsquo;t in Supabase yet.</span></p>}
                <button className="qb-connect" disabled={!!busy} onClick={connect}>{busy === "connect" ? <Loader2 size={18} className="spin" /> : <Link2 size={18} />} Connect to QuickBooks</button>
              </>
            ) : <p className="muted small">Ask the owner to connect QuickBooks.</p>}
          </>
        ) : (
          <>
            <div className="acc-head">
              <span className="acc-qb">qb</span>
              <div className="grow">
                <b>Connected to {c.company_name || "QuickBooks"}</b>
                <span className="muted small">{c.environment === "sandbox" ? "Test company · " : ""}since {new Date(c.connected_at).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })} · last synced {ago(c.last_sync_at)}</span>
              </div>
            </div>
            {c.last_error && <p className="tc-warn"><AlertTriangle size={15} /> <span className="grow">{c.last_error}</span></p>}
            <div className="btn-row">
              <button className="primary slim acc-sync" disabled={!!busy} onClick={() => syncNow(true)}>{busy === "sync" ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />} Sync now</button>
              {owner && <button className="ghost-sm" onClick={() => setSheet("map")}><ListChecks size={15} /> Mappings</button>}
              {owner && <button className="ghost-sm" onClick={() => setSheet("match")}><Users size={15} /> Match clients</button>}
              {owner && <button className={`ghost-sm${sure ? " danger" : ""}`} disabled={!!busy} onClick={disconnect}><Unlink size={15} /> {sure ? "Tap again to disconnect" : "Disconnect"}</button>}
            </div>
            {progress && <p className="muted small">{progress}</p>}
            {(!m.default_item || !m.tax_code || !m.exempt_tax_code) && <p className="tc-warn"><AlertTriangle size={15} /> <span className="grow">Pick your mappings (product/service and HST codes) so invoices can be sent.</span></p>}
          </>
        )}
      </section>

      {c && (
        <section className="panel">
          <h2>What to send</h2>
          <label className="field"><span>Start syncing from</span>
            <input type="date" value={m.start_date || ""} disabled={!owner} onChange={(e) => save({ mappings: { ...m, start_date: e.target.value } }, "Start date saved.")} />
          </label>
          <p className="muted small">Only records from this date on are sent, so things you already typed into QuickBooks aren&rsquo;t doubled.</p>
          {SYNC_SWITCHES.map((w) => (
            <label key={w.key} className="pr-switch">
              <input type="checkbox" checked={!!(s.sync || {})[w.key]} disabled={!owner} onChange={(e) => save({ sync: { ...s.sync, [w.key]: e.target.checked } }, `${w.label} ${e.target.checked ? "on" : "off"}.`)} />
              <span><b>{w.label}</b><span className="muted small">{w.hint}</span></span>
            </label>
          ))}
        </section>
      )}

      {c && (
        <section className="panel">
          <div className="clock-head"><h2>Recently sent</h2><span className="muted small">{problems.length ? `${problems.length} need attention` : "All good"}</span></div>
          {latest.length === 0 ? <p className="muted small">Nothing sent yet. Tap Sync now.</p> : (
            <ul className="acc-log">
              {[...problems, ...latest.filter((l) => l.status === "ok")].slice(0, 50).map((l) => (
                <li key={l.id} className={l.status}>
                  {l.status === "ok" ? <Check size={15} /> : <AlertTriangle size={15} />}
                  <span className="grow"><b>{l.label || l.entity}</b>{l.status === "error" && <span className="acc-err">{l.message}</span>}<span className="muted small">{ago(l.created_at)}{l.action !== "create" ? ` · ${l.action}` : ""}</span></span>
                  {l.status === "error" && <button className="ghost-sm" disabled={!!busy} onClick={() => retry(l)}>{busy === l.id ? <Loader2 size={14} className="spin" /> : "Retry"}</button>}
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">Crewly sends new things every few minutes while someone has it open. If something fails, it tries again by itself.</p>
        </section>
      )}

      {sheet === "map" && <MappingSheet account={account} s={s} onClose={() => setSheet("")} onSaved={(mappings) => { setSheet(""); save({ mappings }, "Mappings saved. Tap Sync now to send."); reload(); }} />}
      {sheet === "match" && <MatchSheet onClose={() => setSheet("")} onSaved={(n) => { setSheet(""); setMsg(`${n} client${n === 1 ? "" : "s"} matched to QuickBooks customers.`); }} />}
    </>
  );
}

function Pick({ label, value, onChange, options, none = "Not set", hint }) {
  return (
    <label className="field pr-field"><span>{label}</span>
      <select value={value || ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.type ? ` (${o.type})` : ""}</option>)}
      </select>
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

function MappingSheet({ account, s, onClose, onSaved }) {
  const [lists, setLists] = useState(null);
  const [m, setM] = useState({ ...(s.mappings || {}) });
  const [services, setServices] = useState([]);
  const [team, setTeam] = useState([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    qbCall("lists").then((r) => { if (r.error) setErr(r.error); else setLists(r); });
    supabase.from("jobs").select("service").not("service", "is", null).limit(1000).then(({ data }) => setServices([...new Set((data || []).map((j) => String(j.service || "").trim()).filter(Boolean))].sort().slice(0, 40)));
    supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).then(({ data }) => setTeam(data || []));
  }, [account]);
  const set = (k, v) => setM((x) => ({ ...x, [k]: v }));
  const setIn = (k, sub, v) => setM((x) => ({ ...x, [k]: { ...(x[k] || {}), [sub]: v } }));

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass acc-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="QuickBooks mappings">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Mappings</h2>
        <p className="muted small">Where each thing goes in your QuickBooks.</p>
        {err && <p className="auth-msg">{err}</p>}
        {!lists && !err ? <Loader2 className="spin" /> : lists && (
          <>
            <h3 className="pr-h3">Invoices</h3>
            <Pick label="Default product/service" value={m.default_item} onChange={(v) => set("default_item", v)} options={lists.items} hint="Used for invoice lines that don't match a service below." />
            {services.map((sv) => <Pick key={sv} label={`“${sv}” lines`} value={(m.items || {})[sv]} onChange={(v) => setIn("items", sv, v)} options={lists.items} none="Use the default" />)}
            <Pick label="HST tax code (sales)" value={m.tax_code} onChange={(v) => set("tax_code", v)} options={lists.tax_codes.filter((t) => t.taxable)} hint="E.g. HST ON." />
            <Pick label="Tax-exempt code" value={m.exempt_tax_code} onChange={(v) => set("exempt_tax_code", v)} options={lists.tax_codes.filter((t) => !t.taxable).concat(lists.tax_codes.filter((t) => t.taxable))} hint="For invoices or expenses with no HST, e.g. Exempt or Zero-rated." />

            <h3 className="pr-h3">Payments</h3>
            <Pick label="Deposit payments to" value={m.deposit_account} onChange={(v) => set("deposit_account", v)} options={lists.deposit} none="Undeposited funds (QuickBooks default)" />
            {METHODS.map(([k, l]) => <Pick key={k} label={`${l} payments`} value={(m.payment_methods || {})[k]} onChange={(v) => setIn("payment_methods", k, v)} options={lists.payment_methods} none="No payment method" />)}

            <h3 className="pr-h3">Expenses</h3>
            <label className="field pr-field"><span>Paid from</span>
              <select value={(m.paid_from || {}).id || ""} onChange={(e) => { const a = lists.paid_from.find((x) => x.id === e.target.value); set("paid_from", a ? { id: a.id, type: a.type } : null); }}>
                <option value="">Not set</option>
                {lists.paid_from.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
              </select>
            </label>
            <Pick label="HST tax code (purchases)" value={m.purchase_tax_code} onChange={(v) => set("purchase_tax_code", v)} options={lists.tax_codes.filter((t) => t.taxable)} none="Same as sales" />
            <Pick label="Default expense account" value={m.default_expense_account} onChange={(v) => set("default_expense_account", v)} options={lists.expense} />
            {EXPENSE_CATS.map((cat) => <Pick key={cat.key} label={cat.label} value={(m.accounts || {})[cat.key]} onChange={(v) => setIn("accounts", cat.key, v)} options={lists.expense} none="Use the default" />)}

            {(s.sync || {}).time && (
              <>
                <h3 className="pr-h3">Employees (approved hours)</h3>
                {team.map((p) => <Pick key={p.id} label={p.full_name || "No name"} value={(m.employees || {})[p.id]} onChange={(v) => setIn("employees", p.id, v)} options={lists.employees} none="Don't send their hours" />)}
              </>
            )}
            <button className="primary goal-save" onClick={() => onSaved(m)}><Check size={18} /> Save mappings</button>
          </>
        )}
      </div>
    </div>
  );
}

function MatchSheet({ onClose, onSaved }) {
  const [qbs, setQbs] = useState(null);
  const [mine, setMine] = useState([]);
  const [pick, setPick] = useState({});
  const [orig, setOrig] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(true);
  useEffect(() => {
    (async () => {
      const [r, cs, ls] = await Promise.all([
        qbCall("qb_customers"),
        supabase.from("customers").select("id, name, email").order("name").limit(2000),
        supabase.from("quickbooks_links").select("record_key, qb_id").eq("entity", "customer"),
      ]);
      if (r.error) { setErr(r.error); return; }
      const linked = Object.fromEntries((ls.data || []).map((l) => [l.record_key, l.qb_id]));
      const byEmail = {}, byName = {};
      for (const q of r.customers) { if (q.email) byEmail[q.email.toLowerCase()] = q.id; byName[q.name.toLowerCase().trim()] = q.id; }
      const p = {};
      for (const c of cs.data || []) p[c.id] = linked[c.id] || (c.email && byEmail[c.email.toLowerCase()]) || byName[String(c.name || "").toLowerCase().trim()] || "";
      setOrig(linked); setPick(p); setMine(cs.data || []); setQbs(r.customers);
    })();
  }, []);
  const opts = useMemo(() => (qbs || []).slice().sort((a, b) => a.name.localeCompare(b.name)), [qbs]);
  const changed = mine.filter((c) => (pick[c.id] || "") !== (orig[c.id] || ""));
  const shown = onlyOpen ? mine.filter((c) => !orig[c.id]) : mine;

  async function save() {
    setBusy(true);
    const r = await qbCall("match", { pairs: changed.map((c) => ({ customer_id: c.id, qb_id: pick[c.id] || "" })) });
    setBusy(false);
    if (r.error) setErr(r.error); else onSaved(r.matched || 0);
  }
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass acc-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Match clients">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Match clients</h2>
        <p className="muted small">Pair your Crewly clients with customers already in QuickBooks so nobody is added twice. Suggestions match by email, then name.</p>
        {err && <p className="auth-msg">{err}</p>}
        {!qbs && !err ? <Loader2 className="spin" /> : qbs && (
          <>
            <label className="pr-switch"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /><span><b>Only clients not matched yet</b></span></label>
            <ul className="acc-match">
              {shown.slice(0, 400).map((c) => (
                <li key={c.id}>
                  <span className="grow"><b>{c.name}</b>{c.email && <span className="muted small">{c.email}</span>}</span>
                  <select value={pick[c.id] || ""} onChange={(e) => setPick((x) => ({ ...x, [c.id]: e.target.value }))}>
                    <option value="">New customer</option>
                    {opts.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
            <button className="primary goal-save" disabled={busy || !changed.length} onClick={save}>{busy ? <Loader2 size={18} className="spin" /> : <Check size={18} />} Save {changed.length || ""} match{changed.length === 1 ? "" : "es"}</button>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------- My accountant ----------------
function months() {
  const out = [];
  const d = new Date();
  for (let i = 0; i < 13; i++) {
    const a = new Date(d.getFullYear(), d.getMonth() - i, 1), b = new Date(d.getFullYear(), d.getMonth() - i + 1, 0);
    const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    out.push({ from: iso(a), to: iso(b), label: a.toLocaleDateString("en-CA", { month: "long", year: "numeric" }) + (i === 0 ? " (so far)" : "") });
  }
  return out;
}

function AccountantPanel({ account, owner, s, save }) {
  const list = months();
  const [name, setName] = useState(s.accountant_name || "");
  const [email, setEmail] = useState(s.accountant_email || "");
  const [range, setRange] = useState(list[1].from);
  const [from, setFrom] = useState(lastMonth().from);
  const [to, setTo] = useState(lastMonth().to);
  const [busy, setBusy] = useState("");
  const [step, setStep] = useState("");
  const [msg, setMsg] = useState("");
  const custom = range === "custom";
  const pickRange = () => (custom ? { from, to } : list.find((x) => x.from === range));

  async function make(kind) {
    const r = pickRange();
    if (!r || !r.from || !r.to || r.from > r.to) return setMsg("Pick a start and end date.");
    setBusy(kind); setMsg("");
    const p = await buildPackage(account, r.from, r.to, setStep);
    if (p.error) { setBusy(""); setStep(""); return setMsg(p.error); }
    if (kind === "download") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(p.blob); a.download = packageName(account, r.from, r.to);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setMsg(`Downloaded: ${p.counts.invoices} invoices, ${p.counts.payments} payments, ${p.counts.expenses} expenses, ${p.counts.receipts} receipts.`);
    } else {
      setStep("Sending…");
      const e = await emailPackage(account, { ...s, accountant_name: name, accountant_email: email }, p.blob, r.from, r.to);
      setMsg(e.error || `Sent to ${email}. The download link works for 30 days.`);
    }
    setBusy(""); setStep("");
  }

  return (
    <section className="panel">
      <h2><BookOpen size={18} /> My accountant</h2>
      <div className="pr-row">
        <label className="field"><span>Accountant&rsquo;s name</span><input value={name} disabled={!owner} onChange={(e) => setName(e.target.value)} onBlur={() => save({ accountant_name: name.trim() })} placeholder="e.g. Pat Lee" /></label>
        <label className="field"><span>Email</span><input type="email" value={email} disabled={!owner} onChange={(e) => setEmail(e.target.value)} onBlur={() => save({ accountant_email: email.trim() })} placeholder="pat@lee-cpa.ca" /></label>
      </div>

      <h3 className="pr-h3">Accountant package</h3>
      <p className="muted small">Invoices (CSV and a PDF each), payments, expenses with receipts, the HST summary, payroll for paid pay periods, a one-page summary, and CSV files for Xero or QuickBooks.</p>
      <label className="field pr-field"><span>Period</span>
        <select value={range} onChange={(e) => setRange(e.target.value)}>
          {list.map((x) => <option key={x.from} value={x.from}>{x.label}</option>)}
          <option value="custom">Pick dates…</option>
        </select>
      </label>
      {custom && (
        <div className="pr-row">
          <label className="field"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
      <div className="acc-pack">
        <button className="ghost" disabled={!!busy} onClick={() => make("download")}>{busy === "download" ? <Loader2 size={16} className="spin" /> : <Download size={16} />} Download .zip</button>
        <button className="primary acc-email" disabled={!!busy || !email} onClick={() => make("email")}>{busy === "email" ? <Loader2 size={16} className="spin" /> : <Mail size={16} />} Email to my accountant</button>
      </div>
      {step && <p className="muted small">{step}</p>}
      {msg && <p className="auth-msg">{msg}</p>}
      <label className="pr-switch">
        <input type="checkbox" checked={!!s.auto_send} disabled={!owner || !email} onChange={(e) => save({ auto_send: e.target.checked }, e.target.checked ? "Last month's package will go out automatically each month." : "Automatic sending is off.")} />
        <span><b>Send automatically every month</b><span className="muted small">Last month&rsquo;s package goes to your accountant the first time you open Crewly on or after the 1st.{s.last_auto_sent ? ` Last sent: ${s.last_auto_sent}.` : ""}</span></span>
      </label>
    </section>
  );
}

