import { sprayPath } from "@/lib/designs";

// The drawing on top of the photo. k = size of one marker unit in image pixels
// (on screen it's 1/zoom so markers stay the same size; when exporting it scales with the image).
export default function DesignSvg({ data, base, k = 1, selected, draft, interactive = false }) {
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z]));
  const col = (zid) => (zones[zid] ? zones[zid].color : "#94a3b8");
  const sel = (kind, id) => selected && selected.kind === kind && selected.id === id;
  const hit = interactive ? {} : { pointerEvents: "none" };
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${base.w} ${base.h}`} width={base.w} height={base.h} className="dz-svg">
      {/* pipes */}
      {(data.pipes || []).map((p) => (
        <g key={p.id} data-kind="pipe" data-id={p.id} style={hit}>
          <polyline points={p.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke="rgba(0,0,0,.45)" strokeWidth={7 * k} strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={p.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={col(p.zone)} strokeWidth={(sel("pipe", p.id) ? 6 : 4) * k} strokeLinecap="round" strokeLinejoin="round" />
          {/* wider invisible line so it's easy to tap */}
          {interactive && <polyline points={p.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke="transparent" strokeWidth={22 * k} />}
        </g>
      ))}
      {draft && draft.length > 0 && (
        <polyline points={draft.map((q) => q.join(",")).join(" ")} fill="none" stroke="#fff" strokeWidth={3 * k} strokeDasharray={`${8 * k} ${6 * k}`} strokeLinecap="round" />
      )}
      {draft && draft.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={4 * k} fill="#fff" />)}

      {/* spray areas */}
      {(data.heads || []).filter((h) => h.type !== "drip").map((h) => (
        <path key={`a${h.id}`} d={sprayPath(h)} fill={col(h.zone)} fillOpacity={sel("head", h.id) ? 0.32 : 0.2}
          stroke={col(h.zone)} strokeOpacity={0.9} strokeWidth={1.5 * k} style={{ pointerEvents: "none" }} />
      ))}
      {(data.heads || []).filter((h) => h.type === "drip").map((h) => (
        <circle key={`a${h.id}`} cx={h.x} cy={h.y} r={h.r} fill={col(h.zone)} fillOpacity={0.25} stroke={col(h.zone)} strokeWidth={1 * k} style={{ pointerEvents: "none" }} />
      ))}

      {/* parts */}
      {(data.parts || []).map((p) => {
        const s = 11 * k;
        const letter = p.type === "valve" ? "V" : p.type === "controller" ? "C" : "B";
        const fill = p.type === "valve" ? col(p.zone) : p.type === "controller" ? "#0f172a" : "#7c2d12";
        return (
          <g key={p.id} data-kind="part" data-id={p.id} style={hit}>
            {sel("part", p.id) && <rect x={p.x - s - 5 * k} y={p.y - s - 5 * k} width={(s + 5 * k) * 2} height={(s + 5 * k) * 2} rx={6 * k} fill="none" stroke="#fff" strokeWidth={2.5 * k} />}
            <rect x={p.x - s} y={p.y - s} width={s * 2} height={s * 2} rx={4 * k} fill={fill} stroke="#fff" strokeWidth={2 * k} />
            <text x={p.x} y={p.y + 4.5 * k} textAnchor="middle" fontSize={13 * k} fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">{letter}</text>
          </g>
        );
      })}

      {/* heads */}
      {(data.heads || []).map((h) => {
        const r = 8 * k;
        return (
          <g key={h.id} data-kind="head" data-id={h.id} style={hit}>
            {interactive && <circle cx={h.x} cy={h.y} r={18 * k} fill="transparent" />}
            {sel("head", h.id) && <circle cx={h.x} cy={h.y} r={r + 5 * k} fill="none" stroke="#fff" strokeWidth={2.5 * k} />}
            <circle cx={h.x} cy={h.y} r={r} fill="#fff" stroke={col(h.zone)} strokeWidth={3 * k} />
            {h.type === "spray" && <circle cx={h.x} cy={h.y} r={2.6 * k} fill={col(h.zone)} />}
            {h.type === "rotor" && <path d={`M ${h.x} ${h.y - 4 * k} L ${h.x + 3.6 * k} ${h.y + 3 * k} L ${h.x - 3.6 * k} ${h.y + 3 * k} Z`} fill={col(h.zone)} />}
            {h.type === "drip" && <rect x={h.x - 2.6 * k} y={h.y - 2.6 * k} width={5.2 * k} height={5.2 * k} fill={col(h.zone)} />}
          </g>
        );
      })}
    </svg>
  );
}
