import { sprayPath, pipeKind } from "@/lib/designs";
import { dripHoles, DRIP_COLOR } from "@/lib/drip";
import { joints } from "@/lib/designGeo";
import { polyCenter } from "@/lib/designAccuracy";

// The drawing on top of the photo. k = size of one marker unit in image pixels
// (on screen it's 1/zoom so markers stay the same size; when exporting it scales with the image).
// focusZone (client page): that zone stands out, the others fade.
// showDry: dry areas (driveways, walkways…), only in the editor and where they're switched on. dryDraft: one being
// outlined. warn: ids of heads that spray a dry area (a small orange "!").
export default function DesignSvg({ data, base, k = 1, selected, draft, draftKind = "lateral", draftSnaps = [], snap = null, interactive = false, editing = false, focusZone = null,
  showDry = false, dryDraft = null, warn = null, preview = null, spot = null, glow = null }) {
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z]));
  const col = (zid) => (zones[zid] ? zones[zid].color : "#94a3b8");
  const sel = (kind, id) => selected && selected.kind === kind && selected.id === id;
  const hit = interactive ? {} : { pointerEvents: "none" };
  const dim = (zid) => (focusZone && zid !== focusZone ? 0.18 : 1);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${base.w} ${base.h}`} width={base.w} height={base.h} className="dz-svg">
      {showDry && <LawnShapes data={data} k={k} selected={selected && selected.kind === "lawn" ? selected.id : null} interactive={interactive} />}
      {showDry && <BedShapes data={data} k={k} selected={selected && selected.kind === "bed" ? selected.id : null} interactive={interactive} />}
      {showDry && <DryShapes data={data} k={k} selected={selected && selected.kind === "dry" ? selected.id : null} interactive={interactive} />}
      {/* what Find driveway & lawn found, before Keep */}
      {preview && (
        <g className="dz-preview" style={{ pointerEvents: "none" }}>
          <LawnShapes data={{ lawn: preview.lawn }} k={k} preview />
          <BedShapes data={{ beds: preview.beds || [] }} k={k} preview />
          <DryShapes data={{ dry: preview.dry }} k={k} preview />
          <FenceLines data={{ fences: preview.fences || [] }} k={k} preview />
        </g>
      )}
      {showDry && <FenceLines data={data} k={k} selected={selected && selected.kind === "fence" ? selected.id : null} interactive={interactive} />}
      {showDry && <PropertyLines data={data} k={k} selected={selected && selected.kind === "property" ? selected.id : null} />}
      {dryDraft && dryDraft.length > 0 && (
        <g style={{ pointerEvents: "none" }} className="dz-drydraft">
          <polyline points={dryDraft.map((q) => q.join(",")).join(" ")} fill="rgba(148,163,184,.25)" stroke="#e2e8f0" strokeWidth={2.5 * k} strokeDasharray={`${8 * k} ${6 * k}`} />
          {dryDraft.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={(i === 0 && dryDraft.length >= 3 ? 9 : 5) * k} fill={i === 0 && dryDraft.length >= 3 ? "#f97316" : "#fff"} stroke="#0f172a" strokeWidth={2 * k} />)}
        </g>
      )}
      {/* pipes */}
      {(data.pipes || []).map((p) => {
        const main = pipeKind(p) === "main";
        const pts = p.pts.map((q) => q.join(",")).join(" ");
        if (pipeKind(p) === "drip") return (
          <g key={p.id} data-kind="pipe" data-id={p.id} data-drip="1" style={hit} opacity={dim(p.zone)}>
            <polyline points={pts} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth={6.5 * k} strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={pts} fill="none" stroke={DRIP_COLOR} strokeWidth={(3.6 * k) + (sel("pipe", p.id) ? 2 * k : 0)} strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={pts} fill="none" stroke={col(p.zone)} strokeOpacity={0.55} strokeWidth={1.2 * k} strokeLinecap="round" strokeLinejoin="round" />
            {dripHoles(p, base, 300).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.5 * k} fill="#7dd3fc" stroke={DRIP_COLOR} strokeWidth={0.6 * k} />)}
            {interactive && <polyline points={pts} fill="none" stroke="transparent" strokeWidth={22 * k} />}
          </g>
        );
        return (
        <g key={p.id} data-kind="pipe" data-id={p.id} style={hit} opacity={main ? 1 : dim(p.zone)}>
          <polyline points={pts} fill="none" stroke="rgba(0,0,0,.5)" strokeWidth={(main ? 12 : 7) * k} strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={pts} fill="none" stroke={main ? "#1e3a8a" : col(p.zone)} strokeWidth={(main ? 8 : 4) * k + (sel("pipe", p.id) ? 2 * k : 0)} strokeLinecap="round" strokeLinejoin="round" />
          {main && <polyline points={pts} fill="none" stroke="#93c5fd" strokeWidth={2 * k} strokeDasharray={`${10 * k} ${8 * k}`} strokeLinecap="round" strokeLinejoin="round" />}
          {/* wider invisible line so it's easy to tap */}
          {interactive && <polyline points={pts} fill="none" stroke="transparent" strokeWidth={22 * k} />}
        </g>
        );
      })}
      {draft && draft.length > 0 && (
        <polyline points={draft.map((q) => q.join(",")).join(" ")} fill="none" stroke={draftKind === "drip" ? "#d6b48a" : "#fff"} strokeWidth={(draftKind === "main" ? 6 : 3) * k} strokeDasharray={`${8 * k} ${6 * k}`} strokeLinecap="round" />
      )}
      {draft && draft.map((q, i) => draftSnaps[i]
        ? <circle key={i} cx={q[0]} cy={q[1]} r={6 * k} fill="#22c55e" stroke="#fff" strokeWidth={2 * k} />
        : <circle key={i} cx={q[0]} cy={q[1]} r={4 * k} fill="#fff" />)}

      {/* joints: where a lateral branches off a line (tee) or a head sits on one */}
      {joints(data).filter((j) => j.kind === "tee").map((j) => (j.id.endsWith(":on")
        // a head on a line: a ring around the head
        ? <circle key={j.id} cx={j.x} cy={j.y} r={12.5 * k} fill="#0f172a" stroke="#fbbf24" strokeWidth={2.5 * k} style={{ pointerEvents: "none" }} />
        : <g key={j.id} style={{ pointerEvents: "none" }}>
          <circle cx={j.x} cy={j.y} r={6.5 * k} fill="#0f172a" stroke="#fff" strokeWidth={2 * k} />
          <circle cx={j.x} cy={j.y} r={2.2 * k} fill="#fbbf24" />
        </g>))}

      {/* spray areas */}
      {(data.heads || []).filter((h) => h.type !== "drip").map((h) => (
        <path key={`a${h.id}`} d={sprayPath(h)} opacity={dim(h.zone)} fill={col(h.zone)} fillOpacity={sel("head", h.id) ? 0.32 : focusZone === h.zone ? 0.38 : 0.2}
          stroke={col(h.zone)} strokeOpacity={0.9} strokeWidth={1.5 * k} style={{ pointerEvents: "none" }} />
      ))}
      {(data.heads || []).filter((h) => h.type === "drip").map((h) => (
        <circle key={`a${h.id}`} cx={h.x} cy={h.y} r={h.r} opacity={dim(h.zone)} fill={col(h.zone)} fillOpacity={0.25} stroke={col(h.zone)} strokeWidth={1 * k} style={{ pointerEvents: "none" }} />
      ))}

      {/* parts */}
      {(data.parts || []).map((p) => {
        const s = 11 * k;
        const ring = sel("part", p.id) && <rect x={p.x - s - 5 * k} y={p.y - s - 5 * k} width={(s + 5 * k) * 2} height={(s + 5 * k) * 2} rx={6 * k} fill="none" stroke="#fff" strokeWidth={2.5 * k} />;
        if (p.type === "water") {
          // water source: a blue drop in a white circle
          return (
            <g key={p.id} data-kind="part" data-id={p.id} style={hit}>
              {ring}
              <circle cx={p.x} cy={p.y} r={s * 1.1} fill="#0369a1" stroke="#fff" strokeWidth={2 * k} />
              <path d={`M ${p.x} ${p.y - 7 * k} C ${p.x - 5 * k} ${p.y - 1 * k}, ${p.x - 5.5 * k} ${p.y + 2 * k}, ${p.x - 5.5 * k} ${p.y + 2.5 * k} A ${5.5 * k} ${5.5 * k} 0 0 0 ${p.x + 5.5 * k} ${p.y + 2.5 * k} C ${p.x + 5.5 * k} ${p.y + 2 * k}, ${p.x + 5 * k} ${p.y - 1 * k}, ${p.x} ${p.y - 7 * k} Z`} fill="#fff" />
            </g>
          );
        }
        if (p.type === "valvebox") {
          // valve box: a green lidded box, with how many valves it holds
          const n = Math.max(1, Math.round(Number(p.valves) || 1));
          return (
            <g key={p.id} data-kind="part" data-id={p.id} style={hit}>
              {ring}
              <rect x={p.x - s * 1.3} y={p.y - s} width={s * 2.6} height={s * 2} rx={4 * k} fill="#166534" stroke="#fff" strokeWidth={2 * k} />
              <rect x={p.x - s * 0.9} y={p.y - s * 0.55} width={s * 1.8} height={s * 1.1} rx={2 * k} fill="none" stroke="#bbf7d0" strokeWidth={1.5 * k} />
              <text x={p.x} y={p.y + 4.2 * k} textAnchor="middle" fontSize={11 * k} fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">VB</text>
              <circle cx={p.x + s * 1.3} cy={p.y - s} r={6.5 * k} fill="#fff" stroke="#166534" strokeWidth={1.5 * k} />
              <text x={p.x + s * 1.3} y={p.y - s + 3.6 * k} textAnchor="middle" fontSize={9.5 * k} fontWeight="800" fill="#166534" fontFamily="system-ui, sans-serif">{n}</text>
            </g>
          );
        }
        const letter = p.type === "valve" ? "V" : p.type === "controller" ? "C" : "B";
        const fill = p.type === "valve" ? col(p.zone) : p.type === "controller" ? "#0f172a" : "#7c2d12";
        return (
          <g key={p.id} data-kind="part" data-id={p.id} style={hit} opacity={p.type === "valve" ? dim(p.zone) : 1}>
            {ring}
            <rect x={p.x - s} y={p.y - s} width={s * 2} height={s * 2} rx={4 * k} fill={fill} stroke="#fff" strokeWidth={2 * k} />
            <text x={p.x} y={p.y + 4.5 * k} textAnchor="middle" fontSize={13 * k} fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">{letter}</text>
          </g>
        );
      })}

      {/* heads */}
      {(data.heads || []).map((h) => {
        const r = 8 * k;
        return (
          <g key={h.id} data-kind="head" data-id={h.id} style={hit} opacity={dim(h.zone)}>
            {interactive && <circle cx={h.x} cy={h.y} r={18 * k} fill="transparent" />}
            {sel("head", h.id) && <circle cx={h.x} cy={h.y} r={r + 5 * k} fill="none" stroke="#fff" strokeWidth={2.5 * k} />}
            <circle cx={h.x} cy={h.y} r={r} fill="#fff" stroke={col(h.zone)} strokeWidth={3 * k} />
            {h.type === "spray" && <circle cx={h.x} cy={h.y} r={2.6 * k} fill={col(h.zone)} />}
            {h.type === "rotor" && <path d={`M ${h.x} ${h.y - 4 * k} L ${h.x + 3.6 * k} ${h.y + 3 * k} L ${h.x - 3.6 * k} ${h.y + 3 * k} Z`} fill={col(h.zone)} />}
            {h.type === "drip" && <rect x={h.x - 2.6 * k} y={h.y - 2.6 * k} width={5.2 * k} height={5.2 * k} fill={col(h.zone)} />}
            {warn && warn.has(h.id) && (
              <g className="dz-warn-badge" style={{ pointerEvents: "none" }}>
                <circle cx={h.x + 9 * k} cy={h.y - 9 * k} r={6.5 * k} fill="#f97316" stroke="#fff" strokeWidth={1.5 * k} />
                <text x={h.x + 9 * k} y={h.y - 9 * k + 3.6 * k} textAnchor="middle" fontSize={10 * k} fontWeight="900" fill="#fff" fontFamily="system-ui, sans-serif">!</text>
              </g>
            )}
          </g>
        );
      })}
      {/* the selected pipe's points: drag to reshape (joined ends are fixed to what they're joined to) */}
      {editing && selected && selected.kind === "pipe" && (data.pipes || []).filter((p) => p.id === selected.id).map((p) => p.pts.map((q, i) => {
        const fixed = (i === 0 && p.from) || (i === p.pts.length - 1 && p.to);
        return fixed ? null : <circle key={`v${i}`} cx={q[0]} cy={q[1]} r={7 * k} fill="#fff" stroke="#0f172a" strokeWidth={2.5 * k} className="dz-vertex" />;
      }))}

      {/* the selected dry or lawn area's points: drag to move them */}
      {editing && selected && ["dry", "lawn", "bed", "fence"].includes(selected.kind) && (data[{ dry: "dry", lawn: "lawn", bed: "beds", fence: "fences" }[selected.kind]] || []).filter((a) => a.id === selected.id).map((a) => a.pts.map((q, i) => (
        <circle key={`dv${i}`} cx={q[0]} cy={q[1]} r={7 * k} fill="#fff" stroke="#0f172a" strokeWidth={2.5 * k} className="dz-vertex" />
      )))}
      {/* a dry spot jumped to from the coverage list */}
      {spot && spot.pts && spot.pts.length >= 3 && (
        <g style={{ pointerEvents: "none" }} className="dz-spot-shape" data-act="spot-outline">
          <polygon points={spot.pts.map((q) => q.join(",")).join(" ")} fill="rgba(239,68,68,.22)" stroke="#ef4444" strokeWidth={3 * k} strokeLinejoin="round" />
        </g>
      )}
      {/* Adjust preview: the heads that change (and any added head) glow */}
      {glow && (data.heads || []).filter((h) => glow.has(h.id)).map((h) => (
        <g key={`gl-${h.id}`} style={{ pointerEvents: "none" }} className="dz-glow" data-act="head-glow" data-id={h.id}>
          <circle cx={h.x} cy={h.y} r={16 * k} fill="rgba(250,204,21,.28)" stroke="#facc15" strokeWidth={3 * k} />
        </g>
      ))}
      {spot && !(spot.pts && spot.pts.length >= 3) && (
        <g style={{ pointerEvents: "none" }} className="dz-spot">
          <circle cx={spot.x} cy={spot.y} r={26 * k} fill="rgba(249,115,22,.18)" stroke="#f97316" strokeWidth={3 * k} strokeDasharray={`${6 * k} ${4 * k}`} />
          <circle cx={spot.x} cy={spot.y} r={4 * k} fill="#f97316" />
        </g>
      )}
      {/* what a tap here would join: highlighted while drawing a pipe or placing a head */}
      {snap && (
        <g style={{ pointerEvents: "none" }} className="dz-snap">
          <circle cx={snap.x} cy={snap.y} r={14 * k} fill="rgba(34,197,94,.25)" stroke="#22c55e" strokeWidth={3 * k} />
          <circle cx={snap.x} cy={snap.y} r={3 * k} fill="#22c55e" />
        </g>
      )}
    </svg>
  );
}

// Dry areas: grey hatching, a dashed outline and the label in the middle
export function DryShapes({ data, k = 1, selected = null, interactive = false, preview = false }) {
  const list = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!list.length) return null;
  const gap = 10 * k;
  const pid = `dz-hatch-${Math.round(k * 1000)}${preview ? "p" : ""}`; // its own name: the editor and the render can both be on screen
  return (
    <g className="dz-dry">
      <defs>
        <pattern id={pid} patternUnits="userSpaceOnUse" width={gap} height={gap} patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={gap} stroke="#cbd5e1" strokeWidth={2.2 * k} strokeOpacity="0.75" />
        </pattern>
      </defs>
      {list.map((a) => {
        const pts = a.pts.map((q) => q.join(",")).join(" ");
        const [cx, cy] = polyCenter(a.pts);
        const on = selected === a.id;
        if (a.label === "House") return ( // the house: a solid dark outline, no hatching
          <g key={a.id} data-kind="dry" data-id={a.id} style={interactive ? {} : { pointerEvents: "none" }} className="dz-house">
            <polygon points={pts} fill="rgba(15,23,42,.25)" stroke={preview ? "#fbbf24" : on ? "#fff" : "#0f172a"} strokeWidth={(on ? 4 : 3.5) * k} strokeLinejoin="round" />
            {!preview && !on && <polygon points={pts} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={1.2 * k} strokeLinejoin="round" />}
            <text x={cx} y={cy + 4.5 * k} textAnchor="middle" fontSize={12.5 * k} fontWeight="800" fill="#fff" stroke="rgba(15,23,42,.85)" strokeWidth={3.5 * k}
              paintOrder="stroke" fontFamily="system-ui, sans-serif" style={{ pointerEvents: "none" }}>House</text>
          </g>
        );
        return (
          <g key={a.id} data-kind="dry" data-id={a.id} style={interactive ? {} : { pointerEvents: "none" }}>
            <polygon points={pts} fill="rgba(15,23,42,.35)" />
            <polygon points={pts} fill={`url(#${pid})`} stroke={preview ? "#fbbf24" : on ? "#fff" : "#e2e8f0"} strokeWidth={(on ? 3 : 2) * k} strokeDasharray={`${8 * k} ${5 * k}`} strokeLinejoin="round" />
            {a.label && (
              <text x={cx} y={cy + 4.5 * k} textAnchor="middle" fontSize={12.5 * k} fontWeight="800" fill="#fff" stroke="rgba(15,23,42,.85)" strokeWidth={3.5 * k}
                paintOrder="stroke" fontFamily="system-ui, sans-serif" style={{ pointerEvents: "none" }}>{a.label}</text>
            )}
          </g>
        );
      })}
    </g>
  );
}

