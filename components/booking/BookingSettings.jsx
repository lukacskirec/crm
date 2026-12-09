"use client";

import { useEffect, useState } from "react";
import { Loader2, CalendarCheck, Copy, Check, ExternalLink, Share2 } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadBookingSettings, saveSettingsKey } from "@/lib/booking";
import { slugify } from "@/lib/bookingMath";
import { DAY_LETTERS, DAY_NAMES } from "@/lib/rainMath";
import { copyText, canShare, shareText } from "@/lib/copy";

// Settings → Online booking: the public link for Instagram, the website and the missed-call texts.
export default function BookingSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [b, setB] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!allowed) return;
    loadBookingSettings(account).then((r) => {
      if (r.error) { setMsg(r.error); return; }
      setB({ ...r.booking, slug: r.booking.slug || slugify(account.company.name) });
    });
  }, [allowed, account]);
  if (!allowed) return null;
  if (!b) return <section className="panel">{msg ? <p className="auth-msg">{msg}</p> : <Loader2 className="spin" size={18} />}</section>;

  const link = typeof window !== "undefined" ? `${window.location.origin}/book/${b.slug}` : `/book/${b.slug}`;
  const setSvc = (key, patch) => setB({ ...b, services: b.services.map((s) => (s.key === key ? { ...s, ...patch } : s)) });
  async function save() {
    const slug = slugify(b.slug);
    if (slug.length < 3) { setMsg("Pick a link name with at least 3 letters."); return; }
    setBusy(true);
    const clean = { ...b, slug, services: b.services.map((s) => ({ key: s.key, label: s.label, on: !!s.on, minutes: Number(s.minutes) || 60, price: s.price === "" ? "" : Number(s.price) || 0, show_price: !!s.show_price })) };
    const er = await saveSettingsKey(account, "booking", clean);
    setBusy(false);
    if (!er) setB(clean);
    setMsg(er || (clean.on ? "Saved. Your booking page is live." : "Saved."));
  }
  async function copy() { if (await copyText(link)) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }

  return (
    <>
      <section className="panel bks">
        <h2><CalendarCheck size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Online booking</h2>
        <p className="muted small">A page where clients pick a service and a time themselves. Put the link in your Instagram bio, on your website and in Google. The missed-call text-back sends it too.</p>
        <label className="toggle-row big"><input type="checkbox" checked={!!b.on} onChange={(e) => setB({ ...b, on: e.target.checked })} /> Booking page is on</label>
        <label className="field"><span>Your link</span>
          <div className="bks-slug"><small className="muted">{typeof window !== "undefined" ? window.location.host : ""}/book/</small>
            <input value={b.slug} onChange={(e) => setB({ ...b, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} aria-label="Link name" /></div>
        </label>
        {b.on && (
          <div className="btn-row">
            <button className="ghost-sm" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy link"}</button>
            {canShare() && <button className="ghost-sm" onClick={() => shareText({ title: `Book with ${account.company.name}`, url: link })}><Share2 size={15} /> Share</button>}
            <a className="ghost-sm" href={link} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open</a>
          </div>
        )}
        <div className="field"><span>When someone books</span>
          <div className="lead-chips">
            <button type="button" className={b.mode !== "instant" ? "on" : ""} onClick={() => setB({ ...b, mode: "request" })}>Request (I approve it)</button>
            <button type="button" className={b.mode === "instant" ? "on" : ""} onClick={() => setB({ ...b, mode: "instant" })}>Instant booking</button>
          </div>
          <small className="muted">{b.mode === "instant" ? "It goes straight onto your calendar." : "It lands in Calendar → To book with the time they asked for. Tap it to book them in."}</small>
        </div>
        <label className="field"><span>A line at the top (optional)</span><input value={b.intro} onChange={(e) => setB({ ...b, intro: e.target.value })} placeholder="Free quotes across Newmarket, Aurora and area" /></label>
      </section>

      <section className="panel bks">
        <h2>Services people can book</h2>
        <p className="muted small">Tick the ones that can be booked online. The price is optional and shows as &ldquo;from $X&rdquo;.</p>
        <ul className="bks-svcs">
          {b.services.map((s) => (
            <li key={s.key} className={s.on ? "on" : ""}>
              <label className="bks-svc-on"><input type="checkbox" checked={!!s.on} onChange={(e) => setSvc(s.key, { on: e.target.checked })} /> <b>{s.label}</b></label>
              {s.on && (
                <div className="bks-svc-opts">
                  <label><span>Time needed</span>
                    <select className="qb-select sm" value={s.minutes} onChange={(e) => setSvc(s.key, { minutes: Number(e.target.value) })}>
                      {[30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hr`}</option>)}
                    </select></label>
                  <label><span>From $</span><input inputMode="decimal" value={s.price} onChange={(e) => setSvc(s.key, { price: e.target.value.replace(/[^\d.]/g, "") })} placeholder="—" /></label>
                  <label className="toggle-row"><input type="checkbox" checked={!!s.show_price} onChange={(e) => setSvc(s.key, { show_price: e.target.checked })} /> Show price</label>
                </div>
              )}
            </li>
          ))}
          {!b.services.length && <li className="muted small">Add your services in Settings → Plan &amp; services first.</li>}
        </ul>
      </section>

      <section className="panel bks">
        <h2>When people can book</h2>
        <div className="field"><span>Days</span>
          <div className="rd-dow">{DAY_LETTERS.map((l, i) => <button type="button" key={i} aria-label={DAY_NAMES[i]} aria-pressed={b.days.includes(i)} className={b.days.includes(i) ? "on-day" : ""}
            onClick={() => setB({ ...b, days: b.days.includes(i) ? b.days.filter((d) => d !== i) : [...b.days, i].sort() })}>{l}</button>)}</div>
        </div>
        <div className="form-2">
          <label className="field"><span>First start</span><input type="time" value={b.start} onChange={(e) => setB({ ...b, start: e.target.value })} /></label>
          <label className="field"><span>Done by</span><input type="time" value={b.end} onChange={(e) => setB({ ...b, end: e.target.value })} /></label>
        </div>
        <div className="form-2">
          <label className="field"><span>Notice needed</span>
            <select className="qb-select" value={b.notice_h} onChange={(e) => setB({ ...b, notice_h: Number(e.target.value) })}>{[2, 4, 12, 24, 48, 72].map((h) => <option key={h} value={h}>{h < 24 ? `${h} hours` : `${h / 24} day${h > 24 ? "s" : ""}`}</option>)}</select></label>
          <label className="field"><span>Book up to</span>
            <select className="qb-select" value={b.ahead_d} onChange={(e) => setB({ ...b, ahead_d: Number(e.target.value) })}>{[7, 14, 21, 30, 45, 60].map((d) => <option key={d} value={d}>{d} days ahead</option>)}</select></label>
        </div>
        <div className="form-2">
          <label className="field"><span>Gap between jobs</span>
            <select className="qb-select" value={b.buffer_m} onChange={(e) => setB({ ...b, buffer_m: Number(e.target.value) })}>{[0, 15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m ? `${m} min` : "None"}</option>)}</select></label>
          <label className="field"><span>Most jobs a day</span>
            <select className="qb-select" value={b.per_day} onChange={(e) => setB({ ...b, per_day: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        </div>
        <p className="muted small">Times already taken on your calendar (plus the gap) aren&rsquo;t offered.</p>
      </section>
      {msg && <p className="auth-msg">{msg}</p>}
      <button className="abtn" disabled={busy} onClick={save}>{busy ? <Loader2 className="spin" size={18} /> : <Check size={18} />} Save</button>
    </>
  );
}
