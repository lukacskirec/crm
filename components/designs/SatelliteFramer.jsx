"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, Check, LocateFixed } from "lucide-react";
import { ftPerPx } from "@/lib/designs";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const OUT = 640; // the saved picture is 640×640 (×2 for sharp screens), see satelliteUrl in lib/designs.js
// Zoom that makes the square on screen (sizePx wide at map zoom z) match the saved 640 px picture.
export const staticZoom = (z, sizePx) => z - Math.log2(sizePx / OUT);

// Full-screen satellite map with a square in the middle: pinch and drag until the whole property is in the
// square, then "Use this view" saves exactly that square as the design's picture (same Mapbox imagery).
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
    const z = Math.min(22, Math.max(14, staticZoom(map.getZoom(), size)));
    return { lng: c.lng, lat: c.lat, zoom: Math.round(z * 100) / 100 };
  };

  useEffect(() => {
    let map;
    let dead = false;
    (async () => {
      try {
        const mapboxgl = (await import("mapbox-gl")).default;
        if (dead || !box.current) return;
        mapboxgl.accessToken = TOKEN;
        // start with about 160 ft across the square
        const size = Math.min(box.current.clientWidth, box.current.clientHeight) * 0.82;
        map = new mapboxgl.Map({
          container: box.current, style: "mapbox://styles/mapbox/satellite-v9", center: [at.lng, at.lat],
          zoom: 19.5 + Math.log2(size / OUT), maxZoom: 21.5, minZoom: 14,
          dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false,
        });
        map.touchZoomRotate.disableRotation();
        mapRef.current = map;
        const measure = () => { const v = view(); if (v) setWidthFt(Math.round(1280 * ftPerPx(v.lat, v.zoom))); };
        map.on("load", () => { setReady(true); measure(); });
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
    setBusy(true);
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
          {busy || !ready ? <Loader2 size={18} className="spin" /> : <Check size={18} />} Use this view
        </button>
      </div>
    </div>,
    document.body,
  );
}
