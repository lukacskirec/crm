"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, Check, LocateFixed, CalendarDays, Leaf, Sparkle, AlertTriangle } from "lucide-react";
import { ESRI_TILES, ESRI_ATTRIBUTION, ESRI_MAX_ZOOM, mPerTilePx } from "@/lib/aerial";
import { photoDates, waybackTiles } from "@/lib/wayback";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const START_FT = 250; // starts wide enough for a whole lot; pinch in or out from there
const MIN_FT = 60;
const MAX_FT = 1500;
// metres per screen pixel in Mapbox GL (512-px world at zoom 0)
const mPerCssPx = (lat, z) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** z);
const BLURRY_M = 0.4; // photos coarser than this (metres per pixel) look blurry up close
const SAVED_PX = 1280; // the design picture's width

// the photo date with the most detail (smallest metres per pixel), when Esri says
const sharpestOf = (dates) => { const l = (dates || []).filter((d) => d.res); return l.length > 1 ? l.reduce((a, b) => (b.res < a.res ? b : a)) : null; };

// Full-screen satellite map (Esri, the same photos as the door map) with a square in the middle: pinch and drag
// until the whole property is in the square, then "Use this view" hands back { lng, lat, widthM } for that square.
export default function SatelliteFramer({ at, onUse, onClose }) {
  const box = useRef(null);
  const frame = useRef(null);
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [widthFt, setWidthFt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // older photos (Esri Wayback): null while looking, [] when there are none (or it can't be reached: button hidden)
  const [dates, setDates] = useState(null);
  const [photo, setPhoto] = useState(null); // the picked older photo, null = the current one
  const [datesOpen, setDatesOpen] = useState(false);

  const view = () => {
    const map = mapRef.current;
    if (!map || !frame.current) return null;
    const size = frame.current.getBoundingClientRect().width;
    const c = map.getCenter();
    return { lng: c.lng, lat: c.lat, widthM: size * mPerCssPx(c.lat, map.getZoom()), ...(photo ? { release: photo.release, taken: photo.taken } : {}) };
  };

  useEffect(() => {
    let map;
    let dead = false;
    (async () => {
      try {
        const mapboxgl = (await import("mapbox-gl")).default;
        if (dead || !box.current || !frame.current) return;
        if (TOKEN) mapboxgl.accessToken = TOKEN;
        const size = frame.current.getBoundingClientRect().width || 300;
        // zoom where the square is START_FT across, and the limits for MIN_FT … MAX_FT
        const zFor = (ft) => Math.log2((40075016.686 * Math.cos((at.lat * Math.PI) / 180) * size) / (512 * ft * 0.3048));
        map = new mapboxgl.Map({
          container: box.current,
          style: {
            version: 8,
            sources: { imagery: { type: "raster", tiles: [ESRI_TILES], tileSize: 256, maxzoom: ESRI_MAX_ZOOM, attribution: ESRI_ATTRIBUTION } },
            layers: [{ id: "imagery", type: "raster", source: "imagery", paint: { "raster-fade-duration": 120 } }],
          },
          center: [at.lng, at.lat], zoom: zFor(START_FT), minZoom: zFor(MAX_FT), maxZoom: zFor(MIN_FT),
          dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false,
        });
        map.touchZoomRotate.disableRotation();
        mapRef.current = map;
        const measure = () => { const v = view(); if (v) setWidthFt(Math.round(v.widthM * 3.28084)); };
        map.on("load", () => { map.resize(); setReady(true); measure(); });
        map.on("move", measure);
      } catch {
        setErr("Couldn't load the map. Check your signal and try again.");
      }
    })();
    photoDates(at.lng, at.lat).then((l) => { if (!dead) setDates(l.length > 1 ? l : []); }).catch(() => { if (!dead) setDates([]); });
    return () => { dead = true; if (map) map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function use() {
    const v = view();
    if (!v) return;
    setBusy(true); setErr("");
    try { await onUse(v); } catch (x) { setErr(x.message || "Couldn't make the design."); setBusy(false); }
  }

  // switch the map to another photo straight away
  function usePhoto(p) {
    setPhoto(p); setDatesOpen(false);
    const map = mapRef.current;
    if (!map) return;
    const tiles = [p ? waybackTiles(p.release) : ESRI_TILES];
    const src = map.getSource("imagery");
    if (src && src.setTiles) src.setTiles(tiles);
    else if (src) { map.removeLayer("imagery"); map.removeSource("imagery"); map.addSource("imagery", { type: "raster", tiles, tileSize: 256, maxzoom: ESRI_MAX_ZOOM }); map.addLayer({ id: "imagery", type: "raster", source: "imagery" }); }
  }

  const recenter = () => mapRef.current && mapRef.current.easeTo({ center: [at.lng, at.lat] });

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="sf" role="dialog" aria-label="Frame the property">
      <div className="sf-map" ref={box} />
      <div className="sf-mask" aria-hidden="true"><div className="sf-frame" ref={frame}><i /><i /><i /><i /></div></div>
      <div className="sf-top">
        <button type="button" className="sf-round" onClick={onClose} aria-label="Cancel"><X size={22} /></button>
        <p><b>Fit the whole property in the square</b><span>Pinch to zoom, drag to move{widthFt ? ` · about ${widthFt} ft across` : ""}</span></p>
        <button type="button" className="sf-round" onClick={recenter} aria-label="Back to the address"><LocateFixed size={20} /></button>
      </div>
      <div className="sf-bottom">
        {err && <p className="auth-msg">{err}</p>}
        {(() => {
          // how sharp it will be: the photo's own detail (from Esri's records) and how far the square enlarges it
          const cur = photo || (dates && dates[0]) || null;
          const sharpest = dates && dates.length > 1 ? dates.filter((d) => d.res).reduce((a, b) => (b.res < a.res ? b : a), dates.find((d) => d.res) || dates[0]) : null;
          const blurry = cur && cur.res && cur.res > BLURRY_M;
          const enlarged = widthFt && at ? (mPerTilePx(at.lat, ESRI_MAX_ZOOM) * SAVED_PX) / (widthFt / 3.28084) : 0;
          if (blurry) return (
            <p className="sf-hint" role="status" data-act="blurry">
              <AlertTriangle size={15} /><span>This photo is blurry here ({Math.round(cur.res * 100)} cm per pixel).{sharpest && sharpest !== cur && sharpest.res < cur.res ? <> Try another photo date: <b>{sharpest === dates[0] ? "Current photo" : sharpest.label}</b> is the sharpest.</> : " Try another photo date."}</span>
            </p>
          );
          if (enlarged > 4.5) return (
            <p className="sf-hint" role="status" data-act="too-close">
              <AlertTriangle size={15} /><span>Zoomed in past the photo&rsquo;s detail, so it&rsquo;ll look soft. Zoom out a little for a sharper picture.</span>
            </p>
          );
          return null;
        })()}
        {dates && dates.length > 0 && (
          <div className="sf-dates-wrap">
            {datesOpen && (
              <div className="sf-dates glass" role="listbox" aria-label="Photo date">
                <button role="option" aria-selected={!photo} className={!photo ? "on" : ""} onClick={() => usePhoto(null)} data-act="photo-current">
                  <b>Current photo</b>{dates[0] && dates[0].taken ? <em>{dates[0].label}</em> : null}
                  {sharpestOf(dates) === dates[0] && <span className="sf-sharp" data-act="sharpest"><Sparkle size={12} /> Sharpest</span>}
                  {dates[0] && dates[0].res ? <em>{Math.round(dates[0].res * 100)} cm</em> : null}
                </button>
                {dates.slice(1).map((d) => (
                  <button key={d.release} role="option" aria-selected={photo && photo.release === d.release} className={photo && photo.release === d.release ? "on" : ""} onClick={() => usePhoto(d)} data-act="photo-date">
                    <b>{d.label}</b>
                    {d.leavesOff && <span className="sf-leaf"><Leaf size={12} /> Leaves off: better under trees</span>}
                    {sharpestOf(dates) === d && <span className="sf-sharp" data-act="sharpest"><Sparkle size={12} /> Sharpest</span>}
                    {d.res ? <em>{Math.round(d.res * 100)} cm</em> : null}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="sf-date-btn glass" onClick={() => setDatesOpen((o) => !o)} aria-expanded={datesOpen} data-act="photo-dates">
              <CalendarDays size={16} /> Photo: {photo ? photo.label : "current"}{photo && photo.leavesOff ? " · leaves off" : ""}
            </button>
          </div>
        )}
        <button type="button" className="primary sf-use" onClick={use} disabled={!ready || busy}>
          {busy || !ready ? <Loader2 size={18} className="spin" /> : <Check size={18} />} {busy ? "Saving the photo…" : "Use this view"}
        </button>
        <span className="sf-attr">{ESRI_ATTRIBUTION}{photo ? ` · Photo: ${photo.label}` : ""}</span>
      </div>
    </div>,
    document.body,
  );
}