// Lawn areas: a light green fill and a dotted green outline, with the name in the middle
export function LawnShapes({ data, k = 1, selected = null, interactive = false, preview = false }) {
  const list = (data.lawn || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!list.length) return null;
  return (
    <g className="dz-lawn">
      {list.map((a) => {
        const pts = a.pts.map((q) => q.join(",")).join(" ");
        const [cx, cy] = polyCenter(a.pts);
        const on = selected === a.id;
        return (
          <g key={a.id} data-kind="lawn" data-id={a.id} style={interactive ? {} : { pointerEvents: "none" }}>
            <polygon points={pts} fill={preview ? "rgba(251,191,36,.12)" : "rgba(74,222,128,.12)"} stroke={preview ? "#fbbf24" : on ? "#fff" : "#4ade80"}
              strokeWidth={(on ? 4 : 3.2) * k} strokeDasharray={`${0.1 * k} ${7 * k}`} strokeLinecap="round" strokeLinejoin="round" />
            {a.label && (
              <text x={cx} y={cy + 4.5 * k} textAnchor="middle" fontSize={12 * k} fontWeight="800" fill="#dcfce7" stroke="rgba(15,23,42,.85)" strokeWidth={3.5 * k}
                paintOrder="stroke" fontFamily="system-ui, sans-serif" style={{ pointerEvents: "none" }}>{a.label}</text>
            )}
          </g>
        );
      })}
    </g>
  );
}

