"use client";

import { scheduleAmounts } from "@/lib/paymentSchedule";

import { useEffect, useRef, useState } from "react";
import { Loader2, Check, RotateCcw, ShieldCheck, FileText, PenLine, Send, Droplets, ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { SERVICE_BY_KEY } from "@/lib/services";
import { lineTotal, moneyIn, quoteTotalsFull } from "@/lib/quoteMath";
import { mediaUrl } from "@/lib/quoteBuilder";
import { fireConfetti } from "@/lib/confetti";
import { greetName, billedTo } from "@/lib/billing";

export function SignaturePad({ onChange }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const cv = ref.current;
    const fit = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = r.width * dpr;
      cv.height = r.height * dpr;
      const ctx = cv.getContext("2d");
      ctx.scale(dpr, dpr);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.6;
    };
    fit();
    const ro = new ResizeObserver(() => { fit(); setEmpty(true); onChange(""); });
    ro.observe(cv);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    onChange(ref.current.toDataURL("image/png"));
  }
  function clear() {
    const cv = ref.current;
    cv.getContext("2d").clearRect(0, 0, cv.width, cv.height);
    setEmpty(true);
    onChange("");
  }

  return (
    <div className="pq-sig">
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} aria-label="Sign here" />
      {empty && <span className="pq-sig-hint">Sign here with your finger</span>}
      <span className="pq-sig-line" />
      {!empty && <button type="button" className="pq-clear" onClick={clear}><RotateCcw size={14} /> Clear</button>}
    </div>
  );
}

export const DEFAULT_SHOW = { prices: true, unit_prices: true, payments: true, qty: true, details: true, links: true, photos: true, deposit: true, start: true, gallery: false, terms: true };
export const DEFAULT_SECTIONS = ["description", "items", "totals", "payments", "schedule", "notes", "gallery", "terms"];
const FONTS = { modern: "pq-font-modern", classic: "pq-font-classic", rounded: "pq-font-rounded" };

