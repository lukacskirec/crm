"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Download, Printer, QrCode, Phone, Globe, Sparkles, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount } from "@/components/AppShell";
import { qrSvg } from "@/lib/qr";
import { mediaUrl } from "@/lib/quoteBuilder";
import { offeredServices } from "@/lib/plans";

// Print sizes in inches; the preview keeps the same shape.
const FORMATS = [
  { key: "hanger", label: "Door hanger", size: [3.5, 8.5], note: "3.5 × 8.5 in" },
  { key: "flyer", label: "Flyer", size: [8.5, 11], note: "Letter, 8.5 × 11 in" },
  { key: "sign", label: "Yard sign", size: [24, 18], note: "24 × 18 in" },
  { key: "card", label: "QR sticker", size: [4, 4], note: "4 × 4 in" },
];
const THEMES = [
  { key: "brand", label: "Your colour" },
  { key: "night", label: "Midnight", a: "#0b1220", b: "#1e3a8a", ink: "#fff", hi: "#60a5fa" },
  { key: "fresh", label: "Fresh green", a: "#064e3b", b: "#059669", ink: "#fff", hi: "#a7f3d0" },
  { key: "holiday", label: "Holiday", a: "#7f1d1d", b: "#b91c1c", ink: "#fff", hi: "#fde68a" },
  { key: "clean", label: "Clean white", a: "#ffffff", b: "#eef2ff", ink: "#0f172a", hi: "#2563eb" },
];

