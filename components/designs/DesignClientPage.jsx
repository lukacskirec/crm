"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Minus, Maximize, FileText, MapPin, Droplets, Download, FileDown } from "lucide-react";
import { supabase } from "@/lib/supabase";
import DesignSvg from "@/components/DesignSvg";
import { HEAD_TYPES, countDesign, satelliteUrl } from "@/lib/designs";
import { mediaUrl } from "@/lib/quoteBuilder";
import RenderOverlay, { ZoneLegend } from "@/components/designs/RenderOverlay";
import { clientPictureBlob, clientPdfBlob } from "@/lib/clientCopy";
import { saveFile } from "@/lib/designSheet";

const money = (n, c = "CAD") => new Intl.NumberFormat("en-CA", { style: "currency", currency: c, maximumFractionDigits: 2 }).format(Number(n) || 0);

// The client's sprinkler layout page: /d/<token>. No sign-in, nothing to change, no costs.
export default function DesignClientPage({ token }) {
  const [page, setPage] = useState(undefined);
  const [baseUrl, setBaseUrl] = useState("");
  const [renderUrl, setRenderUrl] = useState("");
  const [sheetUrl, setSheetUrl] = useState("");
  const [zone, setZone] = useState(null);
  const [saving, setSaving] = useState(""); // "pic" | "pdf"
  const [saveErr, setSaveErr] = useState("");
  async function saveCopy(kind) {
    setSaving(kind); setSaveErr("");
    try {
      const args = { page, renderUrl, baseUrl, logoUrl: page.template && page.template.logo_path ? mediaUrl(page.template.logo_path) : "" };
      const { blob, name } = kind === "pdf" ? await clientPdfBlob(args) : await clientPictureBlob(args);
      await saveFile(blob, name);
    } catch (e) { setSaveErr(e.message || "Couldn't make your copy. Try again."); }
    setSaving("");
  }

  useEffect(() => {
    (async () => {
      if (!supabase) { setPage(null); return; }
      // the company opening its own link (to preview) doesn't count as the client opening it
      const { data: s } = await supabase.auth.getSession().catch(() => ({ data: {} }));
      const { data, error } = await supabase.rpc("design_page", { p_token: token, p_track: !(s && s.session) });
      if (error || !data) { setPage(null); return; }
      setPage(data);
      const b = data.base || {};
      // the clean base picture when the design uses it (needs database update 066 for visitors), otherwise the photo
      let cleanUrl = "";
      if (b.clean && b.clean.path && b.useClean !== false) {
        const { data: u } = await supabase.storage.from("property-photos").createSignedUrl(b.clean.path, 60 * 60 * 6);
        if (u && u.signedUrl) cleanUrl = u.signedUrl;
      }
      if (cleanUrl) setBaseUrl(cleanUrl);
      else if (b.source === "satellite") setBaseUrl(satelliteUrl(b));
      else if (b.path) { const { data: u } = await supabase.storage.from("property-photos").createSignedUrl(b.path, 60 * 60 * 6); if (u) setBaseUrl(u.signedUrl); }
      if (data.render_path) { const { data: u } = await supabase.storage.from("property-photos").createSignedUrl(data.render_path, 60 * 60 * 6); if (u) setRenderUrl(u.signedUrl); }
      if (data.sheet_path) { const { data: u } = await supabase.storage.from("property-photos").createSignedUrl(data.sheet_path, 60 * 60 * 6); if (u) setSheetUrl(u.signedUrl); }
    })();
  }, [token]);

  if (page === undefined) return <div className="rp"><Loader2 className="spin" /></div>;
  if (!page) return <div className="rp"><div className="rp-card glass"><h1>Link not found</h1><p className="muted">This layout link has expired or was turned off. Ask your contractor for a new one.</p></div></div>;

  const t = page.template;
  const base = page.base || { w: 1000, h: 1000 };
  const data = page.data || { zones: [], heads: [], parts: [], pipes: [] };
  const c = countDesign(data, base);
  const zones = (data.zones || []).filter((z) => (data.heads || []).some((h) => h.zone === z.id) || (data.pipes || []).some((p) => p.zone === z.id));
  const parts = [
    ...Object.keys(HEAD_TYPES).filter((k) => c.byType[k]).map((k) => [c.byType[k], c.byType[k] === 1 ? HEAD_TYPES[k].label : HEAD_TYPES[k].plural]),
    c.valvesTotal && [c.valvesTotal, `Zone valve${c.valvesTotal === 1 ? "" : "s"}${c.parts.valvebox ? ` in ${c.parts.valvebox} valve box${c.parts.valvebox === 1 ? "" : "es"}` : ""}`],
    c.parts.controller && [c.parts.controller, "Controller (timer)"],
    c.parts.backflow && [c.parts.backflow, "Backflow preventer"],
    c.parts.water && [c.parts.water, "Water source tie-in"],
    c.mainFt && [`~${c.mainFt} ft`, "Main line pipe"],
    c.lateralFt && [`~${c.lateralFt} ft`, "Lateral pipe"],
    c.dripFt && [`~${c.dripFt} ft`, "Drip line"],
  ].filter(Boolean);

  return (
    <div className="rp dc">
      <div className="rp-card glass dc-card" style={t && t.color ? { "--rv-brand": t.color } : undefined}>
        {t && t.logo_path ? <img className="rvp-logo" src={mediaUrl(t.logo_path)} alt={page.company} /> : <p className="rp-co">{page.company}</p>}
        <h1>Your sprinkler layout</h1>
        <p className="muted dc-who">{page.client}{page.address ? <><br /><MapPin size={13} /> {page.address}</> : null}</p>

        {sheetUrl ? (
          <figure className="dc-render dc-sheet">
            <a href={sheetUrl} target="_blank" rel="noreferrer" aria-label="Open the plan sheet full size"><img src={sheetUrl} alt="Your sprinkler plan: the picture, zones and parts" /></a>
            <figcaption>Tap to open it full size. The AI picture is for illustration; the exact layout is in the drawing below.</figcaption>
          </figure>
        ) : renderUrl && (
          <figure className="dc-render">
            <RenderOverlay src={renderUrl} alt="How your yard will look with the sprinkler system" data={data} base={base}
              labels={!data.renderOpts || data.renderOpts.labels !== false} coverage={!data.renderOpts || data.renderOpts.coverage !== false}
              pipes={!!(data.renderOpts && data.renderOpts.pipes)}
              heads={data.renderOpts ? data.renderOpts.heads : undefined}
              property={data.renderOpts ? data.renderOpts.property : undefined} propertyLook={(data.renderOpts && data.renderOpts.propertyLook) || "crop"} />
            <ZoneLegend data={data} />
            <figcaption>AI picture for illustration. The exact layout is in the drawing below.</figcaption>
          </figure>
        )}

        <div className="dc-copy" role="group" aria-label="Keep a copy">
          <button className="primary-sm" onClick={() => saveCopy("pic")} disabled={!!saving} data-act="client-save">{saving === "pic" ? <Loader2 size={15} className="spin" /> : <Download size={15} />} Save a copy</button>
          <button className="ghost-sm" onClick={() => saveCopy("pdf")} disabled={!!saving} data-act="client-pdf">{saving === "pdf" ? <Loader2 size={15} className="spin" /> : <FileDown size={15} />} Download PDF</button>
        </div>
        {saveErr && <p className="auth-msg">{saveErr}</p>}

        <h2 className="dc-h">The exact layout</h2>
        {zones.length > 1 && (
          <div className="dc-zones" role="group" aria-label="Show one zone">
            <button className={zone ? "" : "on"} onClick={() => setZone(null)}>All zones</button>
            {zones.map((z) => <button key={z.id} className={zone === z.id ? "on" : ""} style={{ "--z": z.color }} onClick={() => setZone(zone === z.id ? null : z.id)}><i />{z.name}</button>)}
          </div>
        )}
        <Zoomable w={base.w} h={base.h}>
          {baseUrl ? <img src={baseUrl} alt="Aerial view of your property" width={base.w} height={base.h} draggable={false} /> : <div className="dz-noimg" />}
          <DesignSvg data={data} base={base} k={Math.max(base.w, base.h) / 700} focusZone={zone} />
        </Zoomable>
        {base.attribution && <p className="muted dz-attr">{base.attribution}</p>}
        <Legend />

        {parts.length > 0 && (
          <>
            <h2 className="dc-h">What&rsquo;s going in</h2>
            <ul className="dc-parts">{parts.map(([n, label]) => <li key={label}><b>{n}</b><span>{label}</span></li>)}</ul>
            {zones.length > 0 && <p className="muted small">{zones.length} watering zone{zones.length === 1 ? "" : "s"}, each on its own timer schedule.</p>}
          </>
        )}

        {page.quote && (
          <div className="dc-quote">
            <div><small>{page.quote.title || "Your quote"}</small><b>{money(page.quote.total, page.quote.currency)}</b></div>
            <a className="primary" href={`/q/${page.quote.token}`}><FileText size={17} /> {page.quote.status === "accepted" ? "View your quote" : "View & approve quote"}</a>
          </div>
        )}
        <p className="muted small dc-foot"><Droplets size={13} /> Designed by {page.company}</p>
      </div>
    </div>
  );
}

