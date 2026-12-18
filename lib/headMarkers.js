// "Heads" on the AI render: every sprinkler head marked exactly where it is in the design (never by the AI) — a
// round marker in its zone colour with its number (same numbers as the design studio), a tiny shape for the type,
// and a short arrow for part-circle heads. Used on screen (RenderOverlay), on the client page and on saved copies.
import { HEAD_TYPES } from "@/lib/designs";
import { zoneTitle } from "@/lib/pipeOverlay";
import { dripZones } from "@/lib/drip";
import { headEq, eqName, headGroups } from "@/lib/equipment";

export const HEAD_SHORT = { spray: "Spray heads", rotor: "Rotors", drip: "Drip emitters" };
export const hasHeads = (data) => (data.heads || []).length > 0;
// on unless turned off; starts on when Pipes is on
export const headsOn = (opts = {}) => (opts.heads === undefined ? !!opts.pipes : !!opts.heads);

// marker radius in picture pixels: scales with the picture, but at least `minPx` screen/canvas pixels
export function markerRadius(base, scale, minPx = 11) {
  return Math.max(Math.max(base.w, base.h) / 95, scale ? minPx / scale : 0);
}

// Where each marker's number badge goes: on the head, nudged apart when heads are close.
// → [{ h, n, x, y, bx, by, moved }]  (x,y = the head; bx,by = the badge)
export function markerLayout(data, R) {
  const heads = data.heads || [];
  const items = heads.map((h, i) => ({ h, n: i + 1, x: h.x, y: h.y, bx: h.x, by: h.y }));
  const gap = R * 2.15;
  for (let it = 0; it < 24; it++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      let dx = b.bx - a.bx, dy = b.by - a.by;
      let d = Math.hypot(dx, dy);
      if (d >= gap) continue;
      if (d < 0.01) { dx = 1; dy = 0.4; d = Math.hypot(dx, dy); }
      const push = (gap - d) / 2 + 0.5;
      a.bx -= (dx / d) * push; a.by -= (dy / d) * push;
      b.bx += (dx / d) * push; b.by += (dy / d) * push;
      moved = true;
    }
    if (!moved) break;
  }
  return items.map((m) => ({ ...m, moved: Math.hypot(m.bx - m.x, m.by - m.y) > R * 0.35 }));
}

// "Head 4 · Rotor · 180° · Zone 1 – Front lawn · ~32 ft throw"
export function headCard(data, base, h, n) {
  const zi = (data.zones || []).findIndex((z) => z.id === h.zone);
  const t = HEAD_TYPES[h.type] ? HEAD_TYPES[h.type].label.replace(" head", "").replace("Drip emitter", "Drip") : "Head";
  const e = headEq(h, data);
  const name = e ? (e.legacy ? e.model : eqName(e)) : "";
  const parts = [`Head ${n}`, ...(name ? [name] : []), t, ...(e && e.nozzle ? [`${e.nozzle} nozzle`] : [])];
  if (h.type !== "drip" && h.arc) parts.push(h.arc >= 360 ? "full circle" : `${Math.round(h.arc)}°`);
  if (zi >= 0) parts.push(zoneTitle(data.zones[zi], zi));
  if (h.type !== "drip" && h.r && base && base.ftPerPx) parts.push(`~${Math.round(h.r * base.ftPerPx)} ft throw`);
  return parts.join(" · ");
}

// [{ type, label, count }] for the legend, in spray / rotor / drip order
export function headCounts(data, base) {
  const c = { spray: 0, rotor: 0, drip: 0 };
  for (const h of data.heads || []) if (c[h.type] !== undefined) c[h.type]++;
  // by brand and model when they're set ("Hunter PGP Ultra: 3"), otherwise by kind
  const gs = headGroups(data);
  const rows = gs.some((g) => g.name)
    ? gs.map((g) => ({ type: g.type, label: g.name || `${HEAD_SHORT[g.type]} (not set)`, count: g.count }))
    : ["spray", "rotor", "drip"].filter((t) => c[t]).map((t) => ({ type: t, label: HEAD_SHORT[t], count: c[t] }));
  // drip lines water too: shown in the Heads view as well
  const dz = dripZones(data, base);
  if (dz.length) {
    const ft = dz.every((z) => z.ft != null) ? dz.reduce((s2, z) => s2 + z.ft, 0) : null;
    const n = dz.reduce((s2, z) => s2 + z.lines.length, 0);
    rows.push({ type: "dripline", label: n === 1 ? "Drip line" : "Drip lines", count: ft != null ? `~${ft} ft` : n });
  }
  return rows;
}

