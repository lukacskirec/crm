"use client";

import { useEffect, useState } from "react";
import { Loader2, Check, CreditCard, Landmark, FileText, Banknote, Copy, ExternalLink, ShieldCheck, Send, CalendarDays } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { lineTotal, moneyIn } from "@/lib/quoteMath";
import { mediaUrl } from "@/lib/quoteBuilder";
import { payOptionsOn } from "@/lib/invoicePay";
import { copyText } from "@/lib/copy";
import { greetName, billedTo } from "@/lib/billing";

const ICON = { card: CreditCard, etransfer: Landmark, cheque: FileText, cash: Banknote };
const FONTS = { modern: "pq-font-modern", classic: "pq-font-classic", rounded: "pq-font-rounded" };
const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-CA", { dateStyle: "long" }) : "");
const METHOD_WORD = { card: "card", etransfer: "e-Transfer", cheque: "cheque", cash: "cash", other: "another way" };

// The invoice a client opens from their email or text: what they owe, and how they'd like to pay.
export default function PublicInvoice({ token }) {
  const [inv, setInv] = useState(undefined);
  const [pick, setPick] = useState("");
  const [copied, setCopied] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    supabase.rpc("get_public_invoice", { p_token: token }).then(({ data, error }) => setInv(error ? null : data || null));
  }, [token]);

  if (inv === undefined) return <div className="pq"><Loader2 className="spin pq-center" /></div>;
  if (!inv) return <div className="pq"><div className="pq-card"><h1 className="pq-title">This invoice isn&rsquo;t available</h1><p className="muted">The link may be old, or the invoice was cancelled. Contact the company that sent it.</p></div></div>;

  const money = (n) => moneyIn(n, "CAD");
  const t = inv.template;
  const number = inv.number ? `INV-${String(inv.number).padStart(4, "0")}` : "Invoice";
  const first = inv.client_name ? greetName(inv) : "";
  const items = Array.isArray(inv.items) ? inv.items.filter((it) => String(it.description || "").trim() || lineTotal(it) > 0) : [];
  const balance = Number(inv.balance) || 0;
  const paidInFull = inv.status === "paid" || balance <= 0;
  const p = inv.payments || {};
  const options = payOptionsOn(p);
  const overdue = !paidInFull && inv.due_date && inv.due_date < new Date().toISOString().slice(0, 10);
  const claimed = told || inv.client_paid_at;

  async function copy(text, what) {
    if (await copyText(text)) { setCopied(what); setTimeout(() => setCopied(""), 1800); }
  }
  async function tellThem() {
    setBusy(true); setErr("");
    const { data, error } = await supabase.rpc("invoice_client_paid", { p_token: token, p_method: pick || "other", p_note: note });
    setBusy(false);
    if (error || !data || !data.ok) { setErr("Couldn't send that. Check your connection and try again."); return; }
    setTold(true);
  }

  const details = {
    card: (
      <div className="pi-how">
        <p>You&rsquo;ll pay on <b>Stripe</b>&rsquo;s secure page. Card details never touch this site.</p>
        <div className="pi-amount"><span>Amount to pay</span><b>{money(balance)}</b></div>
        {p.card_note && <p className="pi-note">{p.card_note}</p>}
        <a className="pi-cta" href={p.card_link} target="_blank" rel="noreferrer" onClick={() => setPick("card")}><ShieldCheck size={18} /> Pay {money(balance)} securely <ExternalLink size={15} /></a>
      </div>
    ),
    etransfer: (
      <div className="pi-how">
        <ol className="pi-steps">
          <li>Open your bank&rsquo;s app and choose <b>Interac e-Transfer</b>.</li>
          <li>Send to
            <button type="button" className="pi-copy" onClick={() => copy(p.etransfer_email, "email")}><b>{p.etransfer_email}</b> <span className="pi-copy-act">{copied === "email" ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</span></button>
          </li>
          <li>Amount
            <button type="button" className="pi-copy" onClick={() => copy(balance.toFixed(2), "amount")}><b>{money(balance)}</b> <span className="pi-copy-act">{copied === "amount" ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</span></button>
          </li>
          <li>In the message, write
            <button type="button" className="pi-copy" onClick={() => copy(number, "ref")}><b>{number}</b> <span className="pi-copy-act">{copied === "ref" ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</span></button>
          </li>
        </ol>
        <p className="pi-note">{p.etransfer_autodeposit !== false ? "Autodeposit is on, so there's no security question. It goes straight through." : p.etransfer_note || "Use the security question and answer we gave you."}</p>
      </div>
    ),
    cheque: (
      <div className="pi-how">
        <p>Make the cheque payable to <b>{p.cheque_to || inv.company}</b> for <b>{money(balance)}</b>, and write <b>{number}</b> on the memo line.</p>
        <p className="pi-note">{p.cheque_note || "Hand it to the crew on site, or mail it to us."}</p>
      </div>
    ),
    cash: (
      <div className="pi-how">
        <p>Pay <b>{money(balance)}</b> in cash to the crew in person. We&rsquo;ll give you a receipt.</p>
      </div>
    ),
  };

  return (
    <div className="pq pi">
      <div className={`pq-card ${t ? `pq-branded ${FONTS[t.font] || ""}` : ""}`} style={t ? { "--pq-brand": t.color, "--pq-accent": t.accent } : undefined}>
        <header className="pq-head">
          {t && t.logo_path
            ? <img className="pq-logo-img" src={mediaUrl(t.logo_path)} alt={inv.company} />
            : <div className="pq-logo">{(inv.company || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div>}
          <div><b>{inv.company}</b><span>{number}{inv.sent_at ? ` · ${new Date(inv.sent_at).toLocaleDateString("en-CA", { dateStyle: "medium" })}` : ""}</span></div>
        </header>

        <h1 className="pq-title">{paidInFull ? "Paid in full. Thank you!" : first ? `Hi ${first}, here’s your invoice` : "Your invoice"}</h1>
        {billedTo(inv) && <p className="pq-billto" data-act="pq-billto">Bill to <b>{inv.client_name}</b>{inv.attn ? <span> · Attn: {inv.attn}</span> : null}</p>}
        {inv.address && <p className="pq-addr">{inv.address}</p>}

        <div className={`pi-due${paidInFull ? " paid" : overdue ? " late" : ""}`}>
          <div><span>{paidInFull ? "Balance" : "Amount due"}</span><b>{money(balance)}</b></div>
          {paidInFull ? <span className="pi-badge"><Check size={15} /> Paid</span>
            : inv.due_date && <div className="pi-when"><CalendarDays size={15} /> {overdue ? "Was due" : "Due"} {fmtDay(inv.due_date)}</div>}
        </div>

        <ul className="pq-items">
          {items.map((it, i) => (
            <li key={it.id || i}>
              <span className="pq-desc">
                {it.description}
                {Number(it.qty) !== 1 && <small> × {Number(it.qty)} @ {money(it.price)}</small>}
                {it.details && <span className="pq-details">{it.details}</span>}
              </span>
              <b>{money(lineTotal(it))}</b>
            </li>
          ))}
        </ul>
        <div className="pq-totals">
          <div><span>Subtotal</span><span>{money(inv.subtotal)}</span></div>
          {Number(inv.tax) > 0 && <div><span>HST ({Math.round(Number(inv.tax_rate) * 1000) / 10}%)</span><span>{money(inv.tax)}</span></div>}
          <div className="pq-grand"><span>Total</span><b>{money(inv.total)}</b></div>
          {Number(inv.amount_paid) > 0 && <div><span>Paid so far</span><span>−{money(inv.amount_paid)}</span></div>}
          {Number(inv.amount_paid) > 0 && <div className="pq-dep"><span>Balance owing</span><b>{money(balance)}</b></div>}
        </div>
        {inv.notes && <p className="pq-notes">{inv.notes}</p>}

        {!paidInFull && (
          <section className="pi-pay">
            <h2>How would you like to pay?</h2>
            {claimed ? (
              <div className="pi-thanks">
                <Check size={22} />
                <div><b>Thanks! We&rsquo;ve let {inv.company} know.</b>
                  <span>You said you paid by {METHOD_WORD[told ? pick || "other" : inv.client_paid_method] || "e-Transfer"}. They&rsquo;ll confirm once it arrives.</span></div>
              </div>
            ) : options.length === 0 ? (
              <p className="pi-note">Contact {inv.company} to arrange payment.</p>
            ) : (
              <>
                <div className="pi-options" role="radiogroup" aria-label="Payment method">
                  {options.map((o) => {
                    const I = ICON[o.key];
                    const on = pick === o.key;
                    return (
                      <div key={o.key} className={`pi-opt${on ? " on" : ""}`}>
                        <button type="button" role="radio" aria-checked={on} className="pi-opt-head" onClick={() => setPick(on ? "" : o.key)}>
                          <span className="pi-ico"><I size={20} /></span>
                          <span className="grow"><b>{o.label}</b><small>{o.sub}</small></span>
                          <span className="pi-radio" aria-hidden="true">{on && <Check size={14} />}</span>
                        </button>
                        {on && details[o.key]}
                      </div>
                    );
                  })}
                </div>
                {pick && (
                  <div className="pi-told">
                    <label className="pq-field"><span>Note for {inv.company} <em>optional</em></span>
                      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={pick === "etransfer" ? "e.g. Sent from my RBC account" : pick === "cheque" ? "e.g. Cheque #102 in the mail" : ""} /></label>
                    <button type="button" className="pi-cta alt" onClick={tellThem} disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <Send size={18} />} I&rsquo;ve sent my payment</button>
                    {err && <p className="pq-err">{err}</p>}
                  </div>
                )}
              </>
            )}
          </section>
        )}
        <p className="pi-foot"><ShieldCheck size={13} /> Sent by {inv.company} with Crewly</p>
      </div>
    </div>
  );
}