function Legend() {
  const row = (svg, label) => <li><svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">{svg}</svg>{label}</li>;
  return (
    <ul className="dc-legend">
      {row(<><path d="M11 11 L3 11 A8 8 0 0 1 19 11 Z" fill="#3b82f6" opacity=".35" /><circle cx="11" cy="11" r="4" fill="#fff" stroke="#3b82f6" strokeWidth="2" /><circle cx="11" cy="11" r="1.4" fill="#3b82f6" /></>, "Spray head")}
      {row(<><circle cx="11" cy="11" r="9" fill="#22c55e" opacity=".25" /><circle cx="11" cy="11" r="4" fill="#fff" stroke="#22c55e" strokeWidth="2" /><path d="M11 9 L13 12.5 L9 12.5 Z" fill="#22c55e" /></>, "Rotor head")}
      {row(<><line x1="2" y1="11" x2="20" y2="11" stroke="#1e3a8a" strokeWidth="6" strokeLinecap="round" /><line x1="3" y1="11" x2="19" y2="11" stroke="#93c5fd" strokeWidth="1.5" strokeDasharray="3 3" /></>, "Main line")}
      {row(<line x1="2" y1="11" x2="20" y2="11" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" />, "Lateral pipe")}
      {row(<><rect x="2" y="5" width="18" height="12" rx="3" fill="#166534" stroke="#fff" /><text x="11" y="14" textAnchor="middle" fontSize="7" fontWeight="800" fill="#fff">VB</text></>, "Valve box")}
      {row(<><rect x="4" y="4" width="14" height="14" rx="3" fill="#0f172a" stroke="#fff" /><text x="11" y="14.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">C</text></>, "Controller (timer)")}
      {row(<><rect x="4" y="4" width="14" height="14" rx="3" fill="#7c2d12" stroke="#fff" /><text x="11" y="14.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">B</text></>, "Backflow preventer")}
      {row(<><circle cx="11" cy="11" r="9" fill="#0369a1" stroke="#fff" /><path d="M11 5c-2.2 3-3.4 4.8-3.4 6.4a3.4 3.4 0 0 0 6.8 0C14.4 9.8 13.2 8 11 5z" fill="#fff" /></>, "Water source")}
    </ul>
  );
}

// pinch / drag / buttons to zoom the drawing
function Zoomable({ w, h, children }) {
  const box = useRef(null);
  const [v, setV] = useState(null);
  const pts = useRef(new Map());
  const last = useRef(null);
  const fit = () => {
    const r = box.current.getBoundingClientRect();
    const s = r.width / w;
    setV({ s, min: s, tx: 0, ty: 0 });
  };
  useEffect(() => { fit(); const on = () => fit(); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [w, h]);
  const zoomAt = (f, cx, cy) => setV((o) => {
    const s = Math.min(o.min * 8, Math.max(o.min, o.s * f));
    const wx = (cx - o.tx) / o.s;
    const wy = (cy - o.ty) / o.s;
    return clampV({ ...o, s, tx: cx - wx * s, ty: cy - wy * s });
  });
  const clampV = (o) => {
    const r = box.current.getBoundingClientRect();
    const minX = Math.min(0, r.width - w * o.s);
    const minY = Math.min(0, r.height - h * o.s);
    return { ...o, tx: Math.max(minX, Math.min(0, o.tx)), ty: Math.max(minY, Math.min(0, o.ty)) };
  };
  const down = (e) => { if (e.target.closest("button")) return; box.current.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, [e.clientX, e.clientY]); last.current = null; };
  const move = (e) => {
    if (!pts.current.has(e.pointerId)) return;
    const prev = pts.current.get(e.pointerId);
    pts.current.set(e.pointerId, [e.clientX, e.clientY]);
    const r = box.current.getBoundingClientRect();
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (last.current) zoomAt(d / last.current, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      last.current = d;
    } else if (v && v.s > v.min * 1.01) {
      setV((o) => clampV({ ...o, tx: o.tx + e.clientX - prev[0], ty: o.ty + e.clientY - prev[1] }));
    }
  };
  const up = (e) => { pts.current.delete(e.pointerId); last.current = null; };
  const zoomed = v && v.s > v.min * 1.01;
  return (
    <div className="dc-view" ref={box} style={{ aspectRatio: `${w} / ${h}`, touchAction: zoomed ? "none" : "pan-y pinch-zoom" }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onWheel={(e) => { if (!e.ctrlKey && !zoomed) return; e.preventDefault(); const r = box.current.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }}>
      {v && <div className="dc-world" style={{ width: w, height: h, transform: `translate(${v.tx}px, ${v.ty}px) scale(${v.s})` }}>{children}</div>}
      <div className="dc-zoom">
        <button onClick={() => { const r = box.current.getBoundingClientRect(); zoomAt(1.4, r.width / 2, r.height / 2); }} aria-label="Zoom in"><Plus size={17} /></button>
        <button onClick={() => { const r = box.current.getBoundingClientRect(); zoomAt(1 / 1.4, r.width / 2, r.height / 2); }} aria-label="Zoom out"><Minus size={17} /></button>
        {zoomed && <button onClick={fit} aria-label="Show it all"><Maximize size={15} /></button>}
      </div>
    </div>
  );
}
