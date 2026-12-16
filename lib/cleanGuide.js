// The guide for the clean base picture: the owner's rough outlines (house, driveway, lawn, beds, fences…) drawn on
// the photo in solid colours with their names, and the same outlines as a list, so the AI knows exactly what each
// area is and where its edges are.
import { polyCenter } from "@/lib/designAccuracy";

// colour per kind (and its name for the AI)
const STYLE = {
  House: ["#f59e0b", "orange"], Garage: ["#f59e0b", "orange"], Driveway: ["#64748b", "grey"], Walkway: ["#a3a3a3", "light grey"],
  Patio: ["#a855f7", "purple"], Deck: ["#b45309", "brown"], Pool: ["#0ea5e9", "blue"], Road: ["#334155", "dark grey"],
  "Garden bed": ["#7c2d12", "dark brown"], Lawn: ["#22c55e", "green"], Fence: ["#dc2626", "red"], "Property line": ["#ffffff", "white dashed"],
  Other: ["#ec4899", "pink"],
};
const styleOf = (name) => STYLE[name] || STYLE.Other;

// every outline: { name, kind: "area" | "line", pts, closed }
export function outlinesOf(data) {
  const out = [];
  for (const a of data.dry || []) if (a.pts && a.pts.length >= 3) out.push({ name: a.label && a.label !== "Other" ? a.label : "Other", kind: "area", pts: a.pts });
  for (const a of data.lawn || []) if (a.pts && a.pts.length >= 3) out.push({ name: "Lawn", kind: "area", pts: a.pts });
  for (const a of data.beds || []) if (a.pts && a.pts.length >= 3) out.push({ name: "Garden bed", label: a.name, kind: "area", pts: a.pts });
  for (const f of data.fences || []) if (f.pts && f.pts.length >= 2) out.push({ name: "Fence", kind: "line", pts: f.pts, closed: !!f.closed });
  for (const a of data.property || []) if (a.pts && a.pts.length >= 3) out.push({ name: "Property line", kind: "line", pts: a.pts, closed: true });
  return out;
}

// "House, Driveway, Lawn ×2, Fence, Deck"
export function outlineSummary(data) {
  const n = new Map();
  for (const o of outlinesOf(data)) n.set(o.name, (n.get(o.name) || 0) + 1);
  return [...n.entries()].map(([k, c]) => (c > 1 ? `${k} ×${c}` : k)).join(", ");
}

const pct = (v, of) => Math.round((v / of) * 100);
// for the AI: "House (orange): covers 31–55% across, 20–46% down"
export function guideLines(data, base) {
  return outlinesOf(data).map((o) => {
    const nm = styleOf(o.name)[1];
    const xs = o.pts.map((q) => q[0]), ys = o.pts.map((q) => q[1]);
    const label = o.label && o.label !== o.name ? `${o.name} "${o.label}"` : o.name;
    if (o.kind === "line" && !o.closed) {
      const a = o.pts[0], b = o.pts[o.pts.length - 1];
      return `${label} (${nm} line): from ${pct(a[0], base.w)}% across, ${pct(a[1], base.h)}% down to ${pct(b[0], base.w)}% across, ${pct(b[1], base.h)}% down.`;
    }
    return `${label} (${nm}): covers ${pct(Math.min(...xs), base.w)}–${pct(Math.max(...xs), base.w)}% across, ${pct(Math.min(...ys), base.h)}–${pct(Math.max(...ys), base.h)}% down.`;
  });
}

// The guide picture: the photo with every outline in a solid colour and its name. → canvas (W×H, the photo's size)
export function guideCanvas(photo, data, base, W, H) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.drawImage(photo, 0, 0, W, H);
  const sx = W / base.w, sy = H / base.h;
  const u = Math.max(W, H) / 900;
  const path = (pts, closed) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * sx, y * sy) : ctx.moveTo(x * sx, y * sy))); if (closed) ctx.closePath(); };
  const list = outlinesOf(data);
  // areas first (lawn under everything), then lines
  const order = [...list.filter((o) => o.name === "Lawn"), ...list.filter((o) => o.kind === "area" && o.name !== "Lawn"), ...list.filter((o) => o.kind === "line")];
  for (const o of order) {
    const [col] = styleOf(o.name);
    ctx.save();
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    if (o.kind === "area") {
      path(o.pts, true);
      ctx.globalAlpha = o.name === "Lawn" ? 0.3 : 0.45; ctx.fillStyle = col; ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 3.5 * u; ctx.stroke();
    } else {
      path(o.pts, o.closed);
      ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.lineWidth = 7 * u; ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 4.5 * u;
      if (o.name === "Property line") ctx.setLineDash([14 * u, 9 * u]);
      ctx.stroke();
    }
    ctx.restore();
  }
  // names (nudged apart so none overlap, kept inside the picture)
  const placed = [];
  for (const o of order) {
    const [col] = styleOf(o.name);
    const mid = (pts) => { const a = pts[Math.floor((pts.length - 1) / 2)], b = pts[Math.ceil((pts.length - 1) / 2)]; return a === b && pts.length > 1 ? a : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    const [x, y] = o.kind === "area" ? polyCenter(o.pts) : mid(o.pts);
    const text = o.label && o.label !== o.name ? `${o.name}: ${o.label}` : o.name;
    const fs = Math.round(15 * u);
    ctx.save();
    ctx.font = `800 ${fs}px system-ui, -apple-system, sans-serif`;
    const tw = ctx.measureText(text).width;
    const bw = tw + 12 * u, bh = fs * 1.5;
    let px = Math.min(W - bw / 2 - 4 * u, Math.max(bw / 2 + 4 * u, x * sx)), py = Math.min(H - bh / 2 - 4 * u, Math.max(bh / 2 + 4 * u, y * sy));
    const hit = (cx, cy) => placed.some((q) => Math.abs(q[0] - cx) < (q[2] + bw) / 2 + 3 * u && Math.abs(q[1] - cy) < (q[3] + bh) / 2 + 3 * u);
    for (let k = 1; k <= 12 && hit(px, py); k++) {
      const dy = Math.ceil(k / 2) * (bh + 4 * u) * (k % 2 ? 1 : -1);
      const ny = Math.min(H - bh / 2 - 4 * u, Math.max(bh / 2 + 4 * u, y * sy + dy));
      if (!hit(px, ny)) { py = ny; break; }
    }
    placed.push([px, py, bw, bh]);
    ctx.fillStyle = "rgba(15,23,42,.85)";
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(px - tw / 2 - 6 * u, py - fs * 0.75, tw + 12 * u, fs * 1.5, 6 * u) : ctx.rect(px - tw / 2 - 6 * u, py - fs * 0.75, tw + 12 * u, fs * 1.5); ctx.fill();
    ctx.fillStyle = col === "#ffffff" ? "#fff" : col; ctx.fillRect(px - tw / 2 - 6 * u, py + fs * 0.62, tw + 12 * u, 2.5 * u);
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, px, py);
    ctx.restore();
  }
  return c;
}
