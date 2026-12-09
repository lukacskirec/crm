"use client";

// On a client's page: who referred them, who they've referred, their credit, and their own page link.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Gift, Copy, Check, RefreshCw, Plus, Trash2, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { loadClientReferrals, portalLink, portalUrl, addReferredBy, giveCredit, loadClientCredits, removeCredit, money } from "@/lib/referrals";
import { copyText } from "@/lib/copy";

const cash = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export default function ClientReferrals({ account, client }) {
  const manager = isManager(account);
  const [info, setInfo] = useState(null);
  const [credits, setCredits] = useState([]);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState([]);
  const [give, setGive] = useState(false);
  const [amt, setAmt] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => {
    loadClientReferrals(client.id).then((r) => { if (r.error) setErr(r.error); else setInfo(r.info); });
    loadClientCredits(client.id).then(setCredits);
  };
  useEffect(load, [client.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pick || q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from("customers").select("id, name, phone").ilike("name", `%${q.trim()}%`).neq("id", client.id).limit(8);
      setHits(data || []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, pick, client.id]);
  if (err) return <section className="panel"><p className="muted small">{err}</p></section>;
  if (!info) return null;

  async function copy(reset) {
    if (reset && !window.confirm("Make a new link for this client? The old one stops working.")) return;
    const r = await portalLink(client.id, reset);
    if (r.error) { setErr(r.error); return; }
    if (await copyText(portalUrl(r.codes.portal_code))) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
  }
  async function setReferrer(id) {
    setBusy(true);
    const er = await addReferredBy(id, client.id);
    setBusy(false);
    if (er) { setErr(er); return; }
    setPick(false); setQ(""); load();
  }
  async function credit() {
    setBusy(true);
    const er = await giveCredit(client.id, amt, note);
    setBusy(false);
    if (er) { window.alert(er); return; }
    setGive(false); setAmt(""); setNote(""); load();
  }
  const available = credits.filter((c) => c.status === "available");

  return (
    <section className="panel rf-client">
      <h2><Gift size={18} /> Referrals</h2>
      <div className="rf-client-row">
        <span>Referred by</span>
        {info.referred_by ? <Link href={`/customers/${info.referred_by.id}`}><b>{info.referred_by.name}</b></Link>
          : manager ? (pick
            ? <span className="rf-pick">
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" />
                {hits.map((h) => <button key={h.id} className="rf-hit" disabled={busy} onClick={() => setReferrer(h.id)}>{h.name}</button>)}
                <button className="link rv-link" onClick={() => setPick(false)}>Cancel</button>
              </span>
            : <button className="link rv-link" onClick={() => setPick(true)}>Add</button>)
          : <span className="muted">—</span>}
      </div>
      <div className="rf-client-row"><span>Has referred</span><b>{info.count} {info.count === 1 ? "client" : "clients"}{info.revenue > 0 ? ` · ${cash(info.revenue)} paid` : ""}</b></div>
      <div className="rf-client-row"><span>Credit waiting</span><b>{info.credit > 0 ? cash(info.credit) : info.credit_percent ? `${info.credit_percent}%` : "None"}</b></div>
      {available.length > 0 && <ul className="pt-list rf-cl">
        {available.map((c) => <li key={c.id}><span className="grow">{c.note || "Credit"}</span><b>{money(c.value_type, c.value)}</b>{manager && <button className="icon-plain" aria-label="Remove credit" onClick={async () => { if (window.confirm("Remove this credit?")) { const er = await removeCredit(c.id); if (er) setErr(er); else load(); } }}><Trash2 size={15} /></button>}</li>)}
      </ul>}
      <p className="muted small">It comes off their next invoice automatically.</p>
      <div className="rv-acts">
        <button className="ghost slim" onClick={() => copy(false)}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy their page link"}</button>
        {manager && <button className="ghost slim" onClick={() => copy(true)}><RefreshCw size={15} /> New link</button>}
        {manager && !give && <button className="ghost slim" onClick={() => setGive(true)}><Plus size={15} /> Give a credit</button>}
      </div>
      {give && <div className="rf-give">
        <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="$ amount" aria-label="Credit amount" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (shows on their page)" aria-label="Reason" />
        <button className="primary-sm" disabled={busy || !(Number(amt) > 0)} onClick={credit}>{busy ? <Loader2 size={14} className="spin" /> : null} Add</button>
        <button className="link rv-link" onClick={() => setGive(false)}>Cancel</button>
      </div>}
      {info.portal_last_seen && <p className="muted small">Opened their page {new Date(info.portal_last_seen).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</p>}
    </section>
  );
}