// The quote exactly as the client sees it. Used on the client's link, in Preview and for the PDF.
// "Dec 4, 2026 at 4:14 pm"
export const fmtStamp = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })} at ${d.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }).replace(/\./g, "").toLowerCase()}`;
};

export function QuoteView({ q, picks = [], onPick, footer }) {
  const items = Array.isArray(q.items) ? q.items : [];
  const show = { ...DEFAULT_SHOW, ...(q.show || {}) };
  const cols = { details: true, qty: true, unit: true, ...(q.columns || {}) };
  const t = q.template || null;
  const money = (n) => moneyIn(n, q.currency || "CAD");
  const first = q.client_name ? greetName(q) : "";
  const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-CA", { dateStyle: "long" }) : "");
  const qtyOn = cols.qty;
  // live totals while the client ticks add-ons; stored totals once approved (or for older quotes)
  const canRecalc = q.discount_type !== undefined && q.status === "sent";
  const tt = canRecalc
    ? quoteTotalsFull({ ...q, items: items.map((it) => (qtyOn ? it : { ...it, qty: 1 })) }, picks)
    : {
        subtotal: Number(q.subtotal) || 0, discount: Number(q.discount) || 0, tax: Number(q.tax) || 0, total: Number(q.total) || 0,
        deposit: q.deposit != null && (Number(q.deposit) > 0 || q.deposit_type === "amount") ? Number(q.deposit) : Math.round(Number(q.total) * (Number(q.deposit_percent) / 100) * 100) / 100,
      };
  if (tt.balance == null) tt.balance = tt.total - tt.deposit;
  const mainItems = items.filter((it) => !it.optional);
  const optItems = items.filter((it) => it.optional);
  const chosenNow = q.status === "accepted" ? q.chosen_optional || [] : picks;

  const Line = ({ it, i, optional }) => {
    const svc = SERVICE_BY_KEY[it.service];
    const qty = qtyOn ? Number(it.qty) : 1;
    const on = chosenNow.includes(it.id);
    return (
      <li style={{ animationDelay: `${i * 60}ms` }} className={optional && on ? "picked" : ""}>
        {optional && onPick && q.status === "sent" ? (
          <input type="checkbox" className="pq-pick" checked={on} onChange={() => onPick(it.id)} aria-label={`Add ${it.description}`} />
        ) : (
          <span className="pq-ico">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={svc ? svc.path : "M4 6h16M4 12h16M4 18h10"} />
            </svg>
          </span>
        )}
        <span className="pq-desc">
          {it.description}
          {show.qty && qtyOn && qty !== 1 && <small> × {qty}{cols.unit && it.unit && it.unit !== "each" ? ` ${it.unit}` : ""}{show.unit_prices !== false && Number(it.price) > 0 ? ` @ ${money(it.price)}${cols.unit && it.unit && it.unit !== "each" ? `/${it.unit}` : ""}` : ""}</small>}
          {!(show.qty && qtyOn && qty !== 1) && show.unit_prices !== false && !show.prices && Number(it.price) > 0 && <small> · {money(it.price)}{cols.unit && it.unit && it.unit !== "each" ? `/${it.unit}` : ""}</small>}
          {show.details && cols.details && it.details && <span className="pq-details">{it.details}</span>}
          {show.links && (Array.isArray(it.links) && it.links.length ? it.links : it.link ? [it.link] : []).map((l, li, all) => (
            <a key={l + li} className="pq-link" href={l} target="_blank" rel="noreferrer">{all.length > 1 ? `View product ${li + 1}` : "View product"}</a>
          ))}
          {show.photos && (it.photos || []).length > 0 && (
            <span className="pq-photos">{it.photos.map((p) => <a key={p} href={mediaUrl(p)} target="_blank" rel="noreferrer"><img src={mediaUrl(p)} alt="" loading="lazy" /></a>)}</span>
          )}
        </span>
        {(show.prices || optional) && <b>{optional ? "+" : ""}{money(lineTotal({ ...it, qty }))}</b>}
      </li>
    );
  };

  const blocks = {
    // the description, then any sprinkler layout pictures from Design Studio (060), full width with their caption
    description: q.description || (q.design_photos || []).length ? (
      <div key="description">
        {q.description && <p className="pq-notes pq-descr">{q.description}</p>}
        {(q.design_photos || []).map((p) => (
          <figure key={p.path} className="pq-layout-pic">
            <a href={mediaUrl(p.path)} target="_blank" rel="noreferrer"><img src={mediaUrl(p.path)} alt={p.caption || "Sprinkler layout"} loading="lazy" /></a>
            {p.caption && <figcaption>{p.caption}</figcaption>}
          </figure>
        ))}
      </div>
    ) : null,
    items: (
      <div key="items">
        <ul className="pq-items">{mainItems.map((it, i) => <Line key={it.id || i} it={it} i={i} />)}</ul>
        {optItems.length > 0 && (
          <>
            <h3 className="pq-sub">Recommended add-ons <small>{q.status === "sent" && onPick ? "tick any you'd like added" : "not included unless chosen"}</small></h3>
            <ul className="pq-items optional">{optItems.map((it, i) => <Line key={it.id || i} it={it} i={i} optional />)}</ul>
          </>
        )}
      </div>
    ),
    totals: (
      <div key="totals" className="pq-totals">
        <div><span>Subtotal</span><span>{money(tt.subtotal)}</span></div>
        {tt.discount > 0 && <div><span>Discount</span><span>−{money(tt.discount)}</span></div>}
        {tt.tax > 0 && <div><span>HST ({Math.round(Number(q.tax_rate) * 1000) / 10}%)</span><span>{money(tt.tax)}</span></div>}
        <div className="pq-grand"><span>Total</span><b>{money(tt.total)}</b></div>
        {show.deposit && tt.deposit > 0 && <div className="pq-dep"><span>Deposit to book{q.deposit_type !== "amount" && Number(q.deposit_percent) ? ` (${Number(q.deposit_percent)}%)` : ""}</span><b>{money(tt.deposit)}</b></div>}
        {show.deposit && tt.deposit > 0 && <div><span>Balance after deposit</span><span>{money(tt.balance)}</span></div>}
      </div>
    ),
    payments: show.payments !== false && Array.isArray(q.payment_schedule) && q.payment_schedule.length ? (
      <div key="payments" className="pq-pay">
        <h3 className="pq-sub">Payment schedule</h3>
        <ol>
          {scheduleAmounts(q.payment_schedule, tt).rows.map((r, i) => (
            <li key={r.id || i}>
              <div><b>{r.label || (r.kind === "deposit" ? "Deposit" : `Payment ${i + 1}`)}</b>{r.kind === "percent" && Number(r.value) ? <small> · {Number(r.value)}%</small> : null}{r.due && <span>{r.due}</span>}</div>
              <b>{money(r.amount)}</b>
            </li>
          ))}
        </ol>
      </div>
    ) : null,
    schedule: (show.start && q.start_date) || q.valid_until || q.salesperson_name ? (
      <div key="schedule" className="pq-meta">
        {show.start && q.start_date && <p><b>Next available start:</b> {fmtDay(q.start_date)}{q.approve_within_days ? ` if approved within ${q.approve_within_days} days` : ""}</p>}
        {q.valid_until && <p><b>Quote valid until:</b> {fmtDay(q.valid_until)}</p>}
        {q.salesperson_name && <p><b>Your contact:</b> {q.salesperson_name}</p>}
      </div>
    ) : null,
    notes: q.notes ? <p key="notes" className="pq-notes">{q.notes}</p> : null,
    gallery: show.gallery && (q.gallery || []).length > 0 ? (
      <div key="gallery" className="pq-gallery">
        <h3 className="pq-sub">Some of our past work</h3>
        <div className="pq-grid">
          {q.gallery.map((g) => (
            <a key={g.path} href={mediaUrl(g.path)} target="_blank" rel="noreferrer"><img src={mediaUrl(g.path)} alt={g.caption || ""} loading="lazy" /></a>
          ))}
        </div>
      </div>
    ) : null,
    terms: show.terms && q.terms ? (
      <details key="terms" className="pq-terms" open>
        <summary>Terms and conditions</summary>
        <p>{q.terms}</p>
      </details>
    ) : null,
  };
  // a saved layout from before the payment schedule existed: put it right after the totals
  const saved = t && Array.isArray(t.sections) && t.sections.length ? (t.sections.includes("payments") ? t.sections : t.sections.flatMap((x) => (x === "totals" ? ["totals", "payments"] : [x]))) : null;
  const order = saved ? [...saved, ...DEFAULT_SECTIONS.filter((x) => !saved.includes(x))] : DEFAULT_SECTIONS;

  return (
    <div className={`pq-card ${t ? `pq-branded ${FONTS[t.font] || ""}` : ""} ${t && t.header === "center" ? "pq-head-center" : ""}`}
      style={t ? { "--pq-brand": t.color, "--pq-accent": t.accent } : undefined}>
      {q.test ? <p className="pq-preview-tag pq-test-tag">TEST COPY: this is exactly what your client will see</p>
        : q.preview && <p className="pq-preview-tag">Preview: this is what your client will see</p>}
      <header className="pq-head">
        {t && t.logo_path
          ? <img className="pq-logo-img" src={mediaUrl(t.logo_path)} alt={q.company} />
          : <div className="pq-logo">{(q.company || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div>}
        <div>
          <b>{q.company}</b>
          <span>{q.title || "Quote"}{q.sent_at ? ` · ${new Date(q.sent_at).toLocaleDateString("en-CA", { dateStyle: "medium" })}` : ""}</span>
        </div>
      </header>

      <h1 className="pq-title">{first ? `Hi ${first}, here’s your quote` : "Your quote"}</h1>
      {billedTo(q) && <p className="pq-billto" data-act="pq-billto">For <b>{q.client_name}</b>{q.attn ? <span> · Attn: {q.attn}</span> : null}</p>}
      {q.address && <p className="pq-addr">{q.address}</p>}

      {order.map((k) => blocks[k] || null)}
      {q.status === "accepted" && q.signature && (
        <div className="pq-signed">
          <span className="pq-signed-tag">Approved and signed</span>
          <img src={q.signature} alt={`Signature of ${q.signed_name || "the client"}`} />
          <b>{q.signed_name}</b>
          <small>Approved on {fmtStamp(q.signed_at || q.approved_at)}</small>
          {q.ref_code && <small className="pq-ref">Reference {q.ref_code}</small>}
        </div>
      )}
      {footer}
    </div>
  );
}

export default function PublicQuote({ token }) {
  const [q, setQ] = useState(undefined);
  const [name, setName] = useState("");
  const [sig, setSig] = useState("");
  const [picks, setPicks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [contract, setContract] = useState(null);
  const [layout, setLayout] = useState(null); // the sprinkler layout this quote came from, if it's shared (058)
  const [chg, setChg] = useState(null); // null | { text } while writing | "sent"

  // ?test=1: a "Send a test to me" link. Same quote, but it never counts as the client opening it,
  // and approving is switched off.
  const isTest = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("test") === "1";
  useEffect(() => {
    const load = async () => {
      if (isTest) {
        const t = await supabase.rpc("get_public_quote_test", { p_token: token });
        if (!t.error) return setQ(t.data ? { ...t.data, test: true } : null);
      }
      const { data, error } = await supabase.rpc("get_public_quote", { p_token: token });
      setQ(error ? null : data && isTest ? { ...data, test: true } : data);
    };
    load();
    supabase.rpc("quote_contract_token", { p_token: token }).then(({ data }) => setContract(data || null));
    supabase.rpc("design_for_quote", { p_token: token }).then(({ data }) => setLayout(data || null), () => {});
  }, [token]);

  async function askChanges() {
    setBusy(true);
    setErr("");
    const { error } = await supabase.rpc("request_quote_changes", { p_token: token, p_name: name, p_message: chg.text });
    setBusy(false);
    if (error) return setErr(error.message.replace(/^.*?: /, ""));
    setChg("sent");
    setQ((cur) => ({ ...cur, changes_requested_at: new Date().toISOString() }));
  }
  const changeBox = chg === "sent" ? (
    <div className="pq-chg-done"><Check size={18} /> Thanks! {q && q.company} has your request and will send you an updated quote.</div>
  ) : chg ? (
    <div className="pq-chg">
      <label className="pq-field"><span>What would you like changed?</span>
        <textarea rows={4} value={chg.text} onChange={(e) => setChg({ text: e.target.value })} maxLength={2000} autoFocus
          placeholder="e.g. Could we use a darker paver and leave out the lighting?" /></label>
      {!name.trim() && <label className="pq-field"><span>Your name</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>}
      {err && <p className="pq-err">{err}</p>}
      <button className="pq-btn" disabled={busy || !chg.text.trim()} onClick={askChanges}>{busy ? <Loader2 size={20} className="spin" /> : <><Send size={18} /> Send request</>}</button>
      <button className="pq-decline" onClick={() => setChg(null)}>Cancel</button>
    </div>
  ) : null;

  async function respond(accept) {
    setBusy(true);
    setErr("");
    let { data, error } = await supabase.rpc("respond_to_quote", { p_token: token, p_accept: accept, p_name: name, p_signature: sig, p_optional: picks });
    // before 018_quote_presentation.sql: the 4-argument version
    if (error && /function|p_optional/.test(error.message || "")) {
      ({ data, error } = await supabase.rpc("respond_to_quote", { p_token: token, p_accept: accept, p_name: name, p_signature: sig }));
    }
    setBusy(false);
    if (error) return setErr(error.message);
    const fresh = await supabase.rpc("get_public_quote", { p_token: token });
    supabase.rpc("quote_contract_token", { p_token: token }).then(({ data: ct }) => setContract(ct || null));
    setQ(fresh.data || { ...q, status: data, signed_name: name, approved_at: new Date().toISOString() });
    if (data === "accepted") setTimeout(() => fireConfetti({ count: 200 }), 150);
  }

  if (q === undefined) return <div className="pq"><Loader2 className="spin pq-center" /></div>;
  if (!q) {
    return (
      <div className="pq">
        <div className="pq-card pq-missing">
          <FileText size={34} />
          <h1>Quote not found</h1>
          <p>This link may be old. Ask the business to send it again.</p>
        </div>
      </div>
    );
  }

  const togglePick = (id) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const money = (n) => moneyIn(n, q.currency || "CAD");
  const items = Array.isArray(q.items) ? q.items : [];
  const qtyOn = !q.columns || q.columns.qty !== false;
  const live = q.discount_type !== undefined
    ? quoteTotalsFull({ ...q, items: items.map((it) => (qtyOn ? it : { ...it, qty: 1 })) }, picks)
    : { total: Number(q.total) || 0, deposit: Math.round(Number(q.total) * (Number(q.deposit_percent) / 100) * 100) / 100 };
  const deposit = q.status === "accepted" ? Number(q.deposit) || live.deposit : live.deposit;

  const footer = q.status === "accepted" ? (
    <div className="pq-done">
      <div className="pq-check"><Check size={30} /></div>
      <h2>Approved, thank you{q.signed_name ? `, ${q.signed_name.split(" ")[0]}` : ""}!</h2>
      <p>{q.company} has your approval and will reach out to book your date{deposit > 0 ? ` and collect the ${money(deposit)} deposit` : ""}.</p>
      <button className="pq-btn pq-dl" onClick={() => window.print()}><FileText size={20} /> Download your signed copy</button>
      {contract && <a className="pq-btn pq-next" href={`/c/${contract}`}>Next: review &amp; sign your agreement</a>}
      {changeBox || <button className="pq-decline pq-chg-link" onClick={() => setChg({ text: "" })}>Need something changed? Request changes</button>}
    </div>
  ) : q.status === "declined" ? (
    <div className="pq-done declined">
      <h2>Quote declined</h2>
      <p>No problem. If you change your mind, just reach out to {q.company}.</p>
    </div>
  ) : q.preview || q.test ? (
    <div className="pq-done declined"><p>{q.test ? "Test copy: your client approves and signs here. It's switched off on this test link." : "This is a preview. Your client will be able to approve and sign here."}</p></div>
  ) : (
    <div className="pq-approve">
      {q.changes_requested_at && chg !== "sent" && (
        <p className="pq-chg-note">You asked for changes on {new Date(q.changes_requested_at).toLocaleDateString("en-CA", { month: "long", day: "numeric" })}. {q.company} will send an updated quote. You can still approve this one if you&rsquo;re happy with it.</p>
      )}
      <h2>Approve &amp; sign</h2>
      <label className="pq-field">
        <span>Your full name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Full name" />
      </label>
      <SignaturePad onChange={setSig} />
      {err && <p className="pq-err">{err}</p>}
      <button className="pq-btn" disabled={busy || !name.trim() || !sig} onClick={() => respond(true)}>
        {busy ? <Loader2 size={20} className="spin" /> : <><Check size={20} /> Approve {money(live.total)}</>}
      </button>
      <p className="pq-legal"><ShieldCheck size={14} /> By signing you approve this quote from {q.company}.</p>
      {changeBox || (
        <button className="pq-btn pq-btn-alt" onClick={() => setChg({ text: "" })} disabled={busy}><PenLine size={18} /> Request changes</button>
      )}
      <button className="pq-decline" onClick={() => respond(false)} disabled={busy}>Decline quote</button>
    </div>
  );

  return (
    <div className="pq">
      {layout && <a className="pq-layout" href={`/d/${layout}`}><Droplets size={18} /> See your sprinkler layout <ChevronRight size={17} /></a>}
      <QuoteView q={q} picks={picks} onPick={togglePick} footer={footer} />
      <p className="pq-foot">Sent with Crewly</p>
    </div>
  );
}
