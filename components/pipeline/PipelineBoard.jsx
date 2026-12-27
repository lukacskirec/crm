"use client";

// Sales → Pipeline: New · Quoted · Won · Lost. Cards fill and move themselves from leads, quotes and jobs;
// drag (or "Move") to change a stage by hand.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Phone, MessageSquare, FileText, ChevronRight, Snowflake, Search, ArrowRightLeft, X, Plus, BarChart3, Columns3, BellRing } from "lucide-react";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { STAGES, LOST_REASONS, loadBoard, moveCard, loadResults, sourceLabel, serviceName, cold, days } from "@/lib/pipeline";

const cash = (n) => `$${Number(n || 0).toLocaleString("en-CA", { maximumFractionDigits: 0 })}`;
const tel = (p) => `tel:${String(p || "").replace(/[^\d+]/g, "")}`;
const sms = (p) => `sms:${String(p || "").replace(/[^\d+]/g, "")}`;

export default function PipelineBoard() {
  const account = useAccount();
  const cloud = account && account.mode === "cloud";
  const allowed = cloud && canWriteWork(account);
  const [tab, setTab] = useState("board");
  const [data, setData] = useState(null);
  const [older, setOlder] = useState(false);
  const [err, setErr] = useState("");
  const [term, setTerm] = useState("");
  const [fSource, setFSource] = useState("");
  const [fService, setFService] = useState("");
  const [fOwner, setFOwner] = useState("");
  const [mobileStage, setMobileStage] = useState("new");
  const [moving, setMoving] = useState(null); // card being moved (menu)
  const [losing, setLosing] = useState(null); // { card } asking for a reason
  const [reason, setReason] = useState("Too pricey");
  const [note, setNote] = useState("");
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState("");
  const load = () => loadBoard({ older }).then((r) => { setData(r); setErr(r.error || ""); });
  useEffect(() => { if (allowed) load(); }, [allowed, older]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    if (!data) return [];
    const t = term.trim().toLowerCase();
    return data.list.filter((o) => (!fSource || o.source === fSource) && (!fOwner || o.owner_id === fOwner)
      && (!fService || (o.services || []).includes(fService))
      && (!t || `${o.client.name} ${o.title} ${o.client.phone || ""} ${o.client.email || ""} ${o.client.address || ""}`.toLowerCase().includes(t)));
  }, [data, term, fSource, fService, fOwner]);

  if (!cloud) return <section className="panel"><p className="muted">The pipeline needs a signed-in account.</p></section>;
  if (!allowed) return <section className="panel"><p className="muted">Only owners, managers and sales reps can see the pipeline.</p></section>;

  const col = (k) => list.filter((o) => o.stage === k);
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const wonM = (data ? data.list : []).filter((o) => o.stage === "won" && o.won_at && new Date(o.won_at) >= month);
  const lostM = (data ? data.list : []).filter((o) => o.stage === "lost" && o.lost_at && new Date(o.lost_at) >= month);
  const rate = wonM.length + lostM.length ? Math.round((wonM.length / (wonM.length + lostM.length)) * 100) : null;
  const sources = [...new Set((data ? data.list : []).map((o) => o.source).filter(Boolean))];
  const services = [...new Set((data ? data.list : []).flatMap((o) => o.services || []))];

  async function move(card, stage) {
    setMoving(null);
    if (stage === card.stage) return;
    if (stage === "lost") { setLosing(card); setReason("Too pricey"); setNote(""); return; }
    setData((d) => ({ ...d, list: d.list.map((o) => (o.id === card.id ? { ...o, stage, moved_at: new Date().toISOString() } : o)) }));
    const er = await moveCard(card.id, stage);
    if (er) setErr(er);
    load();
  }
  async function confirmLost() {
    const card = losing;
    setLosing(null);
    setData((d) => ({ ...d, list: d.list.map((o) => (o.id === card.id ? { ...o, stage: "lost", lost_reason: reason, moved_at: new Date().toISOString() } : o)) }));
    const er = await moveCard(card.id, "lost", reason, note);
    if (er) setErr(er);
    load();
  }

  const Card = ({ o }) => {
    const c = cold(o);
    return (
      <li className={`pl-card${c ? " cold" : ""}`} draggable onDragStart={(e) => { setDrag(o); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { setDrag(null); setOver(""); }}>
        <div className="pl-top">
          <Link href={`/customers/${o.customer_id}`} className="pl-name">{o.client.name}</Link>
          {o.amount != null && <b className="pl-amt">{cash(o.amount)}</b>}
        </div>
        {(o.title || (o.services || []).length > 0) && <p className="pl-what">{o.title || (o.services || []).map(serviceName).join(", ")}</p>}
        <div className="pl-tags">
          <em className={`pl-src ${o.source}`}>{sourceLabel(o.source)}{o.source_detail ? ` · ${o.source_detail}` : ""}</em>
          {o.quote_drafted && o.stage === "new" && <em className="pl-tag">Quote drafted</em>}
          {o.stage === "lost" && o.lost_reason && <em className="pl-tag">{o.lost_reason}</em>}
          {c && <em className="pl-tag cold"><Snowflake size={12} /> {c}</em>}
          {o.nudge && o.stage === "quoted" && <em className="pl-tag"><BellRing size={12} /> Nudge {new Date(o.nudge).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</em>}
        </div>
        <div className="pl-meta"><span>{days(o.moved_at) === 0 ? "Today" : `${days(o.moved_at)}d here`}</span>{o.owner && <span>· {o.owner.split(" ")[0]}</span>}</div>
        <div className="pl-acts">
          {o.client.phone && <a href={tel(o.client.phone)} aria-label="Call"><Phone size={15} /></a>}
          {o.client.phone && <a href={sms(o.client.phone)} aria-label="Text"><MessageSquare size={15} /></a>}
          <Link href={o.quote_id ? `/quotes/${o.quote_id}` : `/quotes/new?customer=${o.customer_id}`} aria-label={o.quote_id ? "Open quote" : "Make a quote"}><FileText size={15} /></Link>
          <button onClick={() => setMoving(moving === o.id ? null : o.id)} aria-label="Move"><ArrowRightLeft size={15} /></button>
          <Link href={`/customers/${o.customer_id}`} aria-label="Open client"><ChevronRight size={15} /></Link>
        </div>
        {moving === o.id && <div className="pl-move">{STAGES.filter((s) => s.key !== o.stage).map((s) => <button key={s.key} onClick={() => move(o, s.key)} style={{ "--h": s.hue }}>{s.label}</button>)}</div>}
      </li>
    );
  };

  return (
    <div className="page pl">
      <div className="page-top pl-head">
        <h1>Pipeline</h1>
        <div className="seg pl-tabs">
          <button className={tab === "board" ? "on" : ""} onClick={() => setTab("board")}><Columns3 size={15} /> Board</button>
          <button className={tab === "results" ? "on" : ""} onClick={() => setTab("results")}><BarChart3 size={15} /> Results</button>
        </div>
      </div>
      {err && <p className="auth-msg">{err}</p>}
      {tab === "results" ? <Results /> : !data ? <section className="panel"><Loader2 className="spin" /></section> : <>
        <div className="pl-sum">
          {STAGES.map((s) => { const l = col(s.key); return <div key={s.key} style={{ "--h": s.hue }}><small>{s.label}</small><b>{l.length}</b><span>{cash(l.reduce((a, o) => a + Number(o.amount || 0), 0))}</span></div>; })}
          <div className="pl-rate"><small>Win rate this month</small><b>{rate == null ? "—" : `${rate}%`}</b><span>{cash(wonM.reduce((a, o) => a + Number(o.amount || 0), 0))} won</span></div>
        </div>
        <div className="pl-filters">
          <label className="pl-search"><Search size={15} /><input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search name, phone, address" /></label>
          <select value={fSource} onChange={(e) => setFSource(e.target.value)}><option value="">All sources</option>{sources.map((s) => <option key={s} value={s}>{sourceLabel(s)}</option>)}</select>
          {services.length > 0 && <select value={fService} onChange={(e) => setFService(e.target.value)}><option value="">All services</option>{services.map((s) => <option key={s} value={s}>{serviceName(s)}</option>)}</select>}
          {data.team.length > 1 && <select value={fOwner} onChange={(e) => setFOwner(e.target.value)}><option value="">Everyone</option>{data.team.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}</select>}
          <Link className="ghost slim" href="/customers?new=1"><Plus size={15} /> Lead</Link>
        </div>
        <div className="seg pl-mtabs">
          {STAGES.map((s) => <button key={s.key} className={mobileStage === s.key ? "on" : ""} onClick={() => setMobileStage(s.key)}>{s.label} <span>{col(s.key).length}</span></button>)}
        </div>
        <div className="pl-board" data-tour="pipeline-board">
          {STAGES.map((s) => (
            <section key={s.key} className={`pl-col${mobileStage === s.key ? " m-on" : ""}${over === s.key ? " over" : ""}`} style={{ "--h": s.hue }}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(s.key); } }} onDragLeave={() => setOver("")}
              onDrop={(e) => { e.preventDefault(); setOver(""); if (drag) move(drag, s.key); }}>
              <h2><span className="pl-dot" />{s.label}<small>{col(s.key).length} · {cash(col(s.key).reduce((a, o) => a + Number(o.amount || 0), 0))}</small></h2>
              {col(s.key).length === 0 ? <p className="muted small pl-empty">{s.key === "new" ? "New leads land here." : s.key === "quoted" ? "Sent quotes show here." : s.key === "won" ? "Accepted quotes and booked jobs." : "Declined, or moved here by you."}</p>
                : <ul>{col(s.key).map((o) => <Card key={o.id} o={o} />)}</ul>}
            </section>
          ))}
        </div>
        <button className="link pl-older" onClick={() => setOlder(!older)}>{older ? "Show the last 30 days of Won and Lost" : "Show older Won and Lost"}</button>
      </>}

      {losing && <div className="pl-modal" role="dialog" aria-label="Why was it lost?">
        <div className="pl-sheet panel">
          <div className="pl-sheet-head"><h2>Why was it lost?</h2><button className="icon-plain" onClick={() => setLosing(null)} aria-label="Close"><X size={18} /></button></div>
          <p className="muted small">{losing.client.name}{losing.title ? ` · ${losing.title}` : ""}</p>
          <div className="pl-reasons">{LOST_REASONS.map((r) => <button key={r} className={reason === r ? "on" : ""} onClick={() => setReason(r)}>{r}</button>)}</div>
          <label className="field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. went with a cheaper company" /></label>
          <button className="primary" onClick={confirmLost}>Move to Lost</button>
        </div>
      </div>}
    </div>
  );
}