// direction arrow for a part-circle head: from the marker's edge outward along the middle of its spray
export function arrowFor(h, R) {
  if (h.type === "drip" || !h.arc || h.arc >= 360) return null;
  const a = ((h.rot - 90) * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  const s = [h.x + ux * R * 1.05, h.y + uy * R * 1.05], e = [h.x + ux * R * 2.1, h.y + uy * R * 2.1];
  const px = -uy, py = ux, k = R * 0.42;
  return { s, e, head: [[e[0] + ux * k * 0.9, e[1] + uy * k * 0.9], [e[0] + px * k, e[1] + py * k], [e[0] - px * k, e[1] - py * k]] };
}

// ---------- canvas ----------
export function drawHeads(ctx, data, base, rect, col) {
  const sx = rect.dw / base.w;
  const R = markerRadius(base, sx, rect.dw / 85);
  const items = markerLayout(data, R);
  ctx.save();
  ctx.setTransform(sx, 0, 0, rect.dh / base.h, rect.ox, rect.oy);
  const u = R / 10;
  for (const m of items) {
    const c = col(m.h.zone);
    // arrow
    const ar = arrowFor({ ...m.h, x: m.x, y: m.y }, R);
    if (ar && !m.moved) {
      ctx.lineCap = "round";
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 4.4 * u; line(ctx, ar.s, ar.e); ctx.stroke();
      ctx.strokeStyle = c; ctx.lineWidth = 2.4 * u; line(ctx, ar.s, ar.e); ctx.stroke();
      ctx.fillStyle = c; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.4 * u; ctx.lineJoin = "round";
      ctx.beginPath(); ar.head.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // nudged: a small dot on the head and a leader to the badge
    if (m.moved) {
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * u; line(ctx, [m.x, m.y], [m.bx, m.by]); ctx.stroke();
      ctx.beginPath(); ctx.arc(m.x, m.y, 3.4 * u, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5 * u; ctx.stroke();
    }
    // the marker: shadow, white edge, zone colour, number
    ctx.beginPath(); ctx.arc(m.bx, m.by + 1.2 * u, R + 1.6 * u, 0, Math.PI * 2); ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fill();
    ctx.beginPath(); ctx.arc(m.bx, m.by, R, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.2 * u; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `800 ${R * (m.n > 9 ? 0.95 : 1.1)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    ctx.fillText(String(m.n), m.bx - 0.6 * u, m.by + 0.4 * u);
    // type shape, bottom-right of the marker
    typeShape(ctx, m.h.type, m.bx + R * 0.78, m.by + R * 0.78, R * 0.38, c);
  }
  ctx.restore();
}
function line(ctx, a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }

// spray: solid dot · rotor: ring with a notch · drip: small square
export function typeShape(ctx, type, x, y, s, c) {
  ctx.save();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, s * 1.25, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = c; ctx.strokeStyle = c;
  if (type === "rotor") {
    ctx.lineWidth = s * 0.5; ctx.beginPath(); ctx.arc(x, y, s * 0.72, -Math.PI / 2 + 0.7, -Math.PI / 2 - 0.7 + Math.PI * 2); ctx.stroke();
  } else if (type === "drip") {
    ctx.fillRect(x - s * 0.72, y - s * 0.72, s * 1.44, s * 1.44);
  } else {
    ctx.beginPath(); ctx.arc(x, y, s * 0.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
