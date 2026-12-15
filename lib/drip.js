// Drip line: a long hose with tiny holes that drips water into garden beds, hedges and planter rows. It's a pipe with
// kind "drip": drawn like a lateral from the main line or a valve, with its own settings:
//   size "1/2" | "1/4" (inch tubing) · spacing 6 | 12 | 18 (inches between holes) · gph 0.5 | 1 | 2 (per hole)
import { pointInPoly, distToLine, inSpray, lineLength } from "@/lib/designAccuracy";

export const DRIP_DEFAULTS = { size: "1/2", spacing: 12, gph: 1 };
export const DRIP_SIZES = { "1/2": '½" tubing', "1/4": '¼" tubing' };
export const DRIP_SPACINGS = [6, 12, 18];
export const DRIP_FLOWS = [0.5, 1, 2];
export const DRIP_COLOR = "#3b2a1c"; // brown-black hose
export const isDrip = (p) => !!p && p.kind === "drip";
export const dripOf = (p) => ({ ...DRIP_DEFAULTS, ...(p || {}) });

const ftPx = (base) => (base && base.ftPerPx ? 1 / base.ftPerPx : null); // picture pixels per foot

// One drip line: { ft, holes, gph } (ft and holes are null on a photo with no scale)
export function dripInfo(p, base) {
  const d = dripOf(p);
  const len = lineLength(p.pts || []);
  const ft = base && base.ftPerPx ? len * base.ftPerPx : null;
  const holes = ft != null ? Math.max(1, Math.floor((ft * 12) / d.spacing) + 1) : null;
  return { ft: ft != null ? Math.round(ft) : null, holes, gph: holes != null ? Math.round(holes * d.gph * 10) / 10 : null, size: d.size, spacing: d.spacing, perHole: d.gph };
}

// Where the holes are along the line (for drawing): [[x, y]] every `spacing` inches, or every ~12 px with no scale
export function dripHoles(p, base, maxHoles = 400) {
  const d = dripOf(p);
  const pts = p.pts || [];
  const per = ftPx(base);
  let gap = per ? (d.spacing / 12) * per : 12;
  const total = lineLength(pts);
  if (total / gap > maxHoles) gap = total / maxHoles;
  const out = [];
  let next = gap / 2;
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const seg = Math.hypot(bx - ax, by - ay);
    while (next <= run + seg) {
      const t = seg ? (next - run) / seg : 0;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      next += gap;
    }
    run += seg;
  }
  return out;
}

