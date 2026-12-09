"use client";

// /my/<code>: a client's own page. Their referral link, who they've referred, their credit,
// upcoming visits, open quotes and unpaid invoices, and a button to book more work.
import { useEffect, useState } from "react";
import { Loader2, CalendarDays, FileText, Receipt, ChevronRight, Plus, BellRing } from "lucide-react";
import { loadPortal, portalBook, STATUS } from "@/lib/referrals";
import { mediaUrl } from "@/lib/quoteBuilder";
import ShareCard from "@/components/referrals/ShareCard";

const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });
const time = (t) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const cash = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PortalPage({ code }) {
  const [p, setP] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { loadPortal(code).then(({ page }) => setP(page)); }, [code]);

  if (p === undefined) return <div className="rp"><Loader2 className="spin" /></div>;
  if (!p) return <div className="rp"><div className="rp-card glass"><h1>This link has expired</h1><p className="muted">Text or call us and we&rsquo;ll send you a new one.</p></div></div>;
  const t = p.template;

  async function book() {
    setBusy(true); setErr("");
    const r = await portalBook(code);
    setBusy(false);
    if (r.error) setErr(r.error); else window.location.href = r.url;
  }
  const credit = Number(p.credit_available || 0);

  return (
    <div className="rp">
      <div className="rp-card glass pt" style={t && t.color ? { "--rv-brand": t.color } : undefined}>
        {t && t.logo_path ? <img className="rvp-logo" src={mediaUrl(t.logo_path)} alt={p.company} /> : <p className="rp-co">{p.company}</p>}
        <h1>Hi{p.first ? ` ${p.first}` : ""}</h1>

        {(credit > 0 || p.credit_percent) && <div className="pt-credit"><b>{credit > 0 ? cash(credit) : `${p.credit_percent}%`}</b><span>credit on your next invoice</span></div>}

        {p.referrals_on && p.ref_code && <ShareCard refCode={p.ref_code} company={p.company} reward={p.reward} friendReward={p.friend_reward} terms={p.terms} />}

        {p.referrals_on && p.referred.length > 0 && <section className="pt-sec">
          <h2>People you&rsquo;ve referred</h2>
          <ul className="pt-list">{p.referred.map((r, i) => <li key={i}><span className="grow">{r.name}</span><em className={`pt-st ${r.status}`}>{STATUS[r.status] || r.status}</em></li>)}</ul>
        </section>}

        {p.credits.length > 0 && <section className="pt-sec">
          <h2>Your credits</h2>
          <ul className="pt-list">{p.credits.map((c, i) => (
            <li key={i}><span className="grow">{c.note || "Credit"}<small>{c.status === "applied" ? `Used${c.invoice ? ` on invoice #${c.invoice}` : ""}` : "Available"}</small></span><b>{c.status === "applied" && c.amount != null ? `−${cash(c.amount)}` : c.value}</b></li>
          ))}</ul>
        </section>}

        {p.visits.length > 0 && <section className="pt-sec">
          <h2><CalendarDays size={17} /> Coming up</h2>
          <ul className="pt-list">{p.visits.map((v, i) => <li key={i}><span className="grow">{v.service || "Visit"}<small>{day(v.date)}{v.time ? ` · around ${time(v.time)}` : ""}</small></span></li>)}</ul>
          {p.remind_code && <a className="pt-link" href={`/r/${p.remind_code}`}><BellRing size={15} /> Change how we remind you</a>}
        </section>}

        {p.quotes.length > 0 && <section className="pt-sec">
          <h2><FileText size={17} /> Quotes waiting for you</h2>
          <ul className="pt-list">{p.quotes.map((q) => <li key={q.token}><a href={`/q/${q.token}`} className="pt-row"><span className="grow">{q.title}</span><b>{cash(q.total)}</b><ChevronRight size={16} /></a></li>)}</ul>
        </section>}

        {p.invoices.length > 0 && <section className="pt-sec">
          <h2><Receipt size={17} /> To pay</h2>
          <ul className="pt-list">{p.invoices.map((i) => <li key={i.token}><a href={`/i/${i.token}`} className="pt-row"><span className="grow">Invoice{i.number ? ` #${i.number}` : ""}{i.due && <small>Due {day(i.due)}</small>}</span><b>{cash(i.balance)}</b><ChevronRight size={16} /></a></li>)}</ul>
        </section>}

        {p.booking && <button className="primary pt-book" onClick={book} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} Request more work</button>}
        {err && <p className="auth-msg">{err}</p>}
        <p className="muted small pt-foot">This page is just for you. Please don&rsquo;t share it; share your referral link instead.</p>
      </div>
    </div>
  );
}
