"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Minus, Plus, Loader2, CalendarDays, Clock, MapPin, Phone, Mail, User, Sparkles, ShieldCheck, ClipboardList } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { SERVICE_BY_KEY } from "@/lib/services";
import { priceService, money, serviceLabel, isEstimate, ESTIMATE_PROMPT } from "@/lib/pricing";
import { celebrate } from "@/lib/celebrate";
import { loadPrefill } from "@/lib/missedCalls";
import { captureTracking, getTracking } from "@/lib/adTracking";

// A service's little icon (same drawings as the door-map pins).
export function ServiceIcon({ k, size = 22 }) {
  const s = SERVICE_BY_KEY[k];
  if (!s || !s.path) return <Sparkles size={size} />;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={s.path} />
    </svg>
  );
}

function Stepper({ value, onChange, max, unit }) {
  const v = Number(value) || 0;
  const step = max && max > 500 ? 10 : 1;
  return (
    <div className="bk-stepper">
      <button type="button" onClick={() => onChange(Math.max(0, v - step))} aria-label="Less" disabled={v <= 0}><Minus size={18} /></button>
      <label>
        <input type="number" inputMode="numeric" min="0" max={max || undefined} value={v || ""} placeholder="0"
          onChange={(e) => onChange(Math.max(0, Math.min(Number(e.target.value) || 0, max || 100000)))} />
        {unit && <span>{unit}</span>}
      </label>
      <button type="button" onClick={() => onChange(Math.min(max || 100000, v + step))} aria-label="More"><Plus size={18} /></button>
    </div>
  );
}

