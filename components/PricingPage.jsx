"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Loader2, Plus, Trash2, ChevronDown, Copy, Check, ExternalLink, Share2, Tag, Link2, Sparkles, RotateCcw, Eye, Wand2, GripVertical,
} from "lucide-react";
import { useAccount, useShell, isManager } from "@/components/AppShell";
import { offeredServices } from "@/lib/plans";
import { SERVICES } from "@/lib/services";
import {
  ITEM_TYPES, DEFAULT_BOOKING, copyText, isEstimate, ESTIMATE_PROMPT, starterFor, serviceLabel, priceService, money, slugify, uid, loadPricing, savePricing,
} from "@/lib/pricing";
import { ServiceIcon, ServiceQuestions } from "@/components/BookingPage";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Num({ value, onChange, prefix = "$", step = "any", placeholder = "0", disabled }) {
  return (
    <label className="pr-num">
      {prefix && <span>{prefix}</span>}
      <input type="number" inputMode="decimal" min="0" step={step} value={value ?? ""} placeholder={placeholder} disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
    </label>
  );
}

function ItemEditor({ it, onChange, onRemove, disabled }) {
  const set = (patch) => onChange({ ...it, ...patch });
  return (
    <div className="pr-item">
      <div className="pr-item-top">
        <GripVertical size={16} className="pr-grip" />
        <select value={it.type} disabled={disabled} onChange={(e) => {
          const type = e.target.value;
          set(type === "choice" ? { type, options: it.options && it.options.length ? it.options : [{ id: uid(), label: "Small", price: 100 }, { id: uid(), label: "Large", price: 150 }] } : { type });
        }}>
          {ITEM_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <input className="pr-item-label" value={it.label} disabled={disabled} placeholder={it.type === "per" ? "Question, e.g. How many windows?" : it.type === "choice" ? "Question, e.g. How many storeys?" : "Fee name"} onChange={(e) => set({ label: e.target.value })} />
        {!disabled && <button className="icon-plain pr-del" onClick={onRemove} aria-label="Remove"><Trash2 size={16} /></button>}
      </div>
      {it.type === "per" && (
        <div className="pr-item-row">
          <Num value={it.price} onChange={(v) => set({ price: v })} disabled={disabled} />
          <span className="pr-per">per</span>
          <input className="pr-unit" value={it.unit || ""} disabled={disabled} placeholder="pane" onChange={(e) => set({ unit: e.target.value })} />
          <span className="pr-per">up to</span>
          <Num value={it.max} prefix="" placeholder="no limit" onChange={(v) => set({ max: v })} disabled={disabled} />
        </div>
      )}
      {it.type === "fixed" && (
        <div className="pr-item-row"><Num value={it.price} onChange={(v) => set({ price: v })} disabled={disabled} /><span className="pr-per">added to every booking of this service</span></div>
      )}
      {it.type === "choice" && (
        <div className="pr-opts">
          {(it.options || []).map((o, i) => (
            <div key={o.id} className="pr-opt">
              <input value={o.label} disabled={disabled} placeholder="Option" onChange={(e) => set({ options: it.options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)) })} />
              <Num value={o.price} disabled={disabled} onChange={(v) => set({ options: it.options.map((x) => (x.id === o.id ? { ...x, price: v } : x)) })} />
              {!disabled && it.options.length > 1 && <button className="icon-plain pr-del" onClick={() => set({ options: it.options.filter((x) => x.id !== o.id) })} aria-label="Remove option"><Trash2 size={15} /></button>}
            </div>
          ))}
          {!disabled && <button className="pr-add sm" onClick={() => set({ options: [...(it.options || []), { id: uid(), label: "", price: "" }] })}><Plus size={14} /> Option</button>}
        </div>
      )}
    </div>
  );
}

