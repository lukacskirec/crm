"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Check, ChevronLeft, CalendarDays, Clock, Camera, X, MapPin, Phone, User, Mail, Sparkles } from "lucide-react";
import { loadBookingPage, loadBusy, uploadBookingPhoto, bookNow } from "@/lib/booking";
import { slotsFor, daysFor, clock, TIMINGS } from "@/lib/bookingMath";
import { addDays, fromISO } from "@/lib/calendarMath";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDay = (d) => fromISO(d).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });
const money = (n) => (n === "" || n == null ? "" : `$${Number(n).toLocaleString("en-CA", { maximumFractionDigits: 0 })}`);

// The public booking page: pick a service, a time, add your details. No sign-in.
export default function BookingPage({ slug, token }) {
  const [page, setPage] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState([]);
  const [svc, setSvc] = useState(null);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "", timing: "", website: "" });
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);
  const [step, setStep] = useState(1);
  const fileRef = useRef(null);

  useEffect(() => {
    loadBookingPage(slug, token).then(({ page: p, error }) => {
      if (error) { setErr(error); return; }
      if (!p) { setErr("This booking page isn't available."); return; }
      setPage(p);
      if (p.prefill) {
        setF((x) => ({ ...x, name: p.prefill.name || "", phone: (p.prefill.phone || "").replace(/^\+1/, ""), timing: p.prefill.timing || "" }));
        const pre = (p.services || []).find((s) => s.key === p.prefill.service);
        if (pre) { setSvc(pre); setStep(2); }
      }
      loadBusy(slug, p.today, addDays(p.today, p.ahead_d || 30)).then(setBusy);
    });
  }, [slug, token]);

  const days = useMemo(() => (page && svc ? daysFor(page, busy, svc.minutes) : []), [page, svc, busy]);
  const times = useMemo(() => (page && svc && day ? slotsFor(page, day, busy, svc.minutes) : []), [page, svc, day, busy]);
  useEffect(() => { if (svc && days.length && (!day || !days.find((d) => d.day === day && d.open))) { const first = days.find((d) => d.open); setDay(first ? first.day : ""); setTime(""); } }, [svc, days]); // eslint-disable-line react-hooks/exhaustive-deps

  async function addPhoto(e) {
    const files = [...(e.target.files || [])].slice(0, 4 - photos.length);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true);
    for (const file of files) {
      const r = await uploadBookingPhoto(page.folder, file);
      if (r.error) { setErr("Couldn't add that photo. You can still book without it."); break; }
      setPhotos((p) => [...p, { path: r.path, url: URL.createObjectURL(file) }]);
    }
    setUploading(false);
  }
  async function submit(e) {
    e.preventDefault();
    setSending(true); setErr("");
    const r = await bookNow(slug, token, { ...f, service: svc.key, day, time, photos: photos.map((p) => p.path) });
    setSending(false);
    if (r.error) { setErr(r.error); if (/time|day|full|soon/i.test(r.error)) { setStep(2); loadBusy(slug, page.today, addDays(page.today, page.ahead_d || 30)).then(setBusy); } return; }
    setDone(r.result || { ok: true });
  }

  if (err && !page) return <div className="bk"><div className="bk-card glass"><h1>Book online</h1><p className="muted">{err}</p></div></div>;
  if (!page) return <div className="bk"><div className="center-pad"><Loader2 className="spin" /></div></div>;

  if (done) {
    const instant = done.mode === "instant";
    return (
      <div className="bk">
        <div className="bk-card glass bk-done">
          <span className="bk-check"><Check size={30} /></span>
          <h1>{instant ? "You're booked!" : "Request sent!"}</h1>
          <p>{svc && svc.label} · {day && longDay(day)}{time ? ` at ${clock(time)}` : ""}</p>
          <p className="muted">{instant ? `${page.company} will see you then. You'll get a text to confirm.` : `${page.company} will confirm your time by text shortly.`}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bk">
      <header className="bk-head">
        <p className="bk-co">{page.company}</p>
        <h1>{step === 1 ? "What do you need?" : step === 2 ? "Pick a time" : "Your details"}</h1>
        {page.intro && step === 1 && <p className="muted">{page.intro}</p>}
        <ol className="bk-steps" aria-label="Steps">{["Service", "Time", "Details"].map((s, i) => <li key={s} className={step === i + 1 ? "on" : step > i + 1 ? "past" : ""}>{s}</li>)}</ol>
      </header>

      {step === 1 && (
        <div className="bk-services">
          {!page.services.length && <p className="muted">Online booking isn&rsquo;t open right now. Please call or text us.</p>}
          {page.services.map((s) => (
            <button key={s.key} className={`bk-svc glass${svc && svc.key === s.key ? " on" : ""}`} onClick={() => { setSvc(s); setStep(2); }}>
              <b>{s.label}</b>
              <small className="muted"><Clock size={13} /> About {s.minutes >= 60 ? `${Math.round((s.minutes / 60) * 10) / 10} hr` : `${s.minutes} min`}{s.price != null && s.price !== "" ? ` · from ${money(s.price)}` : ""}</small>
            </button>
          ))}
          <p className="muted small bk-free"><Sparkles size={13} /> Quotes are free.</p>
        </div>
      )}

      {step === 2 && svc && (
        <div className="bk-card glass">
          <button className="bk-back" onClick={() => setStep(1)}><ChevronLeft size={18} /> {svc.label}</button>
          <div className="bk-days" role="listbox" aria-label="Day">
            {days.map((d) => {
              const dt = fromISO(d.day);
              return (
                <button key={d.day} role="option" aria-selected={day === d.day} disabled={!d.open} className={day === d.day ? "on" : ""} onClick={() => { setDay(d.day); setTime(""); }}>
                  <small>{WD[dt.getDay()]}</small><b>{dt.getDate()}</b><small>{MO[dt.getMonth()]}</small>
                </button>
              );
            })}
          </div>
          {!days.some((d) => d.open) ? <p className="muted">No open times right now. Please call or text us.</p> : (
            <>
              <p className="bk-dayname"><CalendarDays size={15} /> {day ? longDay(day) : "Pick a day"}</p>
              <div className="bk-times">
                {times.map((t) => <button key={t} className={time === t ? "on" : ""} onClick={() => setTime(t)}>{clock(t)}</button>)}
              </div>
              {page.mode !== "instant" && <p className="muted small">We&rsquo;ll confirm this time with you by text.</p>}
            </>
          )}
          <button className="abtn" disabled={!day || !time} onClick={() => setStep(3)}>Next</button>
        </div>
      )}

      {step === 3 && svc && (
        <form className="bk-card glass" onSubmit={submit}>
          <button type="button" className="bk-back" onClick={() => setStep(2)}><ChevronLeft size={18} /> {svc.label} · {fromISO(day).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" })} at {clock(time)}</button>
          <label className="field"><span><User size={14} /> Name</span><input required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="field"><span><Phone size={14} /> Mobile (for texts)</span><input required type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="905 555 0100" /></label>
          <label className="field"><span><Mail size={14} /> Email (optional)</span><input type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="field"><span><MapPin size={14} /> Address of the job</span><input required autoComplete="street-address" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="Street, town" /></label>
          <div className="field"><span>How soon do you need it?</span>
            <div className="lead-chips">{TIMINGS.map(([k, l]) => <button type="button" key={k} className={f.timing === k ? "on" : ""} onClick={() => setF({ ...f, timing: f.timing === k ? "" : k })}>{l}</button>)}</div>
          </div>
          <label className="field"><span>Anything we should know? (optional)</span><textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. zone 3 isn't turning on" /></label>
          <div className="field"><span>Photos (optional)</span>
            <div className="bk-photos">
              {photos.map((p, i) => <span key={p.path} className="bk-photo"><img src={p.url} alt="" /><button type="button" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="Remove photo"><X size={14} /></button></span>)}
              {photos.length < 4 && <button type="button" className="bk-addphoto" onClick={() => fileRef.current && fileRef.current.click()} disabled={uploading}>{uploading ? <Loader2 size={20} className="spin" /> : <Camera size={20} />}<small>Add</small></button>}
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={addPhoto} />
          </div>
          {/* left empty by people; bots fill it in */}
          <input className="bk-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} name="website" />
          {err && <p className="auth-msg">{err}</p>}
          <button className="abtn" disabled={sending || uploading}>{sending ? <Loader2 className="spin" size={20} /> : page.mode === "instant" ? "Book it" : "Request this time"}</button>
          <p className="muted small">By booking you agree to get texts about this job. Reply STOP anytime.</p>
        </form>
      )}
      {err && step !== 3 && <p className="auth-msg">{err}</p>}
    </div>
  );
}
