"use client";

// The page a client opens from "How did we do?": tap the stars. 5 stars goes straight to your Google profile;
// 1–4 stars get a private "what could we do better" box that only you see.
import { useEffect, useState } from "react";
import { Loader2, Star, ExternalLink, Send, Check } from "lucide-react";
import { loadReviewPage, submitReview, clickSite } from "@/lib/reviews";
import { mediaUrl } from "@/lib/quoteBuilder";
import { loadReviewReferral } from "@/lib/referrals";
import ShareCard from "@/components/referrals/ShareCard";

export default function ReviewPage({ code }) {
  const [page, setPage] = useState(undefined);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [call, setCall] = useState(false);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [refCard, setRefCard] = useState(null);
  useEffect(() => {
    loadReviewPage(code).then(({ page: p }) => {
      setPage(p);
      if (p && p.stars === 5) loadReviewReferral(code).then(setRefCard);
      if (p) { setStars(p.stars || 0); setComment(p.comment || ""); setCall(!!p.wants_call); setPhone(p.phone || ""); setSent(!!p.comment); }
    });
  }, [code]);

  if (page === undefined) return <div className="rp"><Loader2 className="spin" /></div>;
  if (!page) return <div className="rp"><div className="rp-card glass"><h1>Thanks!</h1><p className="muted">This link has expired. If you&rsquo;d like to tell us how we did, text or call us anytime.</p></div></div>;
  const t = page.template;
  const color = (t && t.color) || null;

  async function rate(n) {
    setStars(n); setErr(""); setSent(false);
    const er = await submitReview(code, n);
    if (er) { setErr(er); return; }
    if (n === 5) loadReviewReferral(code).then(setRefCard);
    // 5 stars: straight to the Google review page (the button below stays as a fallback)
    if (n === 5 && page.google) { clickSite(code, "google"); setTimeout(() => { window.location.href = page.google; }, 900); }
  }
  async function send() {
    setBusy(true); setErr("");
    const er = await submitReview(code, stars, { comment: comment.trim(), wantsCall: call, phone: call ? phone.trim() : "" });
    setBusy(false);
    if (er) setErr(er); else setSent(true);
  }
  const google = page.google ? (
    <a className="primary rv-google" href={page.google} target="_blank" rel="noopener noreferrer" onClick={() => clickSite(code, "google")}>
      Leave a Google review <ExternalLink size={16} />
    </a>
  ) : null;
  const others = (page.others || []).filter((o) => o && o.url).map((o) => (
    <a key={o.name} className="ghost slim" href={o.url} target="_blank" rel="noopener noreferrer" onClick={() => clickSite(code, o.name)}>{o.name} <ExternalLink size={13} /></a>
  ));

  return (
    <div className="rp">
      <div className="rp-card glass rvp" style={color ? { "--rv-brand": color } : undefined}>
        {t && t.logo_path ? <img className="rvp-logo" src={mediaUrl(t.logo_path)} alt={page.company} /> : <p className="rp-co">{page.company}</p>}
        <h1>How did we do{page.first ? `, ${page.first}` : ""}?</h1>
        {page.service && <p className="muted">Your {page.service.toLowerCase()} with {page.company}</p>}
        <div className="rvp-stars" role="radiogroup" aria-label="Your rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} role="radio" aria-checked={stars === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} className={n <= stars ? "on" : ""} onClick={() => rate(n)}>
              <Star size={40} />
            </button>
          ))}
        </div>
        {err && <p className="auth-msg">{err}</p>}

        {stars === 5 && <div className="rvp-box">
          <p className="rvp-lead">Thank you! Taking you to Google so you can share that. It really helps a small business.</p>
          {google}
          {others.length > 0 && <div className="rvp-others">{others}</div>}
          {refCard && refCard.ref_code && <><p className="rvp-lead rf-after">Know someone who'd like the same?</p><ShareCard refCode={refCard.ref_code} company={page.company} reward={refCard.reward} friendReward={refCard.friend_reward} compact /><a className="pt-link" href={`/my/${refCard.portal_code}`}>See your page</a></>}
          <label className="field"><span>Anything you&rsquo;d like to tell us? (optional, just for us)</span><textarea rows={3} value={comment} onChange={(e) => { setComment(e.target.value); setSent(false); }} /></label>
          {comment.trim() && (sent ? <p className="rp-ok"><Check size={15} /> Sent. Thank you!</p> : <button className="ghost slim" onClick={send} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Send size={15} />} Send</button>)}
        </div>}

        {stars > 0 && stars < 5 && <div className="rvp-box">
          <p className="rvp-lead">Thanks for being honest. What could we have done better?</p>
          {sent ? <p className="rp-ok"><Check size={15} /> Thanks for your feedback. {call ? "We'll call you soon." : "We read every one."}</p> : <>
            <textarea rows={4} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Tell us what happened" aria-label="What could we have done better?" />
            <label className="toggle-row"><input type="checkbox" checked={call} onChange={(e) => setCall(e.target.checked)} /> Can we call you about it?</label>
            {call && <label className="field"><span>Best number</span><input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>}
            <button className="primary" onClick={send} disabled={busy || (!comment.trim() && !call)}>{busy ? <Loader2 size={16} className="spin" /> : <Send size={16} />} Send</button>
          </>}
        </div>}

        {!stars && <p className="muted small rvp-hint">Tap a star.</p>}
      </div>
    </div>
  );
}
