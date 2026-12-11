"use client";

// /f/<form code>: the quote-request form a business pastes onto any website (shown in a frame), or links to.
import { useEffect, useRef, useState } from "react";
import { Loader2, Check, CalendarDays } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { mediaUrl } from "@/lib/quoteBuilder";
import { captureTracking } from "@/lib/adTracking";

export default function LeadFormPage({ code, embed }) {
  const [p, setP] = useState(undefined);
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", service: "", message: "", consent: false, website_url: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!supabase) { setP(null); return; }
    supabase.rpc("lead_form_page", { p_code: code }).then(({ data }) => setP(data || null));
  }, [code]);
  // inside another website: tell it how tall we are, and stay see-through
  useEffect(() => {
    if (!embed || typeof window === "undefined") return undefined;
    document.documentElement.classList.add("lf-embed");
    const send = () => box.current && window.parent.postMessage({ crewlyHeight: Math.ceil(box.current.getBoundingClientRect().height) }, "*");
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(send) : null;
    if (ro && box.current) ro.observe(box.current);
    send();
    return () => ro && ro.disconnect();
  }, [embed, p, done]);

  if (p === undefined) return <div className="lf-wrap"><Loader2 className="spin" /></div>;
  if (!p) return <div className="lf-wrap"><div className="lf" ref={box}><h1>This form isn&rsquo;t active</h1></div></div>;
  const color = (p.template && p.template.color) || "#2563eb";
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function send(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    const tracking = captureTracking();
    const { error } = await supabase.rpc("lead_form_submit", { p_code: code, p: { ...f, tracking } });
    setBusy(false);
    if (error) setErr((error.message || "Something went wrong").replace(/^[A-Z0-9]+:\s*/, ""));
    else setDone(true);
  }

  return (
    <div className={`lf-wrap${embed ? " embed" : ""}`}>
      <div className="lf" ref={box} style={{ "--lf": color }}>
        {p.template && p.template.logo_path ? <img className="lf-logo" src={mediaUrl(p.template.logo_path)} alt={p.company} /> : <p className="lf-co">{p.company}</p>}
        {done ? (
          <div className="lf-done"><Check size={28} /><h1>Thanks{f.name ? `, ${f.name.split(" ")[0]}` : ""}!</h1><p>{p.thanks || "We got your request and we'll be in touch soon."}</p></div>
        ) : (
          <form onSubmit={send}>
            <h1>Request a quote</h1>
            <label><span>Name</span><input value={f.name} onChange={set("name")} autoComplete="name" required /></label>
            <div className="lf-two">
              <label><span>Phone</span><input value={f.phone} onChange={set("phone")} inputMode="tel" autoComplete="tel" /></label>
              <label><span>Email</span><input value={f.email} onChange={set("email")} inputMode="email" autoComplete="email" autoCapitalize="none" /></label>
            </div>
            <label><span>Address</span><input value={f.address} onChange={set("address")} autoComplete="street-address" /></label>
            {p.services && p.services.length > 0 && (
              <label><span>What do you need?</span>
                <select value={f.service} onChange={set("service")}><option value="">Choose a service</option>{p.services.map((s) => <option key={s} value={s}>{s}</option>)}<option value="Something else">Something else</option></select>
              </label>
            )}
            <label><span>Details</span><textarea rows={4} value={f.message} onChange={set("message")} placeholder="Tell us a bit about the job" /></label>
            <input className="lf-hp" tabIndex={-1} autoComplete="off" value={f.website_url} onChange={set("website_url")} aria-hidden="true" placeholder="Leave this empty" />
            <label className="lf-check"><input type="checkbox" checked={f.consent} onChange={set("consent")} /> <span>Text me about my request. Reply STOP anytime.</span></label>
            {err && <p className="lf-err">{err}</p>}
            <button className="lf-btn" disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : null} Send request</button>
            {p.booking_url && <a className="lf-book" href={p.booking_url} target="_top"><CalendarDays size={15} /> Or book online now</a>}
          </form>
        )}
      </div>
    </div>
  );
}
