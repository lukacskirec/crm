"use client";

import { useEffect, useState } from "react";
import { Star, MessageSquare, Mail, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadSales, fill, smsHref, mailHref, markReviewAsked } from "@/lib/sales";
import EmailButton from "@/components/EmailButton";

// On a finished job: ask the client for a Google review from your own phone.
export default function ReviewAsk({ account, job }) {
  const [s, setS] = useState(null);
  const [c, setC] = useState(null);
  const [asked, setAsked] = useState(!!job.review_requested_at);
  useEffect(() => {
    if (job.status !== "done" || !job.customer_id) return;
    loadSales(account).then(setS);
    supabase.from("customers").select("name, phone, email, sms_consent").eq("id", job.customer_id).maybeSingle().then(({ data }) => setC(data));
  }, [account, job]);
  if (job.status !== "done" || !s || !s.reviewLink || !c) return null;
  const company = (account.company && account.company.name) || "us";
  const text = fill(s.reviewText, { first: String(c.name || "there").split(" ")[0], me: String((account.profile && account.profile.full_name) || "").split(" ")[0], company, review: s.reviewLink });
  const done = async () => { const er = await markReviewAsked(job.id); if (!er) setAsked(true); };
  return (
    <section className="panel ra">
      <div className="sec-head"><h2 className="card-label"><Star size={15} style={{ verticalAlign: -2, marginRight: 4 }} />Google review</h2>{asked && <span className="muted small"><Check size={13} /> Asked</span>}</div>
      <p className="muted small">{asked ? "You've asked this client. You can send it again if needed." : "Happy client? One tap opens your phone with the message ready."}</p>
      <div className="row-actions" style={{ justifyContent: "flex-start" }}>
        {c.phone && c.sms_consent !== "no" && <a className="ghost-sm" href={smsHref(c.phone, text)} onClick={done}><MessageSquare size={15} /> Text</a>}
        {c.email && <EmailButton account={account} className="ghost-sm" to={c.email} subject={`Thanks from ${company}`} text={text} onSent={done} sentLabel="Emailed"><Mail size={15} /> Email</EmailButton>}
      </div>
    </section>
  );
}
