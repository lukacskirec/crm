"use client";

import { useEffect, useRef, useState } from "react";
import { sprayPath } from "@/lib/designs";
import { labelLayout } from "@/lib/designSheet";
import { DryShapes, LawnShapes, BedShapes, FenceLines } from "@/components/DesignSvg";

// The AI render with the app's own labels and spray coverage on top. Positions are picture pixels of the design's
// base photo, stretched to the render (the AI keeps the same framing). Labels are HTML so the text never stretches;
// drag one to move it (onMoveLabel(partId, [x, y]) when let go).
export default function RenderOverlay({ src, alt, data, base, labels = true, coverage = true, dry = false, onMoveLabel }) {
  const box = useRef(null);
  const [drag, setDrag] = useState(null); // { id, x, y }
  // on screen the labels are at least 11 px, so lay them out at the size they really show at
  const [shownW, setShownW] = useState(0);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setShownW(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const scale = shownW ? shownW / base.w : 0;
  const fsPic = scale ? Math.min(13, Math.max(11, (Math.max(base.w, base.h) / 52) * scale)) / scale : 0;
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z.color]));
  const col = (z) => zones[z] || "#94a3b8";
  const laid = labels && scale ? labelLayout(data, base, { fs: fsPic }).map((l) => (drag && drag.id === l.id ? { ...l, x: drag.x, y: drag.y } : l)) : [];

  const toPic = (e) => {
    const r = box.current.getBoundingClientRect();
    return [Math.min(base.w, Math.max(0, ((e.clientX - r.left) / r.width) * base.w)), Math.min(base.h, Math.max(0, ((e.clientY - r.top) / r.height) * base.h))];
  };
  const down = (l) => (e) => {
    if (!onMoveLabel) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = toPic(e);
    setDrag({ id: l.id, x, y, dx: l.x - x, dy: l.y - y, moved: false });
  };
  const move = (e) => {
    if (!drag) return;
    const [x, y] = toPic(e);
    setDrag((d) => d && { ...d, x: x + d.dx, y: y + d.dy, moved: true });
  };
  const up = () => {
    if (drag && drag.moved && onMoveLabel) onMoveLabel(drag.id, [Math.round(drag.x), Math.round(drag.y)]);
    setDrag(null);
  };

  return (
    <div className="ro" ref={box} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img src={src} alt={alt} draggable={false} />
      {(coverage || dry || laid.length > 0) && (
        <svg className="ro-svg" viewBox={`0 0 ${base.w} ${base.h}`} preserveAspectRatio="none" aria-hidden="true">
          {dry && <LawnShapes data={data} k={Math.max(base.w, base.h) / 320} />}
          {dry && <BedShapes data={data} k={Math.max(base.w, base.h) / 320} />}
          {dry && <DryShapes data={data} k={Math.max(base.w, base.h) / 320} />}
          {dry && <FenceLines data={data} k={Math.max(base.w, base.h) / 320} />}
          {coverage && (data.heads || []).map((h) => (h.type === "drip"
            ? <circle key={h.id} cx={h.x} cy={h.y} r={h.r} fill={col(h.zone)} fillOpacity={0.3} stroke={col(h.zone)} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            : <path key={h.id} d={sprayPath(h)} fill={col(h.zone)} fillOpacity={0.28} stroke={col(h.zone)} strokeOpacity={0.95} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />))}
          {coverage && (data.heads || []).map((h) => <circle key={`d${h.id}`} cx={h.x} cy={h.y} r={Math.max(base.w, base.h) / 220} fill="#fff" stroke={col(h.zone)} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />)}
          {laid.map((l) => (
            <g key={l.id}>
              <line x1={l.px} y1={l.py} x2={l.x} y2={l.y} stroke="#fff" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
              <circle cx={l.px} cy={l.py} r={Math.max(base.w, base.h) / 160} fill="#fff" />
            </g>
          ))}
        </svg>
      )}
      {laid.map((l) => (
        <span key={l.id} className={`ro-label${onMoveLabel ? " movable" : ""}${drag && drag.id === l.id ? " dragging" : ""}`} data-part={l.type}
          style={{ left: `${(l.x / base.w) * 100}%`, top: `${(l.y / base.h) * 100}%`, fontSize: `${(l.fs * scale).toFixed(1)}px` }} onPointerDown={down(l)}
          title={onMoveLabel ? "Drag to move" : undefined}>{l.text}</span>
      ))}
    </div>
  );
}

// Zone colours, for under the render and on the client page.
export function ZoneLegend({ data }) {
  const used = (data.zones || []).filter((z) => (data.heads || []).some((h) => h.zone === z.id) || (data.pipes || []).some((p) => p.zone === z.id));
  if (!used.length) return null;
  return (
    <div className="ro-legend" aria-label="Zones">
      {used.map((z) => <span key={z.id}><i style={{ background: z.color }} />{z.name}</span>)}
    </div>
  );
}
