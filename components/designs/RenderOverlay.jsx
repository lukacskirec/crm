"use client";

import { useEffect, useRef, useState } from "react";
import { sprayPath } from "@/lib/designs";
import { labelLayout } from "@/lib/designSheet";
import { DryShapes, LawnShapes, BedShapes, FenceLines } from "@/components/DesignSvg";
import { pipeKind } from "@/lib/designs";
import { isDrip, dripHoles, DRIP_COLOR } from "@/lib/drip";
import { MAIN_COLOR, hasPipes, pipeLegend, legendText, legendCorner } from "@/lib/pipeOverlay";
import { propertyView, BLANK_COLOR } from "@/lib/property";
import { hasHeads, headsOn, markerRadius, markerLayout, headCard, headCounts, arrowFor } from "@/lib/headMarkers";
import { partEq, eqText } from "@/lib/equipment";

const PART_NAME = { controller: "Timer", valvebox: "Valve box", backflow: "Backflow", valve: "Zone valve", water: "Water source" };
const partCard = (p, data) => { const e = partEq(p, data); const t = e ? (e.legacy ? e.model : eqText(p.type, e)) : ""; return [PART_NAME[p.type] || "Part", t].filter(Boolean).join(" · "); };

// The AI render with the app's own labels and spray coverage on top. Positions are picture pixels of the design's
// base photo, stretched to the render (the AI keeps the same framing). Labels are HTML so the text never stretches;
// drag one to move it (onMoveLabel(partId, [x, y]) when let go).
export default function RenderOverlay({ src, alt, data, base, labels = true, coverage = true, dry = false, pipes = false, heads: headsOpt = undefined, property = undefined, propertyLook = "crop", onMoveLabel }) {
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
  // "Just this property": crop to it, or fade / blank the neighbours (same as the saved pictures)
  const view = propertyView(data, base, { property, propertyLook });
  const crop = view && !view.crop.full ? view.crop : null;
  const scale = shownW ? shownW / base.w : 0;
  // "Heads": numbered markers (at least ~22 px across on screen), tap one for its details
  const showHeads = headsOn({ heads: headsOpt, pipes }) && (hasHeads(data) || (data.pipes || []).some(isDrip));
  const R = markerRadius(base, scale, 11);
  const marks = showHeads && scale ? markerLayout(data, R) : [];
  const [card, setCard] = useState(null); // head id
  const [keySmall, setKeySmall] = useState(false); // the legend, shrunk out of the way
  useEffect(() => {
    if (!card) return undefined;
    const close = () => setCard(null);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [card]);
  const fsPic = scale ? Math.min(13, Math.max(11, (Math.max(base.w, base.h) / 52) * scale)) / scale : 0;
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z.color]));
  const col = (z) => zones[z] || "#94a3b8";
  const laid = labels && scale ? labelLayout(data, base, { fs: fsPic, bounds: crop }).map((l) => (drag && drag.id === l.id ? { ...l, x: drag.x, y: drag.y } : l)) : [];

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
    <div className={`ro${crop ? " cropped" : ""}`} style={crop ? { aspectRatio: `${crop.w} / ${crop.h}` } : undefined} data-property={view ? view.look : undefined}>
    <div className="ro-in" ref={box} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={crop ? { width: `${(base.w / crop.w) * 100}%`, left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%` } : undefined}>
      <img src={src} alt={alt} draggable={false} />
      {(coverage || dry || laid.length > 0 || (pipes && hasPipes(data)) || view || marks.length > 0) && (
        <svg className="ro-svg" viewBox={`0 0 ${base.w} ${base.h}`} preserveAspectRatio="none" aria-hidden="true">
          {view && <Outside view={view} base={base} src={src} />}
          {dry && <LawnShapes data={data} k={Math.max(base.w, base.h) / 320} />}
          {dry && <BedShapes data={data} k={Math.max(base.w, base.h) / 320} />}
          {dry && <DryShapes data={data} k={Math.max(base.w, base.h) / 320} />}
          {dry && <FenceLines data={data} k={Math.max(base.w, base.h) / 320} />}
          {coverage && (data.heads || []).map((h) => (h.type === "drip"
            ? <circle key={h.id} cx={h.x} cy={h.y} r={h.r} fill={col(h.zone)} fillOpacity={0.3} stroke={col(h.zone)} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            : <path key={h.id} d={sprayPath(h)} fill={col(h.zone)} fillOpacity={0.28} stroke={col(h.zone)} strokeOpacity={0.95} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />))}
          {coverage && (data.heads || []).map((h) => <circle key={`d${h.id}`} cx={h.x} cy={h.y} r={Math.max(base.w, base.h) / 220} fill="#fff" stroke={col(h.zone)} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />)}
          {pipes && <PipeShapes data={data} base={base} col={col} />}
          {!pipes && showHeads && <PipeShapes data={data} base={base} col={col} onlyDrip />}
          {marks.length > 0 && <HeadMarks marks={marks} R={R} col={col} />}
          {laid.map((l) => (
            <g key={l.id}>
              <line x1={l.px} y1={l.py} x2={l.x} y2={l.y} stroke="#fff" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
              {!(pipes && hasPipes(data)) && <circle cx={l.px} cy={l.py} r={Math.max(base.w, base.h) / 160} fill="#fff" />}
            </g>
          ))}
        </svg>
      )}
      {laid.map((l) => (
        <span key={l.id} className={`ro-label${onMoveLabel ? " movable" : ""}${drag && drag.id === l.id ? " dragging" : ""}`} data-part={l.type}
          style={{ left: `${(l.x / base.w) * 100}%`, top: `${(l.y / base.h) * 100}%`, fontSize: `${(l.fs * scale).toFixed(1)}px` }} onPointerDown={down(l)}
          title={onMoveLabel ? "Drag to move" : undefined}>{l.text}</span>
      ))}
      {marks.map((m) => (
        <button key={m.h.id} type="button" className={`ro-head-hit${card === m.h.id ? " on" : ""}`} data-act={`head-${m.n}`} aria-label={headCard(data, base, m.h, m.n)}
          style={{ left: `${(m.bx / base.w) * 100}%`, top: `${(m.by / base.h) * 100}%` }}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setCard(card === m.h.id ? null : m.h.id); }} />
      ))}
      {pipes && hasPipes(data) && (data.parts || []).filter((p) => PART_NAME[p.type]).map((p) => (
        <button key={p.id} type="button" className={`ro-head-hit${card === p.id ? " on" : ""}`} data-act={`part-${p.type}`} aria-label={partCard(p, data)}
          style={{ left: `${(p.x / base.w) * 100}%`, top: `${(p.y / base.h) * 100}%` }}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setCard(card === p.id ? null : p.id); }} />
      ))}
      {(() => {
        const pp = card && (data.parts || []).find((x) => x.id === card);
        if (!pp) return null;
        const below = pp.y / base.h < 0.35, right = pp.x / base.w > 0.6, left = pp.x / base.w < 0.35;
        return (
          <div className={`ro-head-card${below ? " below" : ""}${right ? " right" : left ? " left" : ""}`} data-act="head-card" role="status"
            style={{ left: `${(pp.x / base.w) * 100}%`, top: `${(pp.y / base.h) * 100}%` }} onClick={() => setCard(null)}>
            {partCard(pp, data)}
          </div>
        );
      })()}
      {(() => {
        const m = card && marks.find((x) => x.h.id === card);
        if (!m) return null;
        const below = m.by / base.h < 0.35, right = m.bx / base.w > 0.6, left = m.bx / base.w < 0.35;
        return (
          <div className={`ro-head-card${below ? " below" : ""}${right ? " right" : left ? " left" : ""}`} data-act="head-card" role="status"
            style={{ left: `${(m.bx / base.w) * 100}%`, top: `${(m.by / base.h) * 100}%` }} onClick={() => setCard(null)}>
            {headCard(data, base, m.h, m.n)}
          </div>
        );
      })()}
    </div>
      {((pipes && hasPipes(data)) || showHeads) && (
        <div className={`ro-pipes at-${legendCorner(data, base, crop)}${keySmall ? " small" : ""}`} data-act="pipe-legend" role="button" tabIndex={0}
          aria-label={keySmall ? "Show the key" : "Hide the key"} title={keySmall ? "Show the key" : "Tap to shrink"}
          onPointerDown={(e) => e.stopPropagation()} onClick={() => setKeySmall(!keySmall)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setKeySmall(!keySmall); } }}>
          {keySmall && <b data-act="key-small">Key</b>}
          {!keySmall && pipes && hasPipes(data) && <b>Pipes</b>}
          {!keySmall && pipes && hasPipes(data) && pipeLegend(data, base).map((r) => <span key={r.label}><i className={r.main ? "main" : r.drip ? "drip" : ""} style={{ background: r.color }} />{legendText(r)}</span>)}
          {!keySmall && showHeads && <b data-act="heads-legend">Heads</b>}
          {!keySmall && showHeads && headCounts(data, base).map((c) => <span key={c.type}><em className={`hg ${c.type}`} />{c.label}: {c.count}</span>)}
        </div>
      )}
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

// The pipes and parts exactly as designed (same look as the saved copies: white edge, slightly see-through colour)
function PipeShapes({ data, base, col, onlyDrip = false }) {
  const u = Math.max(base.w, base.h) / 700;
  const pipes = (data.pipes || []).filter((p) => p.pts && p.pts.length >= 2 && (!onlyDrip || isDrip(p)));
  const order = [...pipes.filter((p) => pipeKind(p) !== "main"), ...pipes.filter((p) => pipeKind(p) === "main")];
  const s = 10 * u;
  return (
    <g className="ro-pipe-lines" data-act="pipe-lines">
      {order.map((p) => {
        if (isDrip(p)) {
          const pts = p.pts.map((q) => q.join(",")).join(" ");
          const w = 3.6 * u;
          return (
            <g key={p.id} data-drip="1" strokeLinecap="round" strokeLinejoin="round" fill="none">
              <polyline points={pts} stroke="#000" strokeOpacity={0.35} strokeWidth={w + 6.4 * u} />
              <polyline points={pts} stroke="#fff" strokeOpacity={0.95} strokeWidth={w + 4.4 * u} />
              <polyline points={pts} stroke={DRIP_COLOR} strokeOpacity={0.95} strokeWidth={w} />
              {dripHoles(p, base, 300).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.4 * u} fill="#7dd3fc" stroke="none" />)}
            </g>
          );
        }
        const main = pipeKind(p) === "main";
        const w = (main ? 7 : 4) * u;
        const pts = p.pts.map((q) => q.join(",")).join(" ");
        return (
          <g key={p.id} strokeLinecap="round" strokeLinejoin="round" fill="none">
            <polyline points={pts} stroke="#000" strokeOpacity={0.35} strokeWidth={w + 6.4 * u} />
            <polyline points={pts} stroke="#fff" strokeOpacity={0.95} strokeWidth={w + 4.4 * u} />
            <polyline points={pts} stroke={main ? MAIN_COLOR : col(p.zone)} strokeOpacity={0.88} strokeWidth={w} />
            {main && <polyline points={pts} stroke="#93c5fd" strokeWidth={1.6 * u} strokeDasharray={`${8 * u} ${7 * u}`} />}
          </g>
        );
      })}
      {(onlyDrip ? [] : data.parts || []).map((p) => {
        const fill = { valvebox: "#166534", controller: "#0f172a", backflow: "#7c2d12", water: "#0369a1" }[p.type] || (p.type === "valve" ? col(p.zone) : null);
        if (!fill) return null;
        const letter = { valvebox: "VB", controller: "C", backflow: "B", valve: "V" }[p.type] || "";
        return (
          <g key={p.id} data-part={p.type}>
            {p.type === "water"
              ? <circle cx={p.x} cy={p.y} r={s * 1.1} fill={fill} stroke="#fff" strokeWidth={2 * u} />
              : <rect x={p.x - (p.type === "valvebox" ? s * 1.3 : s)} y={p.y - s} width={p.type === "valvebox" ? s * 2.6 : s * 2} height={s * 2} rx={4 * u} fill={fill} stroke="#fff" strokeWidth={2 * u} />}
            {p.type === "water"
              ? <path d={`M ${p.x} ${p.y - 6.5 * u} C ${p.x - 5 * u} ${p.y - 0.5 * u}, ${p.x - 5 * u} ${p.y + 5 * u}, ${p.x} ${p.y + 5 * u} C ${p.x + 5 * u} ${p.y + 5 * u}, ${p.x + 5 * u} ${p.y - 0.5 * u}, ${p.x} ${p.y - 6.5 * u} Z`} fill="#fff" />
              : <text x={p.x} y={p.y + (p.type === "valvebox" ? 3.8 : 4.5) * u} textAnchor="middle" fontSize={(p.type === "valvebox" ? 10.5 : 12.5) * u} fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">{letter}</text>}
          </g>
        );
      })}
    </g>
  );
}

// outside the property line: faded (blurred + lighter) or blank. In "crop" the corners left over are lightly faded.
function Outside({ view, base, src }) {
  const id = `ro-out-${Math.round(view.line.pts[0][0])}-${view.line.pts.length}`;
  const poly = view.line.pts.map((q) => q.join(",")).join(" ");
  const u = Math.max(base.w, base.h);
  return (
    <g className="ro-outside" data-act="property-outside">
      <defs>
        <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="0" width={base.w} height={base.h}>
          <rect x="0" y="0" width={base.w} height={base.h} fill="#fff" />
          <polygon points={poly} fill="#000" />
        </mask>
        <filter id={`${id}-b`} x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation={u / (view.look === "fade" ? 110 : 170)} /></filter>
      </defs>
      {view.look === "blank"
        ? <rect x="0" y="0" width={base.w} height={base.h} fill={BLANK_COLOR} mask={`url(#${id}-m)`} />
        : <g mask={`url(#${id}-m)`}>
            <image href={src} x="0" y="0" width={base.w} height={base.h} preserveAspectRatio="none" filter={`url(#${id}-b)`} />
            <rect x="0" y="0" width={base.w} height={base.h} fill="#fff" fillOpacity={view.look === "fade" ? 0.42 : 0.28} />
          </g>}
      <polygon points={poly} fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

// numbered head markers (zone colour, white edge, soft shadow), type shape, and a direction arrow for part circles
function HeadMarks({ marks, R, col }) {
  const u = R / 10;
  return (
    <g className="ro-heads" data-act="head-marks">
      {marks.map((m) => {
        const c = col(m.h.zone);
        const ar = !m.moved ? arrowFor({ ...m.h, x: m.x, y: m.y }, R) : null;
        const tx = m.bx + R * 0.78, ty = m.by + R * 0.78, ts = R * 0.38;
        return (
          <g key={m.h.id} data-head={m.n} data-type={m.h.type}>
            {ar && (
              <g data-act="head-arrow">
                <line x1={ar.s[0]} y1={ar.s[1]} x2={ar.e[0]} y2={ar.e[1]} stroke="#fff" strokeWidth={4.4 * u} strokeLinecap="round" />
                <line x1={ar.s[0]} y1={ar.s[1]} x2={ar.e[0]} y2={ar.e[1]} stroke={c} strokeWidth={2.4 * u} strokeLinecap="round" />
                <polygon points={ar.head.map((q) => q.join(",")).join(" ")} fill={c} stroke="#fff" strokeWidth={1.4 * u} strokeLinejoin="round" />
              </g>
            )}
            {m.moved && (
              <g>
                <line x1={m.x} y1={m.y} x2={m.bx} y2={m.by} stroke="#fff" strokeWidth={2 * u} />
                <circle cx={m.x} cy={m.y} r={3.4 * u} fill={c} stroke="#fff" strokeWidth={1.5 * u} />
              </g>
            )}
            <circle cx={m.bx} cy={m.by + 1.2 * u} r={R + 1.6 * u} fill="#000" fillOpacity={0.35} />
            <circle cx={m.bx} cy={m.by} r={R} fill={c} stroke="#fff" strokeWidth={2.2 * u} />
            <text x={m.bx - 0.6 * u} y={m.by + R * 0.4} textAnchor="middle" fontSize={R * (m.n > 9 ? 0.95 : 1.1)} fontWeight="800" fill="#fff" fontFamily="system-ui, -apple-system, sans-serif">{m.n}</text>
            <circle cx={tx} cy={ty} r={ts * 1.25} fill="#fff" />
            {m.h.type === "rotor"
              ? <path d={`M ${tx + Math.sin(0.7) * ts * 0.72} ${ty - Math.cos(0.7) * ts * 0.72} A ${ts * 0.72} ${ts * 0.72} 0 1 1 ${tx - Math.sin(0.7) * ts * 0.72} ${ty - Math.cos(0.7) * ts * 0.72}`} fill="none" stroke={c} strokeWidth={ts * 0.5} />
              : m.h.type === "drip"
                ? <rect x={tx - ts * 0.72} y={ty - ts * 0.72} width={ts * 1.44} height={ts * 1.44} fill={c} />
                : <circle cx={tx} cy={ty} r={ts * 0.8} fill={c} />}
          </g>
        );
      })}
    </g>
  );
}
