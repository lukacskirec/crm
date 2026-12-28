"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, X, Camera, Satellite, Droplets, ChevronRight, ChevronLeft, FileText, Flower2, Fence, Snowflake, PencilLine } from "lucide-react";
import SketchStart from "@/components/designs/SketchStart";
import { STUDIOS, STUDIO_KEYS, blankStudioData, studioOf } from "@/lib/studios";
import StudioSvg from "@/components/designs/StudioSvg";
import DesignSvg from "@/components/DesignSvg";
import useKeyboardFit from "@/lib/useKeyboardFit";
import SatelliteFramer from "@/components/designs/SatelliteFramer";
import { aerialBase } from "@/lib/aerial";
import {
  listDesigns, createDesign, blankData, photoBase, geocodeAddress, hasMapbox, baseImageUrl, countDesign,
} from "@/lib/designs";
import DesignMenu from "@/components/designs/DesignMenu";
import RenderOverlay from "@/components/designs/RenderOverlay";
import { loadRenders, picturesOf } from "@/components/designs/designPictures";
import { supabase } from "@/lib/supabase";
import { createPortal } from "react-dom";
import { renderUrls } from "@/lib/designs";

// "Designs (n)" on the client's Work tab: sprinkler layouts for their job sites. Each one shows its best picture
// (plan sheet → the render picked → newest render → the drawing), with tabs for the others and a full-screen view.
export default function DesignsSection({ account, client, properties, canWrite }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [bases, setBases] = useState({}); // photo links for the drawings
  const [signed, setSigned] = useState({}); // plan sheet / render links by storage path
  const [renders, setRenders] = useState({});
  const [quotes, setQuotes] = useState({}); // quote titles by id
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [reload, setReload] = useState(0);
  const cloud = account.mode === "cloud";

  useEffect(() => {
    (async () => {
      const res = await listDesigns(account, client.id);
      if (res && res.error) { setErr(res.error); setList([]); return; }
      setList(res);
      const out = {};
      for (const d of res.slice(0, 12)) out[d.id] = await baseImageUrl(d.base);
      setBases(out);
      if (!cloud || !res.length) return;
      const rs = await loadRenders(res.map((d) => d.id));
      setRenders(rs);
      const paths = res.flatMap((d) => picturesOf(d, rs[d.id] || []).filter((x) => x.path).map((x) => x.path));
      if (paths.length) setSigned(await renderUrls(paths));
      const qids = [...new Set(res.map((d) => d.quote_id).filter(Boolean))];
      if (qids.length) {
        const { data: qs } = await supabase.from("quotes").select("id, title").in("id", qids);
        setQuotes(Object.fromEntries((qs || []).map((q) => [q.id, q.title || "Quote"])));
      }
    })();
  }, [account, client.id, reload, cloud]);

  const siteName = (pid) => { const p = properties.find((x) => x.id === pid); return p ? p.label || p.address : ""; };

  return (
    <section className="panel">
      <div className="sec-head">
        <h2><Droplets size={17} style={{ verticalAlign: -3, marginRight: 6 }} />Designs{list && <span className="sec-count">({list.length})</span>}</h2>
        {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={15} /> New design</button>}
      </div>
      {err && <p className="muted small">{err}</p>}
      {list === null ? <Loader2 className="spin" size={18} /> : list.length === 0 ? (
        !err && <p className="muted small dz-empty">No designs yet. Draw a sprinkler layout, landscaping, a fence or deck, or Christmas lights on a photo or a satellite view.</p>
      ) : (
        <ul className="dz-list">
          {list.map((d) => (
            <DesignRow key={d.id} account={account} d={d} client={client} canWrite={canWrite} site={siteName(d.property_id)}
              pics={picturesOf(d, renders[d.id] || [])} signed={signed} baseUrl={bases[d.id]} quoteTitle={d.quote_id ? quotes[d.quote_id] : null}
              onView={(items, at) => setViewing({ items, at, title: d.name })} onChanged={() => setReload((n) => n + 1)} />
          ))}
        </ul>
      )}
      {viewing && <PictureViewer items={viewing.items} start={viewing.at} title={viewing.title} onClose={() => setViewing(null)} />}
      {adding && <NewDesignSheet account={account} client={client} properties={properties} onClose={() => setAdding(false)} />}
    </section>
  );
}

