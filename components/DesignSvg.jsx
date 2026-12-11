import { sprayPath, pipeKind } from "@/lib/designs";
import { joints } from "@/lib/designGeo";

// The drawing on top of the photo. k = size of one marker unit in image pixels
// (on screen it's 1/zoom so markers stay the same size; when exporting it scales with the image).
// focusZone (client page): that zone stands out, the others fade.
export default function DesignSvg({ data, base, k = 1, selected, draft, draftKind = "lateral", draftSnaps = [], snap = null, interactive = false, editing = false, focusZone = null }) {
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z]));
  const col = (zid) => (zones[zid] ? zones[zid].color : "#94a3b8");
  const sel = (kind, id) => selected && selected.kind === kind && selected.id === id;
  const hit = interactive ? {} : { pointerEvents: "none" };
  const dim = (zid) => (focusZone && zid !== focusZone ? 0.18 : 1);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${base.w} ${base.h}`} width={base.w} height={base.h} className="dz-svg">
      {/* pipes */}
      {(data.pipes || []).map((p) => {
        const main = pipeKind(p) === "main";
        const pts = p.pts.map((q) => q.join(",")).join(" ");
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
        <polyline points={draft.map((q) => q.join(",")).join(" ")} fill="none" stroke="#fff" strokeWidth={(draftKind === "main" ? 6 : 3) * k} strokeDasharray={`${8 * k} ${6 * k}`} strokeLinecap="round" />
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
          </g>
        );
      })}
      {/* the selected pipe's points: drag to reshape (joined ends are fixed to what they're joined to) */}
      {editing && selected && selected.kind === "pipe" && (data.pipes || []).filter((p) => p.id === selected.id).map((p) => p.pts.map((q, i) => {
        const fixed = (i === 0 && p.from) || (i === p.pts.length - 1 && p.to);
        return fixed ? null : <circle key={`v${i}`} cx={q[0]} cy={q[1]} r={7 * k} fill="#fff" stroke="#0f172a" strokeWidth={2.5 * k} className="dz-vertex" />;
      }))}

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
