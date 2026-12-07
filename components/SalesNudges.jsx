"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageSquare, Mail, Check, Star, Send, ChevronDown } from "lucide-react";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { moneyIn } from "@/lib/quoteMath";
import { loadSales, loadFollowUps, markFollowedUp, loadReviewAsks, markReviewAsked, fill, smsHref, mailHref } from "@/lib/sales";
import EmailButton from "@/components/EmailButton";

const first = (n) => String(n || "there").trim().split(" ")[0] || "there";

// "Follow up on these quotes" and "Ask for a Google review" — one tap opens your phone with the text ready.
export default function SalesNudges({ only }) {
  const account = useAccount();
  const ok = account && account.mode === "cloud" && canWriteWork(account);
  const [s, setS] = useState(null);
  const [fu, setFu] = useState([]);
  const [rv, setRv] = useState([]);
  const [open, setOpen] = useState({ fu: true, rv: true });
  useEffect(() => {
    if (!ok) return;
    (async () => {
      const st = await loadSales(account);
      setS(st);
      if (only !== "reviews") loadFollowUps(st).then((r) => setFu(r.list));
      if (only !== "quotes" && st.reviewLink) loadReviewAsks().then((r) => setRv(r.list));
    })();
  }, [ok, account, only]);
  if (!ok || !s || (!fu.length && !rv.length)) return null;
  const company = (account.company && account.company.name) || "us";
  const me = first(account.profile && account.profile.full_name);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="sn">
      {fu.length > 0 && (
        <section className="panel sn-box">
          <button className="sn-head" onClick={() => setOpen({ ...open, fu: !open.fu })}><Send size={16} /><b className="grow">Follow up on {fu.length} quote{fu.length === 1 ? "" : "s"}</b><span className="muted small">{moneyIn(fu.reduce((t, q) => t + Number(q.total || 0), 0), "CAD")}</span><ChevronDown size={16} className={open.fu ? "up" : ""} /></button>
          {open.fu && (
            <ul className="sn-list">
              {fu.slice(0, 8).map((q) => {
                const text = fill(s.followText, { first: first(q.client_name), me, company, title: q.title || "your project", link: q.token ? `${origin}/q/${q.token}` : "" });
                const done = async () => { await markFollowedUp(q); setFu((l) => l.filter((x) => x.id !== q.id)); };
                return (
                  <li key={q.id}>
                    <Link href={`/quotes/${q.id}`} className="grow sn-main"><b>{q.client_name}</b><small>{q.why} · {moneyIn(q.total, q.currency || "CAD")}</small></Link>
                    {q.phone && <a className="sn-btn" href={smsHref(q.phone, text)} onClick={done} aria-label={`Text ${q.client_name}`}><MessageSquare size={16} /></a>}
                    {q.email && <EmailButton account={account} className="sn-btn" to={q.email} subject={`Your quote from ${company}`} text={text} onSent={done} labelled={false} ariaLabel={`Email ${q.client_name}`}><Mail size={16} /></EmailButton>}
                    <button className="sn-btn" onClick={done} aria-label="Done, hide for 3 days"><Check size={16} /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {rv.length > 0 && (
        <section className="panel sn-box">
          <button className="sn-head" onClick={() => setOpen({ ...open, rv: !open.rv })}><Star size={16} /><b className="grow">Ask {rv.length} happy client{rv.length === 1 ? "" : "s"} for a Google review</b><ChevronDown size={16} className={open.rv ? "up" : ""} /></button>
          {open.rv && (
            <ul className="sn-list">
              {rv.slice(0, 8).map((j) => {
                const text = fill(s.reviewText, { first: first(j.client.name), me, company, review: s.reviewLink });
                const done = async () => { await markReviewAsked(j.id); setRv((l) => l.filter((x) => x.id !== j.id)); };
                const canText = j.client.phone && j.client.sms_consent !== "no";
                return (
                  <li key={j.id}>
                    <Link href={`/jobs/${j.id}`} className="grow sn-main"><b>{j.client.name}</b><small>Finished {new Date(j.completed_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</small></Link>
                    {canText && <a className="sn-btn" href={smsHref(j.client.phone, text)} onClick={done} aria-label={`Text ${j.client.name}`}><MessageSquare size={16} /></a>}
                    {j.client.email && <EmailButton account={account} className="sn-btn" to={j.client.email} subject={`Thanks from ${company}`} text={text} onSent={done} labelled={false} ariaLabel={`Email ${j.client.name}`}><Mail size={16} /></EmailButton>}
                    <button className="sn-btn" onClick={done} aria-label="Already asked"><Check size={16} /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
