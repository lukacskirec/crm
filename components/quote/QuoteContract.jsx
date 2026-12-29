"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileSignature, Copy, Check, ExternalLink, Loader2, MessageSquare, Mail } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { contractsFor, makeContract, contractUrl } from "@/lib/contracts";
import EmailButton from "@/components/EmailButton";
import { copyText } from "@/lib/copy";
import { greetName } from "@/lib/billing";

// On an approved quote: the contract's status, its link to send, or "Make contract" if it wasn't set up in time.
export default function QuoteContract({ account, quote }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const manager = isManager(account);

  useEffect(() => { if (quote.id) contractsFor({ quoteId: quote.id }).then(setList); }, [quote.id, quote.status]);
  if (list === null) return null;
  const k = list.find((x) => x.status !== "void");

  async function make() {
    setBusy(true);
    setErr("");
    const res = await makeContract(quote.id);
    setBusy(false);
    if (res.error) return setErr(res.error);
    setList(await contractsFor({ quoteId: quote.id }));
  }

  if (!k) {
    return (
      <div className="qc">
        <FileSignature size={18} />
        <div className="grow">
          <b>No contract yet</b>
          <span className="muted small">{manager ? "Make one now, or set up your contract in Settings → Contracts first." : "Ask the owner to set up contracts in Settings."}</span>
          {err && <span className="field-hint">{err}</span>}
        </div>
        {manager && <button className="ghost-sm" onClick={make} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : "Make contract"}</button>}
      </div>
    );
  }
  const url = contractUrl(k.token);
  const first = greetName(quote);
  const text = `Hi ${first}, here's your service agreement to sign: ${url}`;
  return (
    <div className={`qc ${k.status}`}>
      {k.status === "signed" ? <Check size={18} /> : <FileSignature size={18} />}
      <div className="grow">
        <b>{k.status === "signed" ? `Contract signed by ${k.client_name}` : "Contract sent: waiting for their signature"}</b>
        <span className="muted small">{k.status === "signed" ? new Date(k.client_signed_at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" }) : "They see it right after approving. You can send the link again too."}</span>
        <div className="qc-btns">
          <a className="ghost-sm" href={url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {k.status === "signed" ? "View / PDF" : "Open"}</a>
          {k.status !== "signed" && (
            <>
              <button className="ghost-sm" onClick={async () => { if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>{copied ? <Check size={14} /> : <Copy size={14} />} Copy link</button>
              <a className="ghost-sm" href={`sms:${quote.phone || ""}?&body=${encodeURIComponent(text)}`}><MessageSquare size={14} /> Text</a>
              <EmailButton account={account} className="ghost-sm" to={quote.email || ""} subject="Your service agreement to sign"
                text={`Hi ${first},\n\nHere's your service agreement. Tap the button below to read and sign it.`} button={{ label: "Read and sign", url }} sentLabel="Emailed">
                <Mail size={14} /> Email
              </EmailButton>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// For the client's Work tab
export function ClientContracts({ customerId }) {
  const [list, setList] = useState(null);
  useEffect(() => { contractsFor({ customerId }).then(setList); }, [customerId]);
  if (!list || list.length === 0) return null;
  return (
    <section className="panel">
      <div className="sec-head"><h2><FileSignature size={17} style={{ verticalAlign: -3, marginRight: 6 }} />Contracts<span className="sec-count">({list.length})</span></h2></div>
      <ul className="rel-list">
        {list.map((k) => (
          <li key={k.id}>
            <Link href={`/c/${k.token}`} target="_blank">
              <div className="grow">
                <b>{k.title || "Service agreement"}</b>
                <span className="muted small">{k.status === "signed" ? `Signed ${new Date(k.client_signed_at).toLocaleDateString("en-CA", { dateStyle: "medium" })}` : k.status === "void" ? "Cancelled" : "Waiting for signature"}</span>
              </div>
              <span className="qpill" style={{ "--h": k.status === "signed" ? "#22c55e" : k.status === "void" ? "#94a3b8" : "#f59e0b" }}>{k.status === "signed" ? "Signed" : k.status === "void" ? "Void" : "Sent"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