function DesignRow({ account, d, client, canWrite, site, pics, signed, baseUrl, quoteTitle, onView, onChanged }) {
  const [tab, setTab] = useState(0); // which picture the thumbnail shows (0 = the best one)
  const c = countDesign(d.data, d.base);
  const kind = studioOf(d), Icon = STUDIO_ICON[kind];
  const items = pics.map((p) => (p.kind === "drawing" ? { ...p, design: d, baseUrl } : { ...p, design: d, url: signed[p.path] }));
  const cur = items[Math.min(tab, items.length - 1)];
  const hasRender = pics.some((p) => p.kind === "render");
  const hasSheet = pics.some((p) => p.kind === "sheet");
  return (
    <li className="dz-row-item dz-row-pics">
      <div className="dz-pic-col">
        <button type="button" className={`dz-thumb dz-pic-thumb${cur.kind === "drawing" ? "" : " img"}`} onClick={() => onView(items, Math.min(tab, items.length - 1))}
          style={cur.kind === "drawing" ? { aspectRatio: `${d.base.w} / ${d.base.h}` } : undefined} aria-label={`Open the ${cur.label.toLowerCase()} for ${d.name} full screen`} data-act="open-picture">
          {cur.kind === "drawing"
            ? <>{baseUrl && <img src={baseUrl} alt="" loading="lazy" />}{kind !== "sprinkler" ? <StudioSvg data={d.data} base={d.base} kind={kind} thumb /> : d.data && d.data.zones && <DesignSvg data={d.data} base={d.base} k={Math.max(d.base.w, d.base.h) / 260} />}</>
            : cur.url ? <img src={cur.url} alt="" loading="lazy" /> : <Loader2 className="spin" size={16} />}
        </button>
        {items.length > 1 && (
          <div className="dz-pic-tabs" role="tablist" aria-label="Pictures">
            {[...items].sort((a, b) => ["drawing", "render", "sheet"].indexOf(a.kind) - ["drawing", "render", "sheet"].indexOf(b.kind)).map((it) => {
              const i = items.indexOf(it);
              return <button key={it.kind} role="tab" aria-selected={i === tab} className={i === tab ? "on" : ""} onClick={() => setTab(i)} data-tab={it.kind}>{it.label}</button>;
            })}
          </div>
        )}
      </div>
      <Link href={`/designs/${d.id}`}>
        <div className="grow">
          <span className="ds-name"><b>{d.name}</b><em className={`ds-type ds-type-${kind}`} data-act="type-tag"><Icon size={11} /> {STUDIOS[kind].short}</em></span>
          <span className="muted small">{[site, ...(kind === "sprinkler" ? [`${c.heads} heads`, `${(d.data.zones || []).length} zones`] : [`${(d.data.shapes || []).length} items`])].filter(Boolean).join(" · ")}</span>
          <span className="muted small">Updated {new Date(d.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
          {(hasRender || hasSheet || quoteTitle) && (
            <span className="ds-badges">
              {hasRender && <em className="ds-b ai">AI render</em>}
              {hasSheet && <em className="ds-b sheet">Plan sheet</em>}
            </span>
          )}
        </div>
        <ChevronRight size={18} className="muted" />
      </Link>
      {quoteTitle && <Link className="ds-b quote dz-onquote" href={`/quotes/${d.quote_id}`} data-act="on-quote"><FileText size={11} /> On quote: {quoteTitle}</Link>}
      <DesignMenu account={account} design={d} clientName={client.name} canWrite={canWrite} onChanged={onChanged} />
    </li>
  );
}

// Full screen: the drawing, the AI render (with its labels and coverage) and the plan sheet. Swipe or use the arrows.
function PictureViewer({ items, start = 0, title, onClose }) {
  const [i, setI] = useState(start);
  const touch = useRef(null);
  const go = (n) => setI((cur) => (cur + n + items.length) % items.length);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const it = items[i];
  const d = it.design;
  return createPortal(
    <div className="sv" role="dialog" aria-label={`${title}: ${it.label}`} onClick={onClose}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }}>
      <button className="sf-round sv-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
      <div className="sv-body" onClick={(e) => e.stopPropagation()}>
        {it.kind === "drawing"
          ? <div className="sv-drawing" style={{ aspectRatio: `${d.base.w} / ${d.base.h}` }}>{it.baseUrl && <img src={it.baseUrl} alt="" />}{studioOf(d) !== "sprinkler" ? <StudioSvg data={d.data} base={d.base} kind={studioOf(d)} /> : <DesignSvg data={d.data} base={d.base} k={Math.max(d.base.w, d.base.h) / 520} />}</div>
          : it.kind === "render" && it.url && studioOf(d) !== "sprinkler" ? <img src={it.url} alt="AI render" />
          : it.kind === "render" && it.url ? (
            <div className="sv-render"><RenderOverlay src={it.url} alt="AI render" data={d.data} base={d.base}
              labels={!(d.data.renderOpts && d.data.renderOpts.labels === false)} coverage={!(d.data.renderOpts && d.data.renderOpts.coverage === false)} /></div>
          )
          : it.url ? <img src={it.url} alt={it.label} /> : <Loader2 className="spin" />}
      </div>
      {items.length > 1 && (
        <div className="sv-nav" onClick={(e) => e.stopPropagation()}>
          <button className="sf-round" onClick={() => go(-1)} aria-label="Previous picture"><ChevronLeft size={20} /></button>
          <span>{it.label} · {i + 1} of {items.length}</span>
          <button className="sf-round" onClick={() => go(1)} aria-label="Next picture" data-act="next-picture"><ChevronRight size={20} /></button>
        </div>
      )}
    </div>,
    document.body,
  );
}

