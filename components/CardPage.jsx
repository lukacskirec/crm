"use client";

import { useEffect, useState } from "react";
import { Loader2, Phone, MessageSquare, Mail, CalendarCheck, Star, UserPlus, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { mediaUrl } from "@/lib/quoteBuilder";

// The public digital business card at /card/<code>.
export default function CardPage({ code }) {
  const [c, setC] = useState(undefined);
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    if (!supabase) return setC(null);
    supabase.rpc("get_card", { p_code: code }).then(({ data, error }) => setC(error ? null : data));
  }, [code]);

  if (c === undefined) return <div className="cp cp-center"><Loader2 className="spin" size={28} /></div>;
  if (!c) return <div className="cp cp-center"><div className="cp-missing"><h1>Card not found</h1><p>This card link isn&rsquo;t active.</p></div></div>;

  const tel = (c.phone || "").replace(/[^\d+]/g, "");
  const first = (c.name || "").split(" ")[0];

  function saveContact() {
    const v = [
      "BEGIN:VCARD", "VERSION:3.0",
      `FN:${c.name}`, `ORG:${c.company}`, c.title ? `TITLE:${c.title}` : "",
      tel ? `TEL;TYPE=CELL:${tel}` : "", c.email ? `EMAIL:${c.email}` : "",
      c.booking_slug ? `URL:${window.location.origin}/book/${c.booking_slug}` : `URL:${window.location.href}`,
      "END:VCARD",
    ].filter(Boolean).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([v], { type: "text/vcard" }));
    a.download = `${(c.name || "contact").replace(/[^a-z0-9]+/gi, "-")}.vcf`;
    a.click();
  }

  return (
    <div className="cp" style={{ "--brand": c.color || "#2563eb" }}>
      <div className="cp-banner">
        {c.logo_path ? <img className="cp-logo" src={mediaUrl(c.logo_path)} alt={c.company} /> : <span className="cp-co">{c.company}</span>}
      </div>
      <main className="cp-main">
        <div className="cp-avatar">
          {c.photo ? <img src={mediaUrl(c.photo)} alt={c.name} /> : <span>{(c.name || "?").split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>}
        </div>
        <h1>{c.name}</h1>
        <p className="cp-title">{[c.title, c.company].filter(Boolean).join(" · ")}</p>
        {c.rating && (
          <p className="cp-rating">
            {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={18} fill={i <= Math.round(c.rating) ? "#facc15" : "none"} color="#facc15" />)}
            <b>{Number(c.rating).toFixed(1)}</b> <span>({c.votes} review{c.votes === 1 ? "" : "s"})</span>
          </p>
        )}
        {c.bio && <p className="cp-bio">{c.bio}</p>}

        <div className="cp-actions">
          {c.booking_slug && <a className="cp-book" href={`/book/${c.booking_slug}`}><CalendarCheck size={20} /> Get a price &amp; book online</a>}
          <div className="cp-row">
            {tel && <a href={`tel:${tel}`}><Phone size={18} /> Call</a>}
            {tel && <a href={`sms:${tel}`}><MessageSquare size={18} /> Text</a>}
            {c.email && <a href={`mailto:${c.email}`}><Mail size={18} /> Email</a>}
            <button onClick={saveContact}><UserPlus size={18} /> Save</button>
          </div>
        </div>

        {(c.photos || []).length > 0 && (
          <section className="cp-work">
            <h2>Our work</h2>
            <div className="cp-grid">
              {c.photos.map((p, i) => (
                <button key={p.path} onClick={() => setZoom(p)} style={{ animationDelay: `${i * 70}ms` }}>
                  <img src={mediaUrl(p.path)} alt={p.label || "Our work"} loading="lazy" />
                  {p.label && <span>{p.label}</span>}
                </button>
              ))}
            </div>
          </section>
        )}
        <p className="cp-foot">Hi, I&rsquo;m {first}. Thanks for chatting at the door! · <a href="/privacy">Privacy</a></p>
      </main>
      {zoom && (
        <div className="cp-zoom" onClick={() => setZoom(null)}>
          <button className="icon-plain" aria-label="Close"><X size={26} /></button>
          <img src={mediaUrl(zoom.path)} alt={zoom.label || ""} />
          {zoom.label && <p>{zoom.label}</p>}
        </div>
      )}
    </div>
  );
}