// The questions for one service, with its price. Also used as the live preview in Pricing settings.
export function ServiceQuestions({ k, svc, pick, onPick, showPrices = true, currency = "CAD" }) {
  if (isEstimate(svc)) {
    return (
      <div className="bk-q">
        <div className="bk-est-note"><ClipboardList size={18} /><span><b>Free estimate.</b> We&rsquo;ll come take a look and send you a price. No charge to book.</span></div>
        <div className="bk-field">
          <p className="bk-label">{svc.estimatePrompt || ESTIMATE_PROMPT}</p>
          <textarea className="bk-notes" rows={4} value={pick.details || ""} placeholder="e.g. New garden bed along the front, about 30 ft, plus mulch on the side beds"
            onChange={(e) => onPick({ ...pick, details: e.target.value })} />
        </div>
      </div>
    );
  }
  const answers = pick.answers || {};
  const addons = pick.addons || [];
  const { total, minApplied } = priceService(svc, answers, addons);
  const set = (id, val) => onPick({ ...pick, answers: { ...answers, [id]: val } });
  return (
    <div className="bk-q">
      {(svc.items || []).filter((it) => it.type !== "fixed").map((it) => (
        <div key={it.id} className="bk-field">
          <p className="bk-label">{it.label}{showPrices && it.type === "per" && Number(it.price) > 0 && <em>{money(it.price, currency)} each</em>}</p>
          {it.type === "per" ? (
            <Stepper value={answers[it.id]} onChange={(v) => set(it.id, v)} max={Number(it.max) || 0} unit={it.unit} />
          ) : (
            <div className="bk-choices">
              {(it.options || []).map((o) => (
                <button type="button" key={o.id} className={answers[it.id] === o.id ? "on" : ""} onClick={() => set(it.id, o.id)}>
                  <span>{o.label}</span>
                  {showPrices && Number(o.price) > 0 && <em>{money(o.price, currency)}</em>}
                  {answers[it.id] === o.id && <Check size={16} className="bk-tick" />}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      {(svc.addons || []).length > 0 && (
        <div className="bk-field">
          <p className="bk-label">Add-ons</p>
          <div className="bk-addons">
            {svc.addons.map((a) => {
              const on = addons.includes(a.id);
              return (
                <button type="button" key={a.id} className={on ? "on" : ""} onClick={() => onPick({ ...pick, addons: on ? addons.filter((x) => x !== a.id) : [...addons, a.id] })}>
                  <span className="bk-box">{on && <Check size={14} strokeWidth={3} />}</span>
                  <span>{a.label}</span>
                  {showPrices && <em>+{money(a.price, currency)}</em>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {showPrices && (
        <p className="bk-svc-total">
          {serviceLabel(k, svc)}: <b>{money(total, currency)}</b>
          {minApplied && <span> (minimum charge)</span>}
        </p>
      )}
    </div>
  );
}

function nextDays(booking) {
  const out = [];
  const allowed = booking.days && booking.days.length ? booking.days : [1, 2, 3, 4, 5, 6];
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() + Math.max(0, Number(booking.leadDays) || 0));
  for (let i = 0; out.length < 21 && i < 60; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    if (allowed.includes(d.getDay())) out.push(d);
  }
  return out;
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const STEPS = ["Services", "Details", "Day", "You", "Review"];

// token: the private code in a link from a missed-call text, so their name, number and service are filled in
export default function BookingPage({ slug, token }) {
  const [page, setPage] = useState(undefined);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [picks, setPicks] = useState({}); // key -> { answers, addons }
  const [date, setDate] = useState("");
  const [win, setWin] = useState("");
  const [me, setMe] = useState({ name: "", phone: "", email: "", address: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const [slots, setSlots] = useState(null); // "date|window" -> full
  // remember which ad (if any) brought them here, for the pipeline board
  useEffect(() => { captureTracking(); }, []);

  useEffect(() => {
    if (!supabase) return setPage(null);
    supabase.rpc("get_booking_page", { p_slug: slug }).then(({ data, error }) => setPage(error ? null : data));
  }, [slug]);
  useEffect(() => {
    if (!page || page.closed || !token) return;
    loadPrefill(slug, token).then((pre) => {
      if (!pre) return;
      setMe((m) => ({ ...m, name: m.name || pre.name || "", phone: m.phone || String(pre.phone || "").replace(/^\+1/, "") }));
      const k = pre.service;
      if (k && page.services && page.services[k]) setPicks((p) => (Object.keys(p).length ? p : { [k]: { answers: {}, addons: [] } }));
    });
  }, [page, token, slug]);

  const services = (page && page.services) || {};
  const booking = (page && page.booking) || {};
  const currency = (page && page.currency) || "CAD";
  const showPrices = booking.showPrices !== false;
  const taxRate = page ? Number(page.tax_rate) || 0 : 0;
  const chosen = Object.keys(picks).filter((k) => services[k]);
  const estimates = chosen.filter((k) => isEstimate(services[k]));
  const priced = chosen.filter((k) => !isEstimate(services[k]));
  const subtotal = chosen.reduce((s, k) => s + priceService(services[k], picks[k].answers, picks[k].addons).total, 0);
  const tax = Math.round(subtotal * taxRate * 100) / 100;
  const days = useMemo(() => nextDays(booking), [booking]);
  const windows = booking.windows && booking.windows.length ? booking.windows : [];

  async function loadSlots() {
    if (!days.length) return;
    const from = iso(days[0]);
    const span = Math.round((days[days.length - 1] - days[0]) / 864e5) + 1;
    const { data, error } = await supabase.rpc("get_booking_slots", { p_slug: slug, p_from: from, p_days: span });
    if (error) return setSlots({});
    const map = {};
    for (const r of data || []) map[`${r.date}|${r.window || ""}`] = !!r.full;
    setSlots(map);
  }
  useEffect(() => {
    if (page && !page.closed) loadSlots();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, days.length]);
  const slotFull = (d, w) => !!(slots && slots[`${d}|${w || ""}`]);
  const dayFull = (d) => (windows.length ? windows.every((w) => slotFull(d, w)) : slotFull(d, ""));
  // A slot someone else just took: unpick it.
  useEffect(() => {
    if (!slots || !date) return;
    if (dayFull(date)) { setDate(""); setWin(""); }
    else if (win && slotFull(date, win)) setWin("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots]);

  // A choice question with nothing picked yet blocks "Next" on the details step.
  const detailsOk = chosen.every((k) => isEstimate(services[k])
    ? (picks[k].details || "").trim().length >= 3
    : (services[k].items || []).filter((it) => it.type === "choice").every((it) => (picks[k].answers || {})[it.id]));
  const canNext = [chosen.length > 0, detailsOk, !!date && (windows.length === 0 || !!win), me.name.trim().length > 1 && me.phone.replace(/\D/g, "").length >= 7 && me.address.trim().length > 4, true][step];

  function go(n) {
    setErr("");
    setDir(n > step ? 1 : -1);
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function toggle(k) {
    setPicks((p) => {
      const next = { ...p };
      if (next[k]) delete next[k];
      else next[k] = { answers: {}, addons: [] };
      return next;
    });
  }

  async function submit() {
    setBusy(true);
    setErr("");
    const bookingP = { ...me, date, window: win, services: chosen.map((k) => ({ key: k, answers: picks[k].answers || {}, addons: picks[k].addons || [], details: picks[k].details || "" })) };
    const tracking = getTracking();
    let { data, error } = Object.keys(tracking).length
      ? await supabase.rpc("submit_booking_tracked", { p_slug: slug, p: bookingP, p_tracking: tracking })
      : await supabase.rpc("submit_booking_checked", { p_slug: slug, p: bookingP });
    // database update 054 not run yet: book without the tracking
    if (error && /submit_booking_tracked/.test(error.message || "")) ({ data, error } = await supabase.rpc("submit_booking_checked", { p_slug: slug, p: bookingP }));
    setBusy(false);
    if (error) {
      const m = error.message || "";
      if (/filled up|too soon|that day|pick a time|pick a day/i.test(m)) {
        await loadSlots();
        setDir(-1);
        setStep(2);
      }
      return setErr(m.replace(/^[A-Z0-9]+:\s*/, ""));
    }
    setDone(data);
    celebrate({ sound: false });
  }

  if (page === undefined) return <div className="bk bk-center"><Loader2 className="spin" size={28} /></div>;
  if (!page) return (
    <div className="bk bk-center">
      <div className="bk-card bk-empty"><h1>Booking link not found</h1><p>Double-check the link, or contact the business directly.</p></div>
    </div>
  );
  if (page.closed || Object.keys(services).length === 0) return (
    <div className="bk bk-center">
      <div className="bk-card bk-empty"><div className="bk-logo">{(page.company || "?").slice(0, 1)}</div><h1>{page.company}</h1><p>Online booking isn&rsquo;t open right now. Please call or text us to book.</p></div>
    </div>
  );

  if (done) {
    const d = done.date ? new Date(`${done.date}T12:00:00`) : null;
    return (
      <div className="bk bk-center">
        <div className="bk-card bk-done">
          <div className="bk-done-check"><Check size={40} strokeWidth={3} /></div>
          <h1>{Number(done.total) > 0 ? "You\u2019re booked in!" : "Estimate requested!"}</h1>
          <p>{page.company} got your request{d ? <> for <b>{d.toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</b>{done.window ? `, ${done.window.toLowerCase()}` : ""}</> : ""}. They&rsquo;ll text you to confirm the time.</p>
          {showPrices && Number(done.total) > 0 && <div className="bk-done-total"><span>Your price</span><b>{money(done.total, currency)}</b><em>incl. tax</em></div>}
          {(done.estimates || []).length > 0 && <p className="bk-est-done"><ClipboardList size={16} /> They&rsquo;ll look at your {done.estimates.join(" and ").toLowerCase()} and send you a price.</p>}
          <p className="bk-ref">Booking reference <b>{done.ref}</b></p>
        </div>
      </div>
    );
  }

  return (
    <div className="bk">
      <div className="bk-glow" aria-hidden="true" />
      <header className="bk-top">
        <div className="bk-logo">{(page.company || "?").slice(0, 1)}</div>
        <div>
          <h1>{page.company}</h1>
          <p>Book online{showPrices ? " · instant price" : ""}</p>
        </div>
      </header>

      <ol className="bk-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "on" : i < step ? "past" : ""}>
            <button type="button" disabled={i >= step} onClick={() => go(i)}><span>{i < step ? <Check size={12} strokeWidth={3} /> : i + 1}</span>{s}</button>
          </li>
        ))}
      </ol>

      <main className={`bk-body bk-slide-${dir > 0 ? "fwd" : "back"}`} key={step}>
        {step === 0 && (
          <>
            <h2>What can we do for you?</h2>
            {booking.intro && <p className="bk-sub">{booking.intro}</p>}
            <div className="bk-services">
              {Object.entries(services).map(([k, svc], i) => {
                const on = !!picks[k];
                return (
                  <button type="button" key={k} className={`bk-svc ${on ? "on" : ""}`} onClick={() => toggle(k)} style={{ animationDelay: `${i * 50}ms` }}>
                    <span className="bk-svc-icon"><ServiceIcon k={k} /></span>
                    <span className="bk-svc-text">
                      <b>{serviceLabel(k, svc)}</b>
                      {svc.description && <em>{svc.description}</em>}
                      {isEstimate(svc) ? <small className="bk-est-tag">Free estimate</small>
                        : showPrices && Number(svc.minimum) > 0 && <small>From {money(svc.minimum, currency)}</small>}
                    </span>
                    <span className="bk-svc-check">{on && <Check size={16} strokeWidth={3} />}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h2>A few quick details</h2>
            <p className="bk-sub">So we can price it right. {showPrices ? "Your total updates as you go." : ""}</p>
            {chosen.map((k) => (
              <section key={k} className="bk-card">
                <h3><span className="bk-svc-icon sm"><ServiceIcon k={k} size={18} /></span>{serviceLabel(k, services[k])}</h3>
                <ServiceQuestions k={k} svc={services[k]} pick={picks[k]} onPick={(p) => setPicks((x) => ({ ...x, [k]: p }))} showPrices={showPrices} currency={currency} />
              </section>
            ))}
          </>
        )}

        {step === 2 && (
          <>
            <h2>Pick a day</h2>
            <p className="bk-sub">We&rsquo;ll text you to lock in the exact time.{!slots && " Checking what's open…"}</p>
            <div className="bk-days">
              {days.map((d) => {
                const v = iso(d);
                const full = dayFull(v);
                return (
                  <button type="button" key={v} className={`${date === v ? "on" : ""} ${full ? "full" : ""}`} disabled={full || !slots}
                    onClick={() => { setDate(v); if (win && slotFull(v, win)) setWin(""); }}>
                    <small>{d.toLocaleDateString("en-CA", { weekday: "short" })}</small>
                    <b>{d.getDate()}</b>
                    <small>{full ? "Full" : d.toLocaleDateString("en-CA", { month: "short" })}</small>
                  </button>
                );
              })}
            </div>
            {windows.length > 0 && (
              <>
                <p className="bk-label" style={{ marginTop: 20 }}><Clock size={15} /> Best time</p>
                <div className="bk-windows">
                  {windows.map((w) => {
                    const full = !date || slotFull(date, w);
                    return (
                      <button type="button" key={w} className={`${win === w ? "on" : ""} ${date && full ? "full" : ""}`} disabled={full} onClick={() => setWin(w)}>
                        {w}{date && full && <small>Booked up</small>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <h2>Where and who?</h2>
            <p className="bk-sub">We only use this to book your job.</p>
            <div className="bk-form">
              <label className="bk-input"><User size={18} /><input autoComplete="name" placeholder="Your name" value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} /></label>
              <label className="bk-input"><Phone size={18} /><input type="tel" autoComplete="tel" inputMode="tel" placeholder="Mobile number" value={me.phone} onChange={(e) => setMe({ ...me, phone: e.target.value })} /></label>
              <label className="bk-input"><Mail size={18} /><input type="email" autoComplete="email" inputMode="email" placeholder="Email (optional)" value={me.email} onChange={(e) => setMe({ ...me, email: e.target.value })} /></label>
              <label className="bk-input"><MapPin size={18} /><input autoComplete="street-address" placeholder="Address of the job" value={me.address} onChange={(e) => setMe({ ...me, address: e.target.value })} /></label>
              <textarea className="bk-notes" rows={3} placeholder="Anything we should know? Gate code, dog, parking…" value={me.notes} onChange={(e) => setMe({ ...me, notes: e.target.value })} />
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <h2>Look good?</h2>
            <section className="bk-card bk-review">
              {chosen.map((k) => {
                const p = priceService(services[k], picks[k].answers, picks[k].addons);
                return (
                  <div key={k} className="bk-row"><span><ServiceIcon k={k} size={16} /> {serviceLabel(k, services[k])}</span>
                    {isEstimate(services[k]) ? <em className="bk-est-tag">Free estimate</em> : showPrices && <b>{money(p.total, currency)}</b>}</div>
                );
              })}
              {showPrices && priced.length > 0 && (
                <>
                  <div className="bk-row muted"><span>Tax</span><span>{money(tax, currency)}</span></div>
                  <div className="bk-row big"><span>Total</span><b>{money(subtotal + tax, currency)}</b></div>
                </>
              )}
              <hr />
              <div className="bk-row"><span><CalendarDays size={16} /> {new Date(`${date}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</span><span>{win}</span></div>
              <div className="bk-row"><span><User size={16} /> {me.name}</span><span>{me.phone}</span></div>
              <div className="bk-row"><span><MapPin size={16} /> {me.address}</span></div>
            </section>
            <p className="bk-safe"><ShieldCheck size={15} /> No payment now. {page.company} will confirm by text{estimates.length ? " and price your estimate after the visit" : ""}.</p>
          </>
        )}
        {err && <p className="bk-err">{err}</p>}
      </main>

      <footer className="bk-bar">
        <div className="bk-bar-in">
          {step > 0 && <button type="button" className="bk-back" onClick={() => go(step - 1)} aria-label="Back"><ChevronLeft size={22} /></button>}
          <div className="bk-total">
            {showPrices && priced.length > 0 ? (
              <>
                <small>{priced.length} service{priced.length > 1 ? "s" : ""} · plus tax{estimates.length ? ` · +${estimates.length} free estimate${estimates.length > 1 ? "s" : ""}` : ""}</small>
                <b key={subtotal} className="bk-tick-num">{money(subtotal, currency)}</b>
              </>
            ) : estimates.length > 0 && priced.length === 0 ? (
              <>
                <small>No charge to book</small>
                <b className="bk-tick-num">Free estimate</b>
              </>
            ) : (
              <small>{chosen.length ? `${chosen.length} service${chosen.length > 1 ? "s" : ""} picked` : "Pick a service to start"}</small>
            )}
          </div>
          {step < 4 ? (
            <button type="button" className="bk-next" disabled={!canNext} onClick={() => go(step + 1)}>Next <ChevronRight size={20} /></button>
          ) : (
            <button type="button" className="bk-next go" disabled={busy} onClick={submit}>{busy ? <Loader2 size={20} className="spin" /> : <>Book it <Check size={20} /></>}</button>
          )}
        </div>
        <p className="bk-powered">Booking by <b>Crewly</b> · <a href="/privacy" target="_blank" rel="noreferrer">Privacy</a></p>
      </footer>
    </div>
  );
}