// Garden beds: light brown fill and a dotted brown outline, with the name
export function BedShapes({ data, k = 1, selected = null, interactive = false, preview = false }) {
  const list = (data.beds || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!list.length) return null;
  return (
    <g className="dz-beds">
      {list.map((a) => {
        const pts = a.pts.map((q) => q.join(",")).join(" ");
        const [cx, cy] = polyCenter(a.pts);
        const on = selected === a.id;
        return (
          <g key={a.id} data-kind="bed" data-id={a.id} style={interactive ? {} : { pointerEvents: "none" }}>
            <polygon points={pts} fill={preview ? "rgba(251,191,36,.12)" : "rgba(180,83,9,.2)"} stroke={preview ? "#fbbf24" : on ? "#fff" : "#d97706"}
              strokeWidth={(on ? 4 : 3.4) * k} strokeDasharray={`${0.1 * k} ${6 * k}`} strokeLinecap="round" strokeLinejoin="round" />
            <text x={cx} y={cy + 4.5 * k} textAnchor="middle" fontSize={12 * k} fontWeight="800" fill="#fed7aa" stroke="rgba(15,23,42,.85)" strokeWidth={3.5 * k}
              paintOrder="stroke" fontFamily="system-ui, sans-serif" style={{ pointerEvents: "none" }}>{a.name || "Garden bed"}</text>
          </g>
        );
      })}
    </g>
  );
}