function Results() {
  const [r, setR] = useState(null);
  useEffect(() => { loadResults().then(setR); }, []);
  if (!r) return <section className="panel"><Loader2 className="spin" /></section>;
  if (r.error) return <section className="panel"><p className="auth-msg">{r.error}</p></section>;
  const Table = ({ rows, label, fmt }) => (
    <table className="pl-table">
      <thead><tr><th>{label}</th><th>Leads</th><th>Won</th><th>Lost</th><th>Win rate</th><th>Won $</th></tr></thead>
      <tbody>{rows.map((x) => <tr key={x.key}><td>{fmt(x.key)}</td><td>{x.leads}</td><td>{x.won}</td><td>{x.lost}</td><td>{x.rate == null ? "—" : `${x.rate}%`}</td><td>{cash(x.wonAmt)}</td></tr>)}</tbody>
    </table>
  );
  const maxR = Math.max(1, ...r.reasons.map((x) => x[1]));
  return (
    <>
      <section className="panel"><h2>By where they came from</h2><p className="muted small">The last 12 months.</p>{r.sources.length ? <Table rows={r.sources} label="Source" fmt={sourceLabel} /> : <p className="muted">No leads yet.</p>}</section>
      <section className="panel"><h2>By month</h2>{r.months.length ? <Table rows={r.months} label="Month" fmt={(k) => new Date(`${k}-15`).toLocaleDateString("en-CA", { month: "short", year: "numeric" })} /> : <p className="muted">No leads yet.</p>}</section>
      <section className="panel"><h2>Why jobs were lost</h2>
        {r.reasons.length ? <ul className="pl-bars">{r.reasons.map(([k, n]) => <li key={k}><span>{k}</span><i style={{ width: `${(n / maxR) * 100}%` }} /><b>{n}</b></li>)}</ul> : <p className="muted">Nothing lost yet. When you move a card to Lost, pick a reason and it shows up here.</p>}
      </section>
    </>
  );
}
