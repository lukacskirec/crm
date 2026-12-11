"use client";

// /ref/<code>: a friend opens someone's referral link.
import { useEffect, useState } from "react";
import { Loader2, Gift, Check, ArrowRight } from "lucide-react";
import { loadRefLanding, claimRef } from "@/lib/referrals";
import { mediaUrl } from "@/lib/quoteBuilder";
import { captureTracking } from "@/lib/adTracking";

export default function RefPage({ code }) {
  const [p, setP] = useState(undefined);
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => { captureTracking(); loadRefLanding(code).then(({ page }) => setP(page)); }, [code]);

  if (p === undefined) return <div className="rp"><Loader2 className="spin" /></div>;
  if (!p || p.closed) return <div className="rp"><div className="rp-card glass"><h1>{p && p.company ? p.company : "Hi there"}</h1><p className="muted">This referral link isn&rsquo;t active anymore. You can still contact {p && p.company ? p.company : "the business"} directly.</p></div></div>;
  const t = p.template;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function go(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await claimRef(code, f);
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    if (r.result && r.result.booking_url) window.location.href = r.result.booking_url;
    else setDone(true);
  }

  return (
    <div className="rp">
      <div className="rp-card glass rf-land" style={t && t.color ? { "--rv-brand": t.color } : undefined}>
        {t && t.logo_path ? <img className="rvp-logo" src={mediaUrl(t.logo_path)} alt={p.company} /> : <p className="rp-co">{p.company}</p>}
        <h1>{p.referrer} thinks you&rsquo;ll love {p.company}</h1>
        {p.friend_reward && <div className="rf-offer"><Gift size={20} /><span><b>{p.friend_reward} off</b> your first job</span></div>}
        {done ? (
          <p className="rp-ok"><Check size={16} /> Thanks, {f.name.split(" ")[0]}! We&rsquo;ll be in touch soon about your quote.</p>
        ) : (
          <form className="rf-form" onSubmit={go}>
            <label className="field"><span>Your name</span><input value={f.name} onChange={set("name")} autoComplete="name" required /></label>
            <label className="field"><span>Mobile number</span><input value={f.phone} onChange={set("phone")} inputMode="tel" autoComplete="tel" required /></label>
            <label className="field"><span>Email (optional)</span><input value={f.email} onChange={set("email")} inputMode="email" autoComplete="email" autoCapitalize="none" /></label>
            {!p.booking && <>
              <label className="field"><span>Address for the job</span><input value={f.address} onChange={set("address")} autoComplete="street-address" required /></label>
              <label className="field"><span>What do you need?</span><textarea rows={3} value={f.notes} onChange={set("notes")} /></label>
            </>}
            {err && <p className="auth-msg">{err}</p>}
            <button className="primary" disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : null} {p.booking ? <>Pick a service and time <ArrowRight size={16} /></> : "Request a quote"}</button>
            {p.terms && <p className="rf-terms">{p.terms}</p>}
          </form>
        )}
      </div>
    </div>
  );
}