// Drip lines by zone: [{ zone, name, color, lines, ft, holes, gph, gpm, mixed }]
export function dripZones(data, base) {
  const drips = (data.pipes || []).filter((p) => isDrip(p) && p.pts && p.pts.length >= 2);
  const zones = data.zones || [];
  const groups = new Map();
  for (const p of drips) {
    const k = p.zone || "none";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  return [...groups.entries()].map(([zid, lines]) => {
    const z = zones.find((x) => x.id === zid);
    const info = lines.map((p) => dripInfo(p, base));
    const ft = info.every((i) => i.ft != null) ? info.reduce((s, i) => s + i.ft, 0) : null;
    const holes = info.every((i) => i.holes != null) ? info.reduce((s, i) => s + i.holes, 0) : null;
    const gph = info.every((i) => i.gph != null) ? Math.round(info.reduce((s, i) => s + i.gph, 0) * 10) / 10 : null;
    const mixed = zid !== "none" && (data.heads || []).some((h) => h.zone === zid && (h.type === "spray" || h.type === "rotor"));
    return { zone: zid === "none" ? null : zid, name: z ? z.name : "No zone", color: z ? z.color : "#94a3b8", lines, ft, holes, gph, gpm: gph != null ? Math.round((gph / 60) * 100) / 100 : null, mixed };
  });
}

// "Zone 2 has a drip line and spray heads: drip needs its own zone"
export function dripWarnings(data, base) {
  return dripZones(data, base).filter((z) => z.mixed).map((z) => {
    const types = [...new Set((data.heads || []).filter((h) => h.zone === z.zone && h.type !== "drip").map((h) => (h.type === "rotor" ? "rotors" : "spray heads")))];
    return { zone: z.zone, text: `${z.name} has a drip line and ${types.join(" and ")}: drip needs its own zone (it runs at much lower pressure and for much longer).` };
  });
}

// Parts for drip: per drip zone a pressure regulator and a filter; an end cap per drip line; a connector where each
// line starts; stakes about every 3 ft. → { zones, lines, ft, regulators, filters, endCaps, connectors, stakes, bySize }
export function dripParts(data, base) {
  const zs = dripZones(data, base);
  const lines = zs.flatMap((z) => z.lines);
  const ft = zs.every((z) => z.ft != null) ? zs.reduce((s, z) => s + z.ft, 0) : null;
  const bySize = {};
  for (const p of lines) {
    const d = dripOf(p); const i = dripInfo(p, base);
    bySize[d.size] = (bySize[d.size] || 0) + (i.ft || 0);
  }
  return { zones: zs.length, lines: lines.length, ft, regulators: zs.length, filters: zs.length, endCaps: lines.length, connectors: lines.length,
    stakes: ft != null ? Math.ceil(ft / 3) : 0, bySize };
}

// Garden beds and drip: { bedId: { lines: [{ id, label, ft }], gapSqft, gapShare, gapAt: [x, y] | null } }
// A bed with a drip line through it is watered. Bed areas more than ~1.5 ft from every drip line (and not sprayed)
// are gaps.
export function bedDrip(data, base) {
  const drips = (data.pipes || []).filter((p) => isDrip(p) && p.pts && p.pts.length >= 2);
  const labels = dripLabels(data);
  const per = ftPx(base);
  const reach = per ? 1.5 * per : Math.max(base.w, base.h) * 0.02;
  const out = {};
  for (const bed of data.beds || []) {
    if (!bed.pts || bed.pts.length < 3) continue;
    const b = bed.pts.reduce((q, [x, y]) => [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
    const step = Math.max(1, Math.sqrt(((b[2] - b[0]) * (b[3] - b[1])) / 1600));
    const inBed = [];
    for (let y = b[1] + step / 2; y < b[3]; y += step) for (let x = b[0] + step / 2; x < b[2]; x += step) if (pointInPoly(x, y, bed.pts)) inBed.push([x, y]);
    const through = drips.map((p) => {
      // drip length inside the bed (sampled along the line)
      const samples = dripHoles({ ...p, spacing: 3 }, base, 600);
      const inside = samples.filter(([x, y]) => pointInPoly(x, y, bed.pts)).length;
      const ft = per ? Math.round((inside * 3) / 12) : null;
      return { id: p.id, label: labels.get(p.id), ft, inside };
    }).filter((l) => l.inside > 0);
    if (!through.length) { out[bed.id] = { lines: [], gapSqft: 0, gapShare: 0, gapAt: null }; continue; }
    const heads = (data.heads || []).filter((h) => h.r > 0);
    let gap = 0, gx = 0, gy = 0;
    for (const [x, y] of inBed) {
      if (through.some((l) => distToLine(drips.find((p) => p.id === l.id).pts, x, y) <= reach)) continue;
      if (heads.some((h) => inSpray(h, x, y))) continue;
      gap++; gx += x; gy += y;
    }
    const share = inBed.length ? gap / inBed.length : 0;
    const sqft = per ? (gap * step * step) / (per * per) : null;
    out[bed.id] = { lines: through.map(({ id, label, ft }) => ({ id, label, ft })), gapSqft: sqft != null ? Math.round(sqft) : null, gapShare: share, gapAt: gap ? [gx / gap, gy / gap] : null };
  }
  return out;
}

// "Drip line A", "Drip line B"… in drawing order
export function dripLabels(data) {
  const m = new Map();
  (data.pipes || []).filter(isDrip).forEach((p, i) => m.set(p.id, `Drip line ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) + 1 : ""}`));
  return m;
}

// Bed gaps worth a warning: more than ~3 sq ft (or 8% of the bed on a photo with no scale)
export function dripGapWarnings(data, base) {
  const bd = bedDrip(data, base);
  return (data.beds || []).filter((bed) => bd[bed.id] && bd[bed.id].lines.length && (bd[bed.id].gapSqft != null ? bd[bed.id].gapSqft >= 3 : bd[bed.id].gapShare >= 0.08))
    .map((bed) => ({ bed: bed.id, at: bd[bed.id].gapAt,
      text: `${bed.name || "Garden bed"}: ${bd[bed.id].gapSqft != null ? `about ${bd[bed.id].gapSqft} sq ft` : `about ${Math.round(bd[bed.id].gapShare * 100)}%`} is more than 1.5 ft from the drip line` }));
}

// for the AI prompt: where each drip line runs
export function dripPromptLines(data, base) {
  return (data.pipes || []).filter((p) => isDrip(p) && p.pts && p.pts.length >= 2).map((p) => {
    const a = p.pts[0], b = p.pts[p.pts.length - 1];
    const at = (q) => `${Math.round((q[0] / base.w) * 100)}% across, ${Math.round((q[1] / base.h) * 100)}% down`;
    return `A drip line (thin dark hose lying on the soil) from (${at(a)}) to (${at(b)}): it drips, it never sprays. Show only slightly darker, damp soil along it.`;
  });
}