function shade(hex, f) {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = Math.round(Math.min(255, Math.max(0, ((n >> 16) & 255) * f)));
  const g = Math.round(Math.min(255, Math.max(0, ((n >> 8) & 255) * f)));
  const b = Math.round(Math.min(255, Math.max(0, (n & 255) * f)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

function Design({ f, t, d, qr }) {
  const [w, h] = f.size;
  return (
    <div className={`fl-art fl-${f.key}`} style={{ aspectRatio: `${w} / ${h}`, "--a": t.a, "--b": t.b, "--ink": t.ink, "--hi": t.hi }}>
      {f.key === "hanger" && <div className="fl-hole" />}
      <div className="fl-brand">
        {d.logo ? <img src={d.logo} alt="" /> : <span className="fl-mono">{(d.company || "?").slice(0, 1)}</span>}
        <b>{d.company}</b>
      </div>
      <h2 className="fl-head">{d.headline}</h2>
      {d.offer && <p className="fl-offer">{d.offer}</p>}
      {f.key !== "card" && d.services.length > 0 && (
        <ul className="fl-svcs">{d.services.slice(0, f.key === "sign" ? 4 : 6).map((s) => <li key={s}><Check size={12} strokeWidth={3} /> {s}</li>)}</ul>
      )}
      <div className="fl-qr-wrap">
        <div className="fl-qr" dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="fl-qr-text"><b>Scan for an instant price</b><span>and book in 30 seconds</span></div>
      </div>
      <div className="fl-foot">
        {d.phone && <span><Phone size={11} /> {d.phone}</span>}
        <span><Globe size={11} /> {d.short}</span>
      </div>
    </div>
  );
}

export default function FlyersPage() {
  const account = useAccount();
  const [tpl, setTpl] = useState(null);
  const [fmt, setFmt] = useState("hanger");
  const [theme, setTheme] = useState("brand");
  const [headline, setHeadline] = useState("Sparkling clean, done for you");
  const [offer, setOffer] = useState("$25 off your first clean");
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    supabase.from("quote_templates").select("logo_path, color, is_default").order("is_default", { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => setTpl(data || {}));
    setPhone(account.company.phone || "");
  }, [account]);

  const services = useMemo(() => (account ? offeredServices(account).map((s) => s.label) : []), [account]);
  useEffect(() => { if (services.length && !picked) setPicked(services.slice(0, 4)); }, [services, picked]);

  if (!account || (account.mode === "cloud" && !tpl)) return <div className="auth"><Loader2 className="spin" /></div>;
  const slug = account.company.booking_slug;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = slug ? `${origin}/book/${slug}` : origin;
  const short = url.replace(/^https?:\/\//, "");
  const qr = qrSvg(url, 600);
  const brand = (tpl && tpl.color) || "#2563eb";
  const th = theme === "brand" ? { a: shade(brand, 0.45), b: brand, ink: "#fff", hi: "#fde68a" } : THEMES.find((x) => x.key === theme);
  const f = FORMATS.find((x) => x.key === fmt);
  const d = { company: account.company.name, logo: tpl && tpl.logo_path ? mediaUrl(tpl.logo_path) : "", headline, offer, services: picked || [], phone, short };

  function downloadQr(kind) {
    const name = `${(account.company.name || "crewly").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-booking-qr`;
    if (kind === "svg") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([qrSvg(url, 1200)], { type: "image/svg+xml" }));
      a.download = `${name}.svg`;
      a.click();
      return;
    }
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 1200;
      c.getContext("2d").drawImage(img, 0, 0, 1200, 1200);
      c.toBlob((b) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = `${name}.png`;
        a.click();
      }, "image/png");
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(url, 1200))}`;
  }

  function print() {
    const [w, h] = f.size;
    let st = document.getElementById("fl-page-size");
    if (!st) { st = document.createElement("style"); st.id = "fl-page-size"; document.head.appendChild(st); }
    st.textContent = `@page { size: ${w}in ${h}in; margin: 0; } @media print { .fl-print .fl-art { width: ${w}in !important; height: ${h}in !important; } }`;
    window.print();
  }

  return (
    <div className="page fl">
      <header className="page-top"><h1 className="grow">QR codes &amp; flyers</h1></header>
      {!slug && (
        <section className="panel fl-warn">
          <p><b>Turn on your booking link first.</b> The QR code should send people to your instant-price booking page.</p>
          <Link href="/pricing" className="primary slim">Set up booking</Link>
        </section>
      )}

      <section className="panel fl-qrbox">
        <div className="fl-qr-big" dangerouslySetInnerHTML={{ __html: qrSvg(url, 220) }} />
        <div className="fl-qr-side">
          <h2><QrCode size={18} /> Your booking QR</h2>
          <p className="muted small">Scans straight to <b>{short}</b>. Put it on yard signs, door hangers, your truck and business cards.</p>
          <div className="fl-dl">
            <button className="primary slim" onClick={() => downloadQr("png")}><Download size={15} /> PNG</button>
            <button className="ghost slim" onClick={() => downloadQr("svg")}><Download size={15} /> SVG (for print shops)</button>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2><Sparkles size={18} style={{ verticalAlign: -3 }} /> Make a flyer</h2>
        <div className="segx fl-formats">
          {FORMATS.map((x) => <button key={x.key} className={fmt === x.key ? "on" : ""} onClick={() => setFmt(x.key)}>{x.label}</button>)}
        </div>
        <div className="fl-grid">
          <div className="fl-preview fl-print">
            <Design f={f} t={th} d={d} qr={qr} />
            <p className="muted small fl-size">{f.note}</p>
          </div>
          <div className="fl-edit">
            <label className="field"><span>Headline</span><input value={headline} maxLength={60} onChange={(e) => setHeadline(e.target.value)} /></label>
            <label className="field"><span>Offer (optional)</span><input value={offer} maxLength={60} placeholder="e.g. Free gutter check with any window clean" onChange={(e) => setOffer(e.target.value)} /></label>
            <label className="field"><span>Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            <p className="pr-h">Services on it</p>
            <div className="hl-colors">
              {services.map((sv) => {
                const on = (picked || []).includes(sv);
                return <button key={sv} className={on ? "on" : ""} onClick={() => setPicked(on ? picked.filter((x) => x !== sv) : [...(picked || []), sv])}>{sv}</button>;
              })}
            </div>
            <p className="pr-h">Colours</p>
            <div className="fl-themes">
              {THEMES.map((x) => {
                const c = x.key === "brand" ? { a: shade(brand, 0.45), b: brand } : x;
                return <button key={x.key} className={theme === x.key ? "on" : ""} onClick={() => setTheme(x.key)} title={x.label} style={{ background: `linear-gradient(135deg, ${c.a}, ${c.b})` }} aria-label={x.label} />;
              })}
            </div>
            <button className="primary fl-printbtn" onClick={print}><Printer size={18} /> Print or save as PDF</button>
            <p className="muted small">Tip: print at home on card stock, or save as PDF and send it to a print shop (Staples, Vistaprint).</p>
          </div>
        </div>
      </section>
    </div>
  );
}
