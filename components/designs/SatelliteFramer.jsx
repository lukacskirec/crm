"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, Check, LocateFixed } from "lucide-react";
import { ESRI_TILES, ESRI_ATTRIBUTION, ESRI_MAX_ZOOM } from "@/lib/aerial";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const START_FT = 250; // starts wide enough for a whole lot; pinch in or out from there
const MIN_FT = 60;
const MAX_FT = 1500;
// metres per screen pixel in Mapbox GL (512-px world at zoom 0)
const mPerCssPx = (lat, z) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** z);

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

  const view = () => {
    const map = mapRef.current;
    if (!map || !frame.current) return null;
    const size = frame.current.getBoundingClientRect().width;
    const c = map.getCenter();
    return { lng: c.lng, lat: c.lat, widthM: size * mPerCssPx(c.lat, map.getZoom()) };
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
    return () => { dead = true; if (map) map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function use() {
    const v = view();
    if (!v) return;
    setBusy(true); setErr("");
    try { await onUse(v); } catch (x) { setErr(x.message || "Couldn't make the design."); setBusy(false); }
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
        <button type="button" className="primary sf-use" onClick={use} disabled={!ready || busy}>
          {busy || !ready ? <Loader2 size={18} className="spin" /> : <Check size={18} />} {busy ? "Saving the photo…" : "Use this view"}
        </button>
        <span className="sf-attr">{ESRI_ATTRIBUTION}</span>
      </div>
    </div>,
    document.body,
  );
}