function ServiceCard({ k, svc, onChange, open, onToggle, disabled, currency }) {
  const [preview, setPreview] = useState({ answers: {}, addons: [] });
  const label = serviceLabel(k, svc);
  if (!svc) {
    return (
      <section className="pr-svc empty">
        <div className="pr-svc-head">
          <span className="pr-svc-icon"><ServiceIcon k={k} /></span>
          <div className="pr-svc-name"><b>{label}</b><em>No prices yet</em></div>
          {!disabled && <button className="pr-setup" onClick={() => onChange({ label, on: true, ...starterFor(k) })}><Wand2 size={15} /> Set up prices</button>}
        </div>
      </section>
    );
  }
  const set = (patch) => onChange({ ...svc, ...patch });
  const sample = priceService(svc, preview.answers, preview.addons);
  return (
    <section className={`pr-svc ${open ? "open" : ""} ${svc.on ? "" : "off"}`}>
      <div className="pr-svc-head" onClick={onToggle} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onToggle()}>
        <span className="pr-svc-icon"><ServiceIcon k={k} /></span>
        <div className="pr-svc-name">
          <b>{label}</b>
          <em>{isEstimate(svc) ? "Free estimate · clients describe the job and book a visit" : `${(svc.items || []).length} price line${(svc.items || []).length === 1 ? "" : "s"} · ${(svc.addons || []).length} add-on${(svc.addons || []).length === 1 ? "" : "s"}${Number(svc.minimum) > 0 ? ` · min ${money(svc.minimum, currency)}` : ""}`}</em>
        </div>
        <label className="pr-switch" onClick={(e) => e.stopPropagation()} title="Bookable online">
          <input type="checkbox" checked={!!svc.on} disabled={disabled} onChange={(e) => set({ on: e.target.checked })} />
          <span />
        </label>
        <ChevronDown size={18} className={`pr-chev ${open ? "up" : ""}`} />
      </div>
      {open && (
        <div className="pr-svc-body">
          <p className="pr-h">How clients book it</p>
          <div className="pr-mode">
            <button className={!isEstimate(svc) ? "on" : ""} disabled={disabled} onClick={() => set({ mode: "instant" })}>
              <b>Instant price</b><span>They answer questions and see the price</span>
            </button>
            <button className={isEstimate(svc) ? "on" : ""} disabled={disabled} onClick={() => set({ mode: "estimate" })}>
              <b>Free estimate</b><span>They describe the job and book a visit, you price it after</span>
            </button>
          </div>
          <div className="pr-grid2">
            <label className="field"><span>Name clients see</span><input value={svc.label || ""} disabled={disabled} onChange={(e) => set({ label: e.target.value })} /></label>
            {!isEstimate(svc) && <label className="field"><span>Minimum charge</span><Num value={svc.minimum} onChange={(v) => set({ minimum: v })} disabled={disabled} /></label>}
          </div>
          <label className="field"><span>Short description</span><input value={svc.description || ""} disabled={disabled} placeholder="What's included" onChange={(e) => set({ description: e.target.value })} /></label>
          {isEstimate(svc) && (
            <label className="field"><span>What to ask them</span><input value={svc.estimatePrompt || ""} disabled={disabled} placeholder={ESTIMATE_PROMPT} onChange={(e) => set({ estimatePrompt: e.target.value })} /></label>
          )}
          {!isEstimate(svc) && (<>

          <p className="pr-h">How it&rsquo;s priced</p>
          {(svc.items || []).map((it) => (
            <ItemEditor key={it.id} it={it} disabled={disabled}
              onChange={(x) => set({ items: svc.items.map((y) => (y.id === it.id ? x : y)) })}
              onRemove={() => set({ items: svc.items.filter((y) => y.id !== it.id) })} />
          ))}
          {!disabled && (
            <div className="pr-adds">
              {ITEM_TYPES.map((t) => (
                <button key={t.key} className="pr-add" title={t.hint} onClick={() => set({ items: [...(svc.items || []), t.key === "choice"
                  ? { id: uid(), type: "choice", label: "", options: [{ id: uid(), label: "", price: "" }] }
                  : { id: uid(), type: t.key, label: "", unit: "", price: "" }] })}>
                  <Plus size={14} /> {t.label}
                </button>
              ))}
            </div>
          )}

          <p className="pr-h">Add-ons</p>
          {(svc.addons || []).map((a) => (
            <div key={a.id} className="pr-opt">
              <input value={a.label} disabled={disabled} placeholder="e.g. Screen cleaning" onChange={(e) => set({ addons: svc.addons.map((x) => (x.id === a.id ? { ...x, label: e.target.value } : x)) })} />
              <Num value={a.price} disabled={disabled} onChange={(v) => set({ addons: svc.addons.map((x) => (x.id === a.id ? { ...x, price: v } : x)) })} />
              {!disabled && <button className="icon-plain pr-del" onClick={() => set({ addons: svc.addons.filter((x) => x.id !== a.id) })} aria-label="Remove add-on"><Trash2 size={15} /></button>}
            </div>
          ))}
          {!disabled && <button className="pr-add" onClick={() => set({ addons: [...(svc.addons || []), { id: uid(), label: "", price: "" }] })}><Plus size={14} /> Add-on</button>}
          </>)}

          <div className="pr-preview">
            <p className="pr-h"><Eye size={15} /> Try it like a client <span className="pr-sample">{isEstimate(svc) ? "Free estimate" : money(sample.total, currency)}</span></p>
            <ServiceQuestions k={k} svc={svc} pick={preview} onPick={setPreview} currency={currency} />
          </div>

          {!disabled && (
            <button className="ghost slim pr-reset" onClick={() => { if (window.confirm(`Replace ${label}'s prices with the starter prices?`)) onChange({ ...svc, ...starterFor(k), label: svc.label }); }}>
              <RotateCcw size={14} /> Use starter prices
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default function PricingPage() {
  const account = useAccount();
  const { refreshAccount } = useShell();
  const [data, setData] = useState(null);
  const [saved, setSaved] = useState("");
  const [tab, setTab] = useState("prices");
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const canEdit = isManager(account);
  const currency = "CAD";

  useEffect(() => {
    if (!account) return;
    if (account.mode !== "cloud") return setData({ missing: true, local: true });
    loadPricing(account).then((d) => {
      if (!d.missing && !d.slug) d.slug = slugify(account.company.name);
      setData(d);
      setSaved(JSON.stringify(d));
    });
  }, [account]);

  const keys = useMemo(() => {
    if (!account) return [];
    const offered = offeredServices(account).map((s) => s.key);
    const extra = data && data.services ? Object.keys(data.services).filter((k) => !offered.includes(k)) : [];
    return [...offered, ...extra];
  }, [account, data]);

  if (!account || !data) return <div className="auth"><Loader2 className="spin" /></div>;
  if (data.missing) {
    return (
      <div className="page">
        <header className="page-top"><h1 className="grow">Pricing &amp; booking</h1></header>
        <section className="panel"><p className="muted">{data.local ? "Sign in to set your prices and booking link." : "Pricing isn't switched on yet. It needs a quick database update (045)."}</p></section>
      </div>
    );
  }

  const dirty = JSON.stringify(data) !== saved;
  const link = typeof window !== "undefined" ? `${window.location.origin}/book/${data.slug}` : `/book/${data.slug}`;
  const setSvc = (k, svc) => setData({ ...data, services: { ...data.services, [k]: svc } });
  const setBooking = (patch) => setData({ ...data, booking: { ...data.booking, ...patch } });
  const bookable = Object.values(data.services).filter((s) => s && s.on).length;

  async function save() {
    setBusy(true);
    setMsg("");
    const slug = slugify(data.slug);
    const problem = await savePricing(account, { services: data.services, booking: data.booking, slug });
    setBusy(false);
    if (problem) return setMsg(problem);
    const next = { ...data, slug };
    setData(next);
    setSaved(JSON.stringify(next));
    setMsg("Saved");
    setTimeout(() => setMsg(""), 2000);
    refreshAccount && refreshAccount();
  }
  async function copy() {
    const ok = await copyText(link);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      setShowLink(true); // couldn't reach the clipboard: show the link to copy by hand
    }
  }
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: `Book ${account.company.name}`, text: "Get an instant price and book online:", url: link }); } catch {}
    } else copy();
  }
  function setupAll() {
    const services = { ...data.services };
    for (const k of keys) if (!services[k]) services[k] = { label: serviceLabel(k), on: true, ...starterFor(k) };
    setData({ ...data, services });
  }

  return (
    <div className="page pr-page">
      <header className="page-top">
        <h1 className="grow">Pricing &amp; booking</h1>
      </header>
      <div className="segx pr-tabs">
        <button className={tab === "prices" ? "on" : ""} onClick={() => setTab("prices")}><Tag size={15} /> Prices</button>
        <button className={tab === "booking" ? "on" : ""} onClick={() => setTab("booking")}><Link2 size={15} /> Booking link</button>
      </div>

      {tab === "prices" && (
        <>
          {!data.booking.on && bookable > 0 && (
            <button className="pr-nudge" onClick={() => setTab("booking")}>Your booking link is off. Turn it on →</button>
          )}
          <p className="muted small pr-intro">Your prices for each service. They give clients an instant price on your booking link. Turn the switch on for the services people can book online.</p>
          {canEdit && keys.some((k) => !data.services[k]) && (
            <button className="pr-setup-all" onClick={setupAll}><Sparkles size={16} /> Fill in starter prices for every service</button>
          )}
          {keys.map((k) => (
            <ServiceCard key={k} k={k} svc={data.services[k]} currency={currency} disabled={!canEdit}
              open={open === k} onToggle={() => setOpen(open === k ? null : k)}
              onChange={(svc) => { setSvc(k, svc); if (!data.services[k]) setOpen(k); }} />
          ))}
          <p className="muted small">Need another service? Add it in Settings → Plan &amp; services.</p>
        </>
      )}

      {tab === "booking" && (
        <>
          <section className={`panel pr-link ${data.booking.on ? "live" : ""}`}>
            <div className="pr-link-head">
              <div>
                <h2>{data.booking.on ? "Your booking link is live" : "Online booking is off"}</h2>
                <p className="muted small">{data.booking.on ? `${bookable} service${bookable === 1 ? "" : "s"} bookable. Put it in your Instagram bio, Google profile and texts.` : "Turn it on and clients can book and get a price without calling you."}</p>
              </div>
              <label className="pr-switch big">
                <input type="checkbox" checked={!!data.booking.on} disabled={!canEdit} onChange={(e) => setBooking({ on: e.target.checked })} />
                <span />
              </label>
            </div>
            <div className="pr-url">
              <span className="pr-url-pre">{typeof window !== "undefined" ? window.location.host : ""}/book/</span>
              <input value={data.slug} disabled={!canEdit} onChange={(e) => setData({ ...data, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
            </div>
            {!data.booking.on && canEdit && (
              <button className="pr-turn-on" onClick={() => setBooking({ on: true })}>Turn on online booking</button>
            )}
            {!data.booking.on && <p className="muted small">The link shows &ldquo;booking isn&rsquo;t open&rdquo; until you turn it on and save.</p>}
            <div className="pr-link-btns" style={data.booking.on ? undefined : { opacity: 0.5 }}>
              <button className="primary slim" onClick={copy} disabled={dirty}>{copied ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy link</>}</button>
              <button className="ghost slim" onClick={share} disabled={dirty}><Share2 size={16} /> Share</button>
              <a className={`ghost slim ${dirty ? "disabled" : ""}`} href={dirty ? undefined : link} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open</a>
            </div>
            {dirty && <p className="muted small">Save first to copy or open the new link.</p>}
            {showLink && (
              <div className="pr-manual">
                <p className="muted small">Your phone blocked copying. Press and hold the link to copy it:</p>
                <input readOnly value={link} onFocus={(e) => e.target.select()} autoFocus />
              </div>
            )}
            {data.booking.on && bookable === 0 && <p className="auth-msg">No services are bookable yet. Turn some on in Prices.</p>}
          </section>

          <section className="panel">
            <h2>What clients see</h2>
            <label className="field"><span>Welcome line</span><input value={data.booking.intro || ""} disabled={!canEdit} onChange={(e) => setBooking({ intro: e.target.value })} /></label>
            <label className="toggle-row big"><input type="checkbox" checked={data.booking.showPrices !== false} disabled={!canEdit} onChange={(e) => setBooking({ showPrices: e.target.checked })} /> Show prices instantly</label>
          </section>

          <section className="panel">
            <h2>When people can book</h2>
            <p className="pr-h">Days you work</p>
            <div className="pr-days">
              {DAYS.map((d, i) => {
                const on = (data.booking.days || []).includes(i);
                return <button key={d} className={on ? "on" : ""} disabled={!canEdit} onClick={() => setBooking({ days: on ? data.booking.days.filter((x) => x !== i) : [...(data.booking.days || []), i].sort() })}>{d}</button>;
              })}
            </div>
            <label className="field"><span>Earliest booking</span>
              <select value={data.booking.leadDays ?? 2} disabled={!canEdit} onChange={(e) => setBooking({ leadDays: Number(e.target.value) })}>
                <option value={0}>Same day</option><option value={1}>Next day</option><option value={2}>2 days out</option><option value={3}>3 days out</option><option value={7}>1 week out</option>
              </select>
            </label>
            <p className="pr-h">Time windows</p>
            {(data.booking.windows || []).map((w, i) => (
              <div key={i} className="pr-opt">
                <input value={w} disabled={!canEdit} onChange={(e) => setBooking({ windows: data.booking.windows.map((x, j) => (j === i ? e.target.value : x)) })} />
                {canEdit && <button className="icon-plain pr-del" onClick={() => setBooking({ windows: data.booking.windows.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 size={15} /></button>}
              </div>
            ))}
            {canEdit && <button className="pr-add" onClick={() => setBooking({ windows: [...(data.booking.windows || []), "Evening (5–8)"] })}><Plus size={14} /> Time window</button>}
            <label className="field" style={{ marginTop: 14 }}><span>Jobs per time window</span>
              <select value={data.booking.perWindow || 1} disabled={!canEdit} onChange={(e) => setBooking({ perWindow: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n === 1 ? "1 job (one crew)" : `${n} jobs`}</option>)}
              </select>
            </label>
            <p className="muted small">A time window shows &ldquo;Booked up&rdquo; once it has this many jobs, counting everything already on your calendar, so nobody gets double-booked. {(data.booking.windows || []).length === 0 && "With no time windows, this is jobs per day."}</p>
            <p className="muted small">Bookings show up as an approved job on the day they pick, with the client and quote made for you. You&rsquo;ll get an alert to confirm the time.</p>
          </section>
        </>
      )}

      {canEdit && (dirty || msg) && (
        <div className="pr-savebar">
          <span>{msg || "You have unsaved changes"}</span>
          {dirty && <button className="primary slim" onClick={save} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : "Save"}</button>}
        </div>
      )}
    </div>
  );
}
