"use client";

import { useEffect, useMemo, useState } from "react";
import { Users, X, Copy, Check, Navigation, MessageSquareQuote } from "lucide-react";
import { distanceM, STATUS_BY_KEY } from "@/lib/statuses";
import { copyText } from "@/lib/pricing";

// "Hit the neighbors": after a sale, ring the houses around it on the map, list the doors still worth
// knocking, and give the rep the line ("we're doing your neighbour Tuesday").
const RADIUS = 150; // metres
const OFFERS = [
  { key: "20", label: "$20 off", text: "I can knock $20 off yours" },
  { key: "10p", label: "10% off", text: "I can give you 10% off" },
  { key: "addon", label: "Free add-on", text: "I'll throw in a free add-on" },
];
const TARGET = ["not_home", "come_back"];

function circle([lng, lat], metres, steps = 72) {
  const coords = [];
  const dLat = metres / 111320;
  const dLng = metres / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} };
}

function shortAddress(a) {
  return (a || "").split(",")[0] || "down the street";
}

function whenText(scheduledAt) {
  if (!scheduledAt) return "this week";
  const d = new Date(scheduledAt);
  if (Number.isNaN(d.getTime())) return "this week";
  const days = Math.round((d.setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1 && days < 7) return `on ${new Date(scheduledAt).toLocaleDateString("en-CA", { weekday: "long" })}`;
  return `on ${new Date(scheduledAt).toLocaleDateString("en-CA", { month: "long", day: "numeric" })}`;
}

export default function NeighborMode({ map, pin, pins, serviceLabel, onClose, onOpenPin, hidden }) {
  const [offer, setOffer] = useState("20");
  const [copied, setCopied] = useState(false);
  const center = useMemo(() => [pin.lng, pin.lat], [pin.lng, pin.lat]);

  const nearby = useMemo(() => {
    return pins
      .filter((p) => p.id !== pin.id)
      .map((p) => ({ ...p, dist: distanceM(center, [p.lng, p.lat]) }))
      .filter((p) => p.dist <= RADIUS)
      .sort((a, b) => a.dist - b.dist);
  }, [pins, pin.id, center]);
  const targets = nearby.filter((p) => TARGET.includes(p.status));
  const done = nearby.filter((p) => !TARGET.includes(p.status)).length;

  // Draw the ring and zoom to it. Re-drawn if the map style changes (satellite ↔ street).
  useEffect(() => {
    if (!map) return;
    const data = { type: "FeatureCollection", features: [circle(center, RADIUS)] };
    const draw = () => {
      if (!map.getSource("nb-zone")) map.addSource("nb-zone", { type: "geojson", data });
      else map.getSource("nb-zone").setData(data);
      if (!map.getLayer("nb-fill")) {
        const before = map.getLayer("clusters") ? "clusters" : undefined;
        map.addLayer({ id: "nb-fill", type: "fill", source: "nb-zone", paint: { "fill-color": "#22c55e", "fill-opacity": 0.13 } }, before);
        map.addLayer({ id: "nb-line", type: "line", source: "nb-zone", paint: { "line-color": "#4ade80", "line-width": 3, "line-dasharray": [2, 1.5] } }, before);
      }
    };
    draw();
    map.on("style.load", draw);
    const dLat = (RADIUS * 1.3) / 111320;
    const dLng = (RADIUS * 1.3) / (111320 * Math.cos((center[1] * Math.PI) / 180));
    map.fitBounds([[center[0] - dLng, center[1] - dLat], [center[0] + dLng, center[1] + dLat]], { padding: { top: 90, bottom: 320, left: 30, right: 30 }, duration: 900 });
    return () => {
      map.off("style.load", draw);
      try {
        if (map.getLayer("nb-line")) map.removeLayer("nb-line");
        if (map.getLayer("nb-fill")) map.removeLayer("nb-fill");
        if (map.getSource("nb-zone")) map.removeSource("nb-zone");
      } catch {}
    };
  }, [map, center]);

  const lastName = (pin.name || "").trim().split(/\s+/).slice(-1)[0];
  const who = lastName && pin.name.trim().includes(" ") ? `the ${lastName}s` : "your neighbour";
  const line = `Hi! We're doing ${serviceLabel ? `${serviceLabel.toLowerCase()} for ` : ""}${who} at ${shortAddress(pin.address)} ${whenText(pin.scheduledAt)}. Since we're already on your street, ${OFFERS.find((o) => o.key === offer).text}.`;

  async function copy() {
    if (await copyText(line)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }

  function walk() {
    const stops = targets.slice(0, 9).map((p) => `${p.lat},${p.lng}`);
    if (!stops.length) return;
    const dest = stops.pop();
    const url = `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${dest}${stops.length ? `&waypoints=${encodeURIComponent(stops.join("|"))}` : ""}`;
    window.open(url, "_blank", "noopener");
  }

  return (
    <div className={`nb glass ${hidden ? "hide" : ""}`} role="dialog" aria-label="Hit the neighbors">
      <button className="icon-plain nb-x" onClick={onClose} aria-label="Done with neighbors"><X size={20} /></button>
      <div className="nb-head">
        <span className="nb-icon"><Users size={20} /></span>
        <div>
          <b>Hit the neighbors</b>
          <span className="muted small">
            {nearby.length === 0 ? "No pins around yet. Tap houses in the green ring to add them." : `${targets.length} to knock · ${done} already done · within ${RADIUS} m`}
          </span>
        </div>
      </div>

      <div className="nb-line">
        <MessageSquareQuote size={16} />
        <p>&ldquo;{line}&rdquo;</p>
      </div>
      <div className="nb-offers">
        {OFFERS.map((o) => (
          <button key={o.key} className={offer === o.key ? "on" : ""} onClick={() => setOffer(o.key)}>{o.label}</button>
        ))}
        <button className="nb-copy" onClick={copy}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}</button>
      </div>

      {targets.length > 0 && (
        <>
          <ul className="nb-list">
            {targets.slice(0, 6).map((p) => (
              <li key={p.id}>
                <button onClick={() => onOpenPin(p.id)}>
                  <i style={{ background: STATUS_BY_KEY[p.status] ? STATUS_BY_KEY[p.status].color : "#999" }} />
                  <span>{shortAddress(p.address)}</span>
                  <em>{STATUS_BY_KEY[p.status] ? STATUS_BY_KEY[p.status].label : p.status} · {Math.round(p.dist)} m</em>
                </button>
              </li>
            ))}
          </ul>
          <button className="nb-walk" onClick={walk}><Navigation size={16} /> Walk them in Google Maps</button>
        </>
      )}
    </div>
  );
}
