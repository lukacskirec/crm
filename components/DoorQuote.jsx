"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X, Check, Loader2, Plus, Trash2, PenLine, Eraser, ShieldCheck, ArrowLeft, MessageSquare, Smartphone, FileText } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadPricing, priceService, money, serviceLabel, isEstimate, uid } from "@/lib/pricing";
import { ServiceIcon, ServiceQuestions } from "@/components/BookingPage";
import { celebrate } from "@/lib/celebrate";

// Finger signature: draws on a canvas, exports a small PNG.
function SignaturePad({ onChange }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const r = c.getBoundingClientRect();
    c.width = r.width * ratio;
    c.height = r.height * ratio;
    const ctx = c.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0b1220";
  }, []);

  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  function down(e) {
    e.preventDefault();
    ref.current.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = pos(e);
  }
  function move(e) {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = ref.current.getContext("2d");
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(last.current[0], last.current[1]);
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    last.current = p;
    if (empty) setEmpty(false);
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    // export at a modest size so it saves fast
    const src = ref.current;
    const out = document.createElement("canvas");
    out.width = 600;
    out.height = Math.round((600 * src.height) / src.width);
    const octx = out.getContext("2d");
    octx.fillStyle = "#fff";
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(src, 0, 0, out.width, out.height);
    onChange(out.toDataURL("image/png"));
  }
  function clear() {
    const c = ref.current;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange("");
  }
  return (
    <div className="dq-pad">
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
      {empty && <span className="dq-pad-hint"><PenLine size={18} /> Sign here with your finger</span>}
      <div className="dq-pad-line" />
      {!empty && <button type="button" className="dq-pad-clear" onClick={clear}><Eraser size={14} /> Clear</button>}
    </div>
  );
}