// the Design Studio types, with the last one used first
export const STUDIO_ICON = { sprinkler: Droplets, landscape: Flower2, fencedeck: Fence, christmas: Snowflake };
export function lastStudio() { try { const k = localStorage.getItem("crewly_design_kind"); return STUDIO_KEYS.includes(k) ? k : "sprinkler"; } catch { return "sprinkler"; } }
export function studioOrder() { const l = lastStudio(); return [l, ...STUDIO_KEYS.filter((k) => k !== l)]; }
export function StudioTiles({ onPick, big = false }) {
  return (
    <div className={`ds-tiles${big ? " big" : ""}`} data-act="studio-tiles">
      {studioOrder().map((k) => {
        const S = STUDIOS[k], Icon = STUDIO_ICON[k];
        return (
          <button type="button" key={k} className={`ds-tile ds-tile-${k}`} onClick={() => onPick(k)} data-act={`studio-${k}`}>
            <i><Icon size={big ? 26 : 22} /></i><b>{S.label}</b><span>{S.blurb}</span>
          </button>
        );
      })}
    </div>
  );
}

export function NewDesignSheet({ account, client, properties, onClose, onBack, from, kind: kindIn, sketch: sketchIn = false }) {
  const router = useRouter();
  const [kind, setKind] = useState(kindIn || null);
  const sites = [
    ...properties.map((p) => ({ id: p.id, label: p.label || p.address || "Job site", address: p.address, lat: p.lat, lng: p.lng })),
    ...(client.address && !properties.some((p) => p.address === client.address) ? [{ id: null, label: `Billing: ${client.address}`, address: client.address }] : []),
  ];
  const [name, setName] = useState(kindIn ? STUDIOS[kindIn].defaultName : "Sprinkler layout");
  const [site, setSite] = useState(sites[0] || null);
  const [framing, setFraming] = useState(null); // { lng, lat } while picking the view
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sketching, setSketching] = useState(sketchIn); // Start from a drawing is open (straight away from the Designs page tile)
  const file = useRef(null);
  const kbFit = useKeyboardFit();
  const downOnBg = useRef(false);

  async function make(base) {
    const k = kind || "sprinkler";
    try { localStorage.setItem("crewly_design_kind", k); } catch { /* private mode */ }
    const d = await createDesign(account, {
      customer_id: client.id, property_id: site ? site.id : null, name: name.trim() || STUDIOS[k].defaultName, base, data: k === "sprinkler" ? blankData() : blankStudioData(k),
    });
    router.push(`/designs/${d.id}${from ? `?from=${from}` : ""}`);
  }

  async function fromPhoto(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = ""; // so picking the same photo again (after a problem) still works
    if (!f) return;
    setBusy("photo"); setErr("");
    try { await make(await photoBase(account, f)); }
    catch (x) { console.error("design photo", x); setErr(x.message || "Couldn't use that photo. Try another one."); setBusy(""); }
  }

  async function fromSatellite() {
    setBusy("sat"); setErr("");
    try {
      const at = site && site.lat && site.lng ? { lat: site.lat, lng: site.lng } : await geocodeAddress(site && site.address);
      if (!at) { setErr("Couldn't find that address on the map. Check the job site address, or use a photo."); setBusy(""); return; }
      setFraming(at); setBusy("");
    } catch (x) { setErr(x.message || "Couldn't find that address."); setBusy(""); }
  }

  return (
    <div className="dash-overlay" style={kbFit} onPointerDown={(e) => { downOnBg.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && downOnBg.current) onClose(); }}>
      <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New layout">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{!kind ? "New design" : kind === "sprinkler" ? "New sprinkler layout" : `New ${STUDIOS[kind].label.toLowerCase()}`}</h2>
        {onBack && <p className="muted small dz-for">For <b>{client.name}</b> · <button type="button" className="link" onClick={onBack}>Change client</button></p>}
        {!kind ? (
          <>
            <p className="muted small">What are you designing?</p>
            <StudioTiles onPick={(k) => { setKind(k); setName(STUDIOS[k].defaultName); }} />
          </>
        ) : (<>
        {!kindIn && <p className="muted small dz-for"><button type="button" className="link" onClick={() => setKind(null)} data-act="change-studio">{STUDIOS[kind].label} · change</button></p>}
        <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
        {sites.length > 0 && (
          <div className="field"><span>Job site</span>
            <div className="lead-chips">
              {sites.map((s) => (
                <button type="button" key={s.id || "billing"} className={site === s ? "on" : ""} onClick={() => setSite(s)}>{s.label}</button>
              ))}
            </div>
          </div>
        )}
        <div className="dz-new-opts">
          {kind !== "sprinkler" && kind !== "christmas" && (
            <button type="button" className={`dz-opt dz-opt-sketch${sketchIn ? " hot" : ""}`} onClick={() => setSketching(true)} disabled={!!busy} data-act="new-from-drawing">
              <PencilLine size={22} /><b>Start from a drawing</b><span>A pencil sketch of the yard: the AI asks what each thing is, then renders it</span>
            </button>
          )}
          <button type="button" className="dz-opt" onClick={() => file.current && file.current.click()} disabled={!!busy}>
            {busy === "photo" ? <Loader2 size={22} className="spin" /> : <Camera size={22} />}
            <b>{busy === "photo" ? "Getting your photo ready…" : "Photo"}</b><span>{kind === "sprinkler" ? "Take or upload a photo of the lawn" : "Take or upload a photo of the house or yard"}</span>
          </button>
          <button type="button" className="dz-opt" onClick={fromSatellite} disabled={!!busy || !hasMapbox() || !site || !site.address}>
            {busy === "sat" ? <Loader2 size={22} className="spin" /> : <Satellite size={22} />}
            <b>Satellite view</b><span>{!site || !site.address ? "Needs a job site address" : kind === "sprinkler" ? "Fit the whole property, with real distances in feet" : "A top-down plan of the property, with real sizes"}</span>
          </button>
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={fromPhoto} />
        {err && <p className="auth-msg" role="alert" data-act="new-design-err">{err}</p>}
        </>)}
      </div>
      {sketching && <SketchStart account={account} client={client} site={site} kind={kind} name={name} from={from} onClose={() => setSketching(false)} />}
      {framing && <SatelliteFramer at={framing} onClose={() => setFraming(null)} onUse={async (v) => make(await aerialBase(account, v))} />}
    </div>
  );
}