// Fence lines: a brown line with small post marks
export function FenceLines({ data, k = 1, selected = null, interactive = false, preview = false }) {
  const list = (data.fences || []).filter((f) => f.pts && f.pts.length >= 2);
  if (!list.length) return null;
  return (
    <g className="dz-fences">
      {list.map((f) => {
        const pts = f.pts.map((q) => q.join(",")).join(" ");
        const on = selected === f.id;
        const posts = [];
        const gap = 22 * k;
        for (let i = 1; i < f.pts.length; i++) {
          const [ax, ay] = f.pts[i - 1], [bx, by] = f.pts[i], L = Math.hypot(bx - ax, by - ay) || 1;
          for (let d = 0; d <= L; d += gap) posts.push([ax + ((bx - ax) * d) / L, ay + ((by - ay) * d) / L]);
        }
        return (
          <g key={f.id} data-kind="fence" data-id={f.id} style={interactive ? {} : { pointerEvents: "none" }}>
            {interactive && <polyline points={pts} fill="none" stroke="transparent" strokeWidth={22 * k} />}
            <polyline points={pts} fill="none" stroke="rgba(15,23,42,.6)" strokeWidth={7 * k} strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={pts} fill="none" stroke={preview ? "#fbbf24" : on ? "#fff" : "#b45309"} strokeWidth={4 * k} strokeLinecap="round" strokeLinejoin="round" />
            {posts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2.8 * k} fill="#fde68a" stroke="#78350f" strokeWidth={1 * k} />)}
          </g>
        );
      })}
    </g>
  );
}

// Property line outlines (editor only): a dashed white line around the client's property
export function PropertyLines({ data, k = 1, selected = null }) {
  const list = (data.property || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!list.length) return null;
  return (
    <g className="dz-property" style={{ pointerEvents: "none" }}>
      {list.map((a) => {
        const pts = a.pts.map((q) => q.join(",")).join(" ");
        return (
          <g key={a.id} data-kind="property" data-id={a.id}>
            <polygon points={pts} fill="none" stroke="rgba(15,23,42,.55)" strokeWidth={6 * k} strokeLinejoin="round" />
            <polygon points={pts} fill="none" stroke={selected === a.id ? "#fbbf24" : "#fff"} strokeWidth={3 * k} strokeDasharray={`${14 * k} ${8 * k}`} strokeLinejoin="round" />
          </g>
        );
      })}
    </g>
  );
}