// Quote and sign at the door: the rep builds it, hands over the phone, the homeowner signs.
export default function DoorQuote({ account, pin, onClose, onSigned }) {
  const [step, setStep] = useState("build"); // build | sign | done
  const [book, setBook] = useState(null);
  const [taxRate, setTaxRate] = useState(0.13);
  const [picks, setPicks] = useState({});
  const [custom, setCustom] = useState([]);
  const [who, setWho] = useState({ name: pin.name || "", phone: pin.phone || "", email: pin.email || "" });
  const [when, setWhen] = useState(pin.scheduledAt || "");
  const [signName, setSignName] = useState(pin.name || "");
  const [sig, setSig] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);

  useEffect(() => {
    loadPricing(account).then((p) => setBook(p.services || {}));
    supabase.from("company_settings").select("quote").eq("company_id", account.company.id).maybeSingle().then(({ data }) => {
      const h = data && data.quote && Number(data.quote.hst);
      if (h >= 0 && h < 1) setTaxRate(h);
    });
    // pre-pick the pin's service if it has prices
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (book && pin.service && book[pin.service] && !isEstimate(book[pin.service]) && !Object.keys(picks).length) setPicks({ [pin.service]: { answers: {}, addons: [] } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book]);

  const services = Object.entries(book || {}).filter(([, s]) => s && !isEstimate(s));
  const chosen = Object.keys(picks).filter((k) => book && book[k]);
  const lines = [
    ...chosen.map((k) => {
      const svc = book[k];
      const p = picks[k];
      const det = [];
      for (const it of svc.items || []) {
        if (it.type === "per" && Number((p.answers || {})[it.id]) > 0) det.push(`${p.answers[it.id]} ${it.unit || it.label}`);
        if (it.type === "choice") { const o = (it.options || []).find((x) => x.id === (p.answers || {})[it.id]); if (o) det.push(o.label); }
      }
      for (const a of svc.addons || []) if ((p.addons || []).includes(a.id)) det.push(`+ ${a.label}`);
      return { id: uid(), service: k, description: `${serviceLabel(k, svc)}${det.length ? ` (${det.join(", ")})` : ""}`, qty: 1, price: priceService(svc, p.answers, p.addons).total };
    }),
    ...custom.filter((c) => c.description.trim() && Number(c.price) > 0).map((c) => ({ id: c.id, service: "", description: c.description.trim(), qty: 1, price: Number(c.price) })),
  ];
  const subtotal = Math.round(lines.reduce((s, l) => s + l.price, 0) * 100) / 100;
  const tax = Math.round(subtotal * taxRate * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;
  const choiceMissing = chosen.some((k) => (book[k].items || []).some((it) => it.type === "choice" && !(picks[k].answers || {})[it.id]));
  const canSign = lines.length > 0 && !choiceMissing && who.name.trim().length > 1;

  async function sign() {
    setBusy(true);
    setErr("");
    const now = new Date().toISOString();
    const title = lines.length === 1 ? lines[0].description.split(" (")[0] : chosen.map((k) => serviceLabel(k, book[k])).concat(custom.length && !chosen.length ? ["Quote"] : []).join(" + ") || "Quote";
    // 1) the quote, ready to sign
    const { data: q, error } = await supabase
      .from("quotes")
      .insert({
        company_id: account.company.id,
        created_by: account.user.id,
        salesperson_id: account.user.id,
        salesperson_name: (account.profile && account.profile.full_name) || "",
        customer_id: pin.customerId || null,
        client_name: who.name.trim(),
        phone: who.phone.trim(),
        email: who.email.trim(),
        address: pin.address || "",
        title,
        status: "sent",
        sent_at: now,
        items: lines,
        subtotal,
        tax_rate: taxRate,
        tax,
        total,
        source: "door_signed",
        notes: "Signed in person at the door.",
      })
      .select("id, token")
      .single();
    if (error) {
      setBusy(false);
      return setErr(error.message);
    }
    // 2) the signature, recorded the same way as online signing (name, drawing, time, device)
    const { error: sErr } = await supabase.rpc("respond_to_quote", { p_token: q.token, p_accept: true, p_name: signName.trim(), p_signature: sig, p_optional: [] });
    if (sErr) {
      setBusy(false);
      await supabase.from("quotes").delete().eq("id", q.id);
      return setErr(sErr.message);
    }
    const { data: rec } = await supabase.from("quote_signatures").select("ref_code").eq("quote_id", q.id).order("signed_at", { ascending: false }).limit(1).maybeSingle();
    setBusy(false);
    setDone({ id: q.id, token: q.token, ref: rec && rec.ref_code });
    setStep("done");
    celebrate({ sound: true });
    onSigned({
      status: "sold",
      name: who.name.trim(),
      phone: who.phone.trim(),
      email: who.email.trim(),
      price: subtotal,
      service: chosen[0] || pin.service || "",
      scheduledAt: when || pin.scheduledAt || "",
      quoteId: q.id,
    });
  }

  const link = done && typeof window !== "undefined" ? `${window.location.origin}/q/${done.token}` : "";
  const smsBody = done ? encodeURIComponent(`Thanks ${who.name.split(" ")[0]}! Here's your signed quote from ${account.company.name}: ${link}`) : "";

  return (
    <div className="dq">
      <header className="dq-top">
        {step === "sign" ? (
          <button className="icon-plain" onClick={() => setStep("build")} aria-label="Back"><ArrowLeft size={22} /></button>
        ) : <span className="dq-tag"><FileText size={14} /> Quote at the door</span>}
        <span className="dq-addr">{(pin.address || "").split(",")[0]}</span>
        <button className="icon-plain" onClick={onClose} aria-label="Close"><X size={24} /></button>
      </header>

      {step === "build" && (
        <div className="dq-body">
          <h2>What are they getting?</h2>
          {book === null ? <Loader2 className="spin" /> : services.length === 0 && custom.length === 0 ? (
            <p className="muted small">No prices set up yet. Add lines below, or set your prices in <Link href="/pricing">Pricing &amp; booking</Link> so quotes price themselves.</p>
          ) : (
            <div className="dq-svcs">
              {services.map(([k, s]) => {
                const on = !!picks[k];
                return (
                  <button key={k} className={`dq-svc ${on ? "on" : ""}`} onClick={() => setPicks((p) => { const n = { ...p }; if (n[k]) delete n[k]; else n[k] = { answers: {}, addons: [] }; return n; })}>
                    <ServiceIcon k={k} size={18} /> {serviceLabel(k, s)} {on && <Check size={15} strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          )}
          {chosen.map((k) => (
            <section key={k} className="dq-card">
              <h3><ServiceIcon k={k} size={17} /> {serviceLabel(k, book[k])}</h3>
              <ServiceQuestions k={k} svc={book[k]} pick={picks[k]} onPick={(p) => setPicks((x) => ({ ...x, [k]: p }))} />
            </section>
          ))}

          <section className="dq-card">
            <h3>Extra lines</h3>
            {custom.map((c) => (
              <div key={c.id} className="pr-opt">
                <input value={c.description} placeholder="e.g. Skylight cleaning" onChange={(e) => setCustom((cs) => cs.map((x) => (x.id === c.id ? { ...x, description: e.target.value } : x)))} />
                <label className="pr-num"><span>$</span><input type="number" inputMode="decimal" min="0" value={c.price} onChange={(e) => setCustom((cs) => cs.map((x) => (x.id === c.id ? { ...x, price: e.target.value } : x)))} /></label>
                <button className="icon-plain pr-del" onClick={() => setCustom((cs) => cs.filter((x) => x.id !== c.id))} aria-label="Remove"><Trash2 size={15} /></button>
              </div>
            ))}
            <button className="pr-add" onClick={() => setCustom((cs) => [...cs, { id: uid(), description: "", price: "" }])}><Plus size={14} /> Add a line</button>
          </section>

          <section className="dq-card">
            <h3>Homeowner</h3>
            <div className="dq-who">
              <input placeholder="Name" autoComplete="off" value={who.name} onChange={(e) => { setWho({ ...who, name: e.target.value }); setSignName(e.target.value); }} />
              <input type="tel" inputMode="tel" placeholder="Mobile (for their copy)" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} />
              <input type="email" inputMode="email" placeholder="Email (optional)" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} />
              <label className="dq-when"><span>Book it for</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
            </div>
          </section>
          {err && <p className="auth-msg">{err}</p>}
        </div>
      )}

      {step === "sign" && (
        <div className="dq-body dq-sign">
          <p className="dq-co">{account.company.name}</p>
          <h2>Your quote</h2>
          <ul className="dq-lines">
            {lines.map((l) => <li key={l.id}><span>{l.description}</span><b>{money(l.price)}</b></li>)}
          </ul>
          <div className="dq-tot">
            <div><span>Subtotal</span><span>{money(subtotal)}</span></div>
            <div><span>Tax</span><span>{money(tax)}</span></div>
            <div className="big"><span>Total</span><b>{money(total)}</b></div>
          </div>
          {when && <p className="dq-date">Booked for <b>{new Date(when).toLocaleString("en-CA", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}</b></p>}
          <label className="dq-name"><span>Your name</span><input value={signName} onChange={(e) => setSignName(e.target.value)} autoComplete="off" /></label>
          <SignaturePad onChange={setSig} />
          <label className="dq-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> <span>I approve this work and price from {account.company.name}, and I&rsquo;m signing electronically.</span></label>
          <p className="dq-fine"><ShieldCheck size={13} /> Your signature, name, time and device are saved as the signing record. <a href="/terms" target="_blank" rel="noreferrer">Terms</a> · <a href="/privacy" target="_blank" rel="noreferrer">Privacy</a></p>
          {err && <p className="auth-msg">{err}</p>}
        </div>
      )}

      {step === "done" && done && (
        <div className="dq-body dq-done">
          <div className="bk-done-check"><Check size={40} strokeWidth={3} /></div>
          <h2>Signed! {money(total)}</h2>
          <p className="muted">{who.name} is now a client{when ? " and the job is on your calendar" : ""}.{done.ref ? <> Reference <b>{done.ref}</b>.</> : null}</p>
          <div className="dq-done-btns">
            {who.phone && <a className="primary" href={`sms:${who.phone.replace(/[^\d+]/g, "")}?&body=${smsBody}`}><MessageSquare size={17} /> Text them their copy</a>}
            <a className="ghost" href={`/q/${done.token}`} target="_blank" rel="noreferrer"><FileText size={16} /> View signed quote</a>
            <button className="ghost" onClick={onClose}>Back to the map</button>
          </div>
        </div>
      )}

      {step !== "done" && (
        <footer className="dq-bar">
          <div className="dq-bar-total"><small>{lines.length} line{lines.length === 1 ? "" : "s"} · incl. tax</small><b>{money(total)}</b></div>
          {step === "build" ? (
            <button className="dq-next" disabled={!canSign} onClick={() => { setErr(""); setStep("sign"); }}><Smartphone size={18} /> Hand to homeowner</button>
          ) : (
            <button className="dq-next go" disabled={busy || !sig || !agree || signName.trim().length < 2} onClick={sign}>{busy ? <Loader2 size={18} className="spin" /> : <><Check size={18} /> Approve &amp; sign</>}</button>
          )}
        </footer>
      )}
    </div>
  );
}
