// AI render accuracy: numbered heads, dry areas (driveways, walkways…), overspray checks, and keeping the AI's
// changes inside the drawn spray areas (everything else stays the original photo).
// All positions are picture pixels of the design's base photo (base.w × base.h).
import { sprayPath, HEAD_TYPES } from "@/lib/designs";

export const DRY_LABELS = ["Driveway", "Road", "Walkway", "Patio", "Pool", "Deck", "House", "Other"];
// What the Outline tool can draw. list = where it's kept in the design data: dry (stays dry, warns), beds (garden),
// lawn (gets watered), fences (a line, not a closed shape).
export const OUTLINE_KINDS = [
  { key: "Driveway", list: "dry" }, { key: "Walkway", list: "dry" }, { key: "Patio", list: "dry" }, { key: "Pool", list: "dry" },
  { key: "Deck", list: "dry" }, { key: "House", list: "dry" }, { key: "Garden bed", list: "beds" }, { key: "Lawn", list: "lawn" },
  { key: "Fence", list: "fences", line: true },
  { key: "Property line", list: "property" },
];
// also offered when changing what an outline is (Find can make these)
export const MORE_KINDS = [{ key: "Road", list: "dry" }, { key: "Other", list: "dry" }];
export const kindOf = (list, item) => (list === "dry" ? item.label || "Other" : list === "beds" ? "Garden bed" : list === "lawn" ? "Lawn" : list === "property" ? "Property line" : "Fence");
export const listOfKind = (key) => ([...OUTLINE_KINDS, ...MORE_KINDS].find((k) => k.key === key) || { list: "dry" }).list;
export const dryName = (a) => (a && a.label && a.label !== "Other" ? a.label.toLowerCase() : "dry area");

// heads are numbered in the order they were added (Head 1, Head 2 …): the same numbers in the warnings,
// the edit panel and what the AI is told
export function headNumbers(data) {
  return new Map((data.heads || []).map((h, i) => [h.id, i + 1]));
}

// ---------- geometry ----------
export function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// is (x, y) watered by head h? (rot: 0 = up, clockwise; arc degrees wide, centred on rot)
export function inSpray(h, x, y) {
  const dx = x - h.x, dy = y - h.y;
  if (dx * dx + dy * dy > h.r * h.r) return false;
  if (h.type === "drip" || h.arc >= 360) return true;
  const a = (Math.atan2(dx, -dy) * 180) / Math.PI;
  let d = Math.abs((((a - h.rot) % 360) + 540) % 360 - 180);
  return d <= h.arc / 2 + 1e-6;
}
// do segments a–b and c–d cross?
export function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by);
}
export const lineLength = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
// nearest distance from (x, y) to an open line
export function distToLine(pts, x, y) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

// Which heads water each garden bed: { bedId: [head numbers] } (a head counts if it covers 5% of the bed)
export function bedWatering(data) {
  const nums = headNumbers(data);
  const out = {};
  for (const bed of data.beds || []) {
    if (!bed.pts || bed.pts.length < 3) continue;
    const b = bbox(bed.pts);
    const step = Math.max(1, Math.sqrt(((b[2] - b[0]) * (b[3] - b[1])) / 1500));
    const pts = [];
    for (let y = b[1] + step / 2; y < b[3]; y += step) for (let x = b[0] + step / 2; x < b[2]; x += step) if (pointInPoly(x, y, bed.pts)) pts.push([x, y]);
    out[bed.id] = (data.heads || []).filter((h) => h.r > 0 && pts.length && pts.filter(([x, y]) => inSpray(h, x, y)).length / pts.length >= 0.05).map((h) => nums.get(h.id));
  }
  return out;
}

export function polyArea(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(s / 2);
}
const bbox = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
export const polyCenter = (pts) => { const b = bbox(pts); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };

// ---------- overspray ----------
// Every head whose spray lands on a dry area: [{ head, n, area, label, amount, text }], biggest first.
// amount: square feet on measured (satellite) pictures, otherwise the share of that head's spray.
export function overspray(data, base) {
  const dry = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!dry.length && !(data.fences || []).some((f) => f.pts && f.pts.length >= 2 && f.property !== false)) return [];
  const nums = headNumbers(data);
  const ft = base && base.ftPerPx;
  const out = [];
  for (const h of data.heads || []) {
    if (!h.r) continue;
    const step = Math.max(h.r / 28, 0.25);
    const hb = [h.x - h.r, h.y - h.r, h.x + h.r, h.y + h.r];
    let total = 0;
    const per = new Map();
    const boxes = dry.map((a) => ({ a, b: bbox(a.pts) }));
    for (let y = hb[1] + step / 2; y < hb[3]; y += step) {
      for (let x = hb[0] + step / 2; x < hb[2]; x += step) {
        if (!inSpray(h, x, y)) continue;
        total++;
        for (const { a, b } of boxes) {
          if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
          if (pointInPoly(x, y, a.pts)) { per.set(a.id, (per.get(a.id) || 0) + 1); break; }
        }
      }
    }
    // past a fence on the property line: spray that has to cross the fence to get there
    const props = (data.fences || []).filter((f) => f.pts && f.pts.length >= 2 && f.property !== false);
    if (props.length) {
      let past = 0;
      for (let y = hb[1] + step / 2; y < hb[3]; y += step) for (let x = hb[0] + step / 2; x < hb[2]; x += step) {
        if (!inSpray(h, x, y)) continue;
        if (props.some((f) => f.pts.some((q, i) => i > 0 && crosses(h.x, h.y, x, y, f.pts[i - 1][0], f.pts[i - 1][1], q[0], q[1])))) past++;
      }
      const sqft = ft ? past * step * step * ft * ft : null;
      const share = total ? past / total : 0;
      if (ft ? sqft >= 2 : share >= 0.02) {
        const amount = ft ? `about ${Math.max(1, Math.round(sqft))} sq ft` : `about ${Math.max(1, Math.round(share * 100))}% of its spray`;
        out.push({ head: h.id, n: nums.get(h.id), area: "fence", label: "fence", amount, size: ft ? sqft : share * 1000,
          past: true, text: `Head ${nums.get(h.id)} sprays past the fence: ${amount}` });
      }
    }
    for (const [aid, cnt] of per) {
      const a = dry.find((x) => x.id === aid);
      const sqft = ft ? cnt * step * step * ft * ft : null;
      const share = total ? cnt / total : 0;
      if (ft ? sqft < 2 : share < 0.02) continue; // a sliver along the edge isn't worth a warning
      const amount = ft ? `about ${Math.max(1, Math.round(sqft))} sq ft` : `about ${Math.max(1, Math.round(share * 100))}% of its spray`;
      out.push({ head: h.id, n: nums.get(h.id), area: aid, label: dryName(a), amount, size: ft ? sqft : share * 1000,
        text: `Head ${nums.get(h.id)} sprays the ${dryName(a)}: ${amount}` });
    }
  }
  return out.sort((a, b) => b.size - a.size);
}

// ---------- what the AI is told ----------
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const SCREEN = ["up", "up and to the right", "right", "down and to the right", "down", "down and to the left", "left", "up and to the left"];
function where(x, y, base) {
  const col = x < base.w / 3 ? "left" : x > (base.w * 2) / 3 ? "right" : "middle";
  const row = y < base.h / 3 ? "top" : y > (base.h * 2) / 3 ? "bottom" : "middle";
  const spot = row === "middle" && col === "middle" ? "centre" : row === "middle" ? `middle ${col}` : col === "middle" ? `${row} middle` : `${row} ${col}`;
  return `${spot} of the picture (${Math.round((x / base.w) * 100)}% across, ${Math.round((y / base.h) * 100)}% down)`;
}
const pattern = (h) => (h.type === "drip" ? "drip watering a small circle" : h.arc >= 360 ? "full circle" : h.arc === 180 ? "half circle" : h.arc === 90 ? "quarter circle" : h.arc === 270 ? "three-quarter circle" : `${Math.round(h.arc)}° fan`);
// one line per head: "Head 3 (Front lawn): spray head, quarter circle, throws about 12 ft, pointing north-east, at the top right …"
export function headLines(data, base, { short = false } = {}) {
  const north = base && (base.source === "satellite" || base.source === "aerial"); // satellite pictures have north up
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z.name]));
  return (data.heads || []).map((h, i) => {
    const dir = Math.round((((h.rot || 0) % 360) + 360) % 360 / 45) % 8;
    const throwTxt = base && base.ftPerPx ? `throws about ${Math.round(h.r * base.ftPerPx)} ft` : `throws about ${Math.round((h.r / base.w) * 100)}% of the picture's width`;
    const aim = h.type === "drip" || h.arc >= 360 ? "" : `, pointing ${north ? COMPASS[dir] : SCREEN[dir]}`;
    if (short) return `Head ${i + 1}: ${h.type}, ${pattern(h)}, ${base && base.ftPerPx ? `${Math.round(h.r * base.ftPerPx)} ft` : `${Math.round((h.r / base.w) * 100)}% wide`}${aim.replace(", pointing ", ", ")}, at ${Math.round((h.x / base.w) * 100)}% across ${Math.round((h.y / base.h) * 100)}% down.`;
    return `Head ${i + 1}${zones[h.zone] ? ` (${zones[h.zone]})` : ""}: ${HEAD_TYPES[h.type] ? HEAD_TYPES[h.type].label.toLowerCase() : "head"}, ${pattern(h)}, ${throwTxt}${aim}, at the ${where(h.x, h.y, base)}.`;
  });
}
export function bedLines(data, base) {
  return (data.beds || []).filter((a) => a.pts && a.pts.length >= 3).map((a) => {
    const [x, y] = polyCenter(a.pts);
    return `${a.name || "Garden bed"} around the ${where(x, y, base)} (dotted brown outline in image 2): mulch and plants, keep them as they are.`;
  });
}
export function fenceLines(data, base) {
  return (data.fences || []).filter((f) => f.pts && f.pts.length >= 2).map((f) => {
    const [a, b] = [f.pts[0], f.pts[f.pts.length - 1]];
    const at = (q) => `${Math.round((q[0] / base.w) * 100)}% across, ${Math.round((q[1] / base.h) * 100)}% down`;
    return `Fence${f.property !== false ? " on the property line" : ""} from (${at(a)}) to (${at(b)}) (solid brown line in image 2)${f.property !== false ? ": no water goes past it" : ""}.`;
  });
}
export function dryLines(data, base) {
  return (data.dry || []).filter((a) => a.pts && a.pts.length >= 3).map((a) => {
    const [x, y] = polyCenter(a.pts);
    return `${a.label && a.label !== "Other" ? a.label : "Hard surface"} around the ${where(x, y, base)} (outlined with a dashed red line in image 2).`;
  });
}

// ---------- drawing helpers (canvas, picture pixels scaled to the canvas) ----------
function sprayShape(ctx, h) {
  if (h.type === "drip") { ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); return; }
  ctx.beginPath();
  const p = new Path2D(sprayPath(h));
  return p;
}
function polyPath(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Dry areas drawn on a canvas: grey hatching and an outline (plan sheet "Show dry areas", guide picture uses red)
export function drawDry(ctx, data, rect, base, { color = "rgba(148,163,184,.95)", labels = true, k = 1 } = {}) {
  const dry = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!dry.length) return;
  const sx = rect.dw / base.w, sy = rect.dh / base.h;
  ctx.save();
  ctx.translate(rect.ox, rect.oy);
  ctx.scale(sx, sy);
  const lw = (2 * k) / Math.min(sx, sy);
  for (const a of dry) {
    if (a.label === "House") { // the house: a solid dark outline, no hatching
      polyPath(ctx, a.pts);
      ctx.globalAlpha = 1; ctx.fillStyle = "rgba(15,23,42,.28)"; ctx.fill();
      ctx.strokeStyle = color === "rgba(148,163,184,.95)" ? "#0f172a" : color; ctx.lineWidth = lw * 1.4; ctx.stroke();
      if (labels) { const [cx, cy] = polyCenter(a.pts); const fs = (13 * k) / Math.min(sx, sy); ctx.font = `800 ${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = fs * 0.28; ctx.strokeStyle = "rgba(15,23,42,.85)"; ctx.strokeText("House", cx, cy); ctx.fillStyle = "#fff"; ctx.fillText("House", cx, cy); }
      continue;
    }
    polyPath(ctx, a.pts);
    ctx.save();
    ctx.clip();
    const b = bbox(a.pts);
    ctx.strokeStyle = color; ctx.globalAlpha = 0.55; ctx.lineWidth = lw * 0.8;
    const gap = 12 * k / Math.min(sx, sy);
    ctx.beginPath();
    for (let t = b[0] - (b[3] - b[1]); t < b[2]; t += gap) { ctx.moveTo(t, b[3]); ctx.lineTo(t + (b[3] - b[1]), b[1]); }
    ctx.stroke();
    ctx.restore();
    polyPath(ctx, a.pts);
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash([8 * k / Math.min(sx, sy), 6 * k / Math.min(sx, sy)]);
    ctx.stroke(); ctx.setLineDash([]);
    if (labels && a.label) {
      const [cx, cy] = polyCenter(a.pts);
      const fs = (13 * k) / Math.min(sx, sy);
      ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = fs * 0.28; ctx.strokeStyle = "rgba(15,23,42,.85)"; ctx.strokeText(a.label, cx, cy);
      ctx.fillStyle = "#fff"; ctx.fillText(a.label, cx, cy);
    }
  }
  ctx.restore();
}

// Garden beds on a canvas: light brown fill and a dotted brown outline
export function drawBeds(ctx, data, rect, base, { color = "#b45309", labels = true, k = 1 } = {}) {
  const list = (data.beds || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!list.length) return;
  const sx = rect.dw / base.w, sy = rect.dh / base.h, m = Math.min(sx, sy);
  ctx.save(); ctx.translate(rect.ox, rect.oy); ctx.scale(sx, sy);
  for (const a of list) {
    polyPath(ctx, a.pts);
    ctx.fillStyle = "rgba(180,83,9,.16)"; ctx.fill();
    ctx.strokeStyle = color; ctx.lineCap = "round"; ctx.setLineDash([0.1, (6 * k) / m]); ctx.lineWidth = (3.4 * k) / m; ctx.stroke(); ctx.setLineDash([]);
    if (labels) {
      const [cx, cy] = polyCenter(a.pts); const fs = (12 * k) / m; const t = a.name || "Garden bed";
      ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = fs * 0.28; ctx.strokeStyle = "rgba(15,23,42,.85)"; ctx.strokeText(t, cx, cy); ctx.fillStyle = "#fed7aa"; ctx.fillText(t, cx, cy);
    }
  }
  ctx.restore();
}
// Fence lines on a canvas: a brown line with post marks
export function drawFences(ctx, data, rect, base, { color = "#92400e", k = 1 } = {}) {
  const list = (data.fences || []).filter((f) => f.pts && f.pts.length >= 2);
  if (!list.length) return;
  const sx = rect.dw / base.w, sy = rect.dh / base.h, m = Math.min(sx, sy);
  ctx.save(); ctx.translate(rect.ox, rect.oy); ctx.scale(sx, sy);
  for (const f of list) {
    ctx.beginPath(); f.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = "rgba(15,23,42,.6)"; ctx.lineWidth = (6 * k) / m; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = (3.5 * k) / m; ctx.stroke();
    const gap = (22 * k) / m;
    for (let i = 1; i < f.pts.length; i++) {
      const [ax, ay] = f.pts[i - 1], [bx, by] = f.pts[i], L = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d <= L; d += gap) { const x = ax + ((bx - ax) * d) / (L || 1), y = ay + ((by - ay) * d) / (L || 1); ctx.beginPath(); ctx.arc(x, y, (2.6 * k) / m, 0, Math.PI * 2); ctx.fillStyle = "#fde68a"; ctx.fill(); }
    }
  }
  ctx.restore();
}
// every kind of outline (the "Areas" switch, the guide picture)
export function drawOutlines(ctx, data, rect, base, opts = {}) {
  drawLawn(ctx, data, rect, base, opts);
  drawBeds(ctx, data, rect, base, opts);
  drawDry(ctx, data, rect, base, opts);
  drawFences(ctx, data, rect, base, opts);
}
// which kinds an "Areas" picture shows (plan sheet legend)
export function outlineLegend(data) {
  const bits = [];
  const dry = [...new Set((data.dry || []).filter((a) => a.pts && a.pts.length >= 3).map((a) => a.label || "Other"))];
  bits.push(...dry);
  if ((data.beds || []).some((a) => a.pts && a.pts.length >= 3)) bits.push("Garden bed");
  if ((data.lawn || []).some((a) => a.pts && a.pts.length >= 3)) bits.push("Lawn");
  if ((data.fences || []).some((f) => f.pts && f.pts.length >= 2)) bits.push("Fence");
  return bits;
}

// Numbered dots at every head (the guide picture for the AI)
export function drawHeadNumbers(ctx, data, rect, base) {
  const sx = rect.dw / base.w, sy = rect.dh / base.h;
  const R = Math.max(9, Math.round(Math.min(rect.dw, rect.dh) / 70));
  (data.heads || []).forEach((h, i) => {
    const x = rect.ox + h.x * sx, y = rect.oy + h.y * sy;
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fillStyle = "#facc15"; ctx.fill();
    ctx.lineWidth = Math.max(2, R / 5); ctx.strokeStyle = "#111827"; ctx.stroke();
    ctx.fillStyle = "#111827"; ctx.font = `800 ${Math.round(R * 1.15)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), x, y + R * 0.06);
  });
}

// ---------- keep the AI inside the spray areas ----------
// Soft mask (0–255 per pixel, W × H): the spray areas, a little around the pipes and parts (trenches, valve-box
// lids), feathered by about 2 ft; dry areas cut out.
// opts: { trenches = true (pipes and parts too), featherFt = 2 }: the water painter uses the sprays alone, softly edged
export function keepMask(data, base, W, H, { trenches = true, featherFt = 2 } = {}) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  const s = W / base.w;
  const ft = base.ftPerPx ? 1 / base.ftPerPx : base.w * 0.012; // picture pixels per foot (photos: ~1.2% of the width)
  const feather = Math.max(trenches ? 3 : 1.5, featherFt * ft * s); // canvas pixels
  ctx.setTransform(s, 0, 0, H / base.h, 0, 0);
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.lineWidth = feather / s; // grows each shape by half the feather so the full-strength part covers the drawn shape
  // fences on the property line: nothing from the AI on the far side of a fence from each head
  const props = (data.fences || []).filter((f) => f.pts && f.pts.length >= 2 && f.property !== false);
  const tmp = props.length ? document.createElement("canvas") : null;
  const tctx = tmp ? (tmp.width = W, tmp.height = H, tmp.getContext("2d")) : null;
  for (const h of data.heads || []) {
    const g = tctx || ctx;
    if (tctx) { tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, W, H); tctx.setTransform(s, 0, 0, H / base.h, 0, 0); tctx.fillStyle = "#fff"; tctx.strokeStyle = "#fff"; tctx.lineJoin = "round"; tctx.lineWidth = feather / s; }
    const p = sprayShape(g, h);
    if (p) { g.fill(p); g.stroke(p); } else { g.fill(); g.stroke(); }
    if (tctx) {
      tctx.globalCompositeOperation = "destination-out";
      const far = base.w + base.h;
      for (const f of props) for (let i = 1; i < f.pts.length; i++) {
        const [a, b] = [f.pts[i - 1], f.pts[i]];
        const away = (q) => { const dx = q[0] - h.x, dy = q[1] - h.y, L = Math.hypot(dx, dy) || 1; return [q[0] + (dx / L) * far, q[1] + (dy / L) * far]; };
        const [a2, b2] = [away(a), away(b)];
        tctx.beginPath(); tctx.moveTo(a[0], a[1]); tctx.lineTo(b[0], b[1]); tctx.lineTo(b2[0], b2[1]); tctx.lineTo(a2[0], a2[1]); tctx.closePath(); tctx.fill();
      }
      tctx.globalCompositeOperation = "source-over";
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(tmp, 0, 0); ctx.restore();
    }
  }
  ctx.lineWidth = 2 * ft; // pipe trenches
  for (const p of trenches ? data.pipes || [] : []) {
    if (!p.pts || p.pts.length < 2) continue;
    ctx.beginPath(); p.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  }
  for (const p of trenches ? data.parts || [] : []) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.5 * ft, 0, Math.PI * 2); ctx.fill(); }
  const keep = alpha(ctx, W, H);
  blur(keep, W, H, Math.max(1, Math.round(feather / 3)));
  // dry areas: nothing from the AI there (a touch of softening so the edge isn't jagged)
  const dry = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3);
  if (dry.length) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.setTransform(s, 0, 0, H / base.h, 0, 0);
    for (const a of dry) { polyPath(ctx, a.pts); ctx.fill(); }
    const d = alpha(ctx, W, H);
    blur(d, W, H, Math.max(1, Math.round(feather / 10)));
    for (let i = 0; i < keep.length; i++) keep[i] = (keep[i] * (255 - d[i])) / 255;
  }
  return keep;
}
function alpha(ctx, W, H) {
  const px = ctx.getImageData(0, 0, W, H).data;
  const a = new Uint8ClampedArray(W * H);
  for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3];
  return a;
}
// three box blurs ≈ a gaussian; in place
export function blur(a, W, H, r) {
  const tmp = new Float32Array(a.length);
  const pass = (src, dst, horiz) => {
    const n = horiz ? W : H, m = horiz ? H : W, win = r * 2 + 1;
    for (let j = 0; j < m; j++) {
      const at = (i) => (horiz ? j * W + i : i * W + j);
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[at(Math.min(n - 1, Math.max(0, i)))];
      for (let i = 0; i < n; i++) {
        dst[at(i)] = sum / win;
        sum += src[at(Math.min(n - 1, i + r + 1))] - src[at(Math.max(0, i - r))];
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, tmp, true); pass(tmp, a, false); }
}

// The mask for ChatGPT's image edit: see-through where it may paint (the spray areas), solid elsewhere. PNG data URL.
export function editMaskPng(data, base, W, H) {
  const keep = keepMask(data, base, W, H);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  const im = ctx.createImageData(W, H);
  for (let i = 0; i < keep.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 0; im.data[i * 4 + 3] = keep[i] > 24 ? 0 : 255; }
  ctx.putImageData(im, 0, 0);
  return c.toDataURL("image/png");
}

// small grey copies for lining up
function grey(img, w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  return g;
}

// Lines the AI picture up with the photo: tries small zooms and shifts and keeps the one where everything outside the
// spray areas (which should be unchanged) matches best. → { s, dx, dy } as fractions of the picture.
export function alignAi(ai, photo, keep, W, H) {
  const w = 160, h = Math.max(40, Math.round((160 * H) / W));
  const A = grey(ai, w, h), P = grey(photo, w, h);
  const wt = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) wt[y * w + x] = 1 - keep[Math.min(H - 1, Math.round(((y + 0.5) * H) / h)) * W + Math.min(W - 1, Math.round(((x + 0.5) * W) / w))] / 255;
  const score = (s, dx, dy) => {
    let sum = 0, n = 0;
    for (let y = 2; y < h - 2; y += 2) for (let x = 2; x < w - 2; x += 2) {
      const q = wt[y * w + x];
      if (q < 0.5) continue;
      // photo pixel (x, y) shows AI pixel: centre + (x - centre - dx) / s
      const ax = Math.round(w / 2 + (x - w / 2 - dx) / s), ay = Math.round(h / 2 + (y - h / 2 - dy) / s);
      if (ax < 0 || ay < 0 || ax >= w || ay >= h) continue;
      sum += Math.abs(A[ay * w + ax] - P[y * w + x]); n++;
    }
    return n > 50 ? sum / n : Infinity;
  };
  const base = score(1, 0, 0);
  let best = { s: 1, dx: 0, dy: 0, v: base };
  const R = Math.round(w * 0.04);
  for (const s of [0.96, 0.98, 1, 1.02, 1.04]) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const v = score(s, dx, dy);
    if (v < best.v) best = { s, dx, dy, v };
  }
  // only move it if that's clearly better (otherwise a flat lawn could "match" anywhere)
  if (!(best.v < base * 0.94)) return { s: 1, dx: 0, dy: 0, moved: false };
  return { s: best.s, dx: best.dx / w, dy: best.dy / h, moved: true };
}

// The AI render kept only inside the spray areas: lined up, then blended over the original photo.
// ai, photo: loaded images. Returns a canvas at the photo's size (W × H).
export function trimToSpray(ai, photo, data, base, W, H) {
  const keep = keepMask(data, base, W, H);
  const fit = alignAi(ai, photo, keep, W, H);
  const draw = (img, t) => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (t) { ctx.translate(W / 2 + t.dx * W, H / 2 + t.dy * H); ctx.scale(t.s, t.s); ctx.drawImage(img, -W / 2, -H / 2, W, H); }
    else ctx.drawImage(img, 0, 0, W, H);
    return c;
  };
  const out = draw(photo);
  const octx = out.getContext("2d", { willReadFrequently: true });
  const o = octx.getImageData(0, 0, W, H);
  const a = draw(ai, fit).getContext("2d").getImageData(0, 0, W, H).data;
  // AI pictures often come back a little brighter or more colourful: match its colours to the photo, measured
  // where both should be the same (outside the sprays), so there's no seam at the edge of the spray areas
  const sum = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < keep.length; i += 7) {
    const j = i * 4;
    if (keep[i] > 8 || a[j + 3] < 255) continue;
    for (let c = 0; c < 3; c++) { sum[c] += o.data[j + c]; sum[c + 3] += a[j + c]; }
  }
  const gain = [0, 1, 2].map((c) => (sum[c + 3] > 0 ? Math.min(1.25, Math.max(0.8, sum[c] / sum[c + 3])) : 1));
  for (let i = 0; i < keep.length; i++) {
    const j = i * 4;
    const m = a[j + 3] < 255 ? (keep[i] * a[j + 3]) / 255 : keep[i]; // past the AI picture's edge after lining up: photo
    if (!m) continue;
    o.data[j] = (o.data[j] * (255 - m) + Math.min(255, a[j] * gain[0]) * m) / 255;
    o.data[j + 1] = (o.data[j + 1] * (255 - m) + Math.min(255, a[j + 1] * gain[1]) * m) / 255;
    o.data[j + 2] = (o.data[j + 2] * (255 - m) + Math.min(255, a[j + 2] * gain[2]) * m) / 255;
  }
  octx.putImageData(o, 0, 0);
  return { canvas: out, fit: { ...fit, gain } };
}

// ---------- lawn areas ----------
export function lawnLines(data, base) {
  return (data.lawn || []).filter((a) => a.pts && a.pts.length >= 3).map((a) => {
    const [x, y] = polyCenter(a.pts);
    return `${a.label || "Lawn"} around the ${where(x, y, base)} (dotted green outline in image 2).`;
  });
}
// Lawn areas on a canvas: a dotted green outline (guide picture, render "Areas", plan sheet)
export function drawLawn(ctx, data, rect, base, { color = "#4ade80", labels = true, k = 1 } = {}) {
  const list = (data.lawn || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!list.length) return;
  const sx = rect.dw / base.w, sy = rect.dh / base.h, m = Math.min(sx, sy);
  ctx.save();
  ctx.translate(rect.ox, rect.oy);
  ctx.scale(sx, sy);
  for (const a of list) {
    polyPath(ctx, a.pts);
    ctx.fillStyle = "rgba(74,222,128,.10)"; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = (2.2 * k) / m; ctx.lineCap = "round"; ctx.setLineDash([0.1, (7 * k) / m]);
    ctx.lineWidth = (3.2 * k) / m; ctx.stroke(); ctx.setLineDash([]);
    if (labels && a.label) {
      const [cx, cy] = polyCenter(a.pts);
      const fs = (12 * k) / m;
      ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = fs * 0.28; ctx.strokeStyle = "rgba(15,23,42,.85)"; ctx.strokeText(a.label, cx, cy);
      ctx.fillStyle = "#dcfce7"; ctx.fillText(a.label, cx, cy);
    }
  }
  ctx.restore();
}

// How much of the lawn the heads water, and the biggest dry spots (patches no head reaches).
// → { pct, spots: [{ x, y, size, text }] } or null without lawn areas. Dry areas inside a lawn don't count.
export function lawnCoverage(data, base) {
  const lawn = (data.lawn || []).filter((a) => a.pts && a.pts.length >= 3);
  if (!lawn.length || !base) return null;
  const dry = (data.dry || []).filter((a) => a.pts && a.pts.length >= 3);
  const heads = (data.heads || []).filter((h) => h.r > 0);
  const b = lawn.map((a) => bbox(a.pts)).reduce((u, v) => [Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[2], v[2]), Math.max(u[3], v[3])]);
  const step = Math.max(1, Math.sqrt(((b[2] - b[0]) * (b[3] - b[1])) / 22000));
  const cols = Math.ceil((b[2] - b[0]) / step), rows = Math.ceil((b[3] - b[1]) / step);
  const cell = new Uint8Array(cols * rows); // 0 = not lawn, 1 = watered, 2 = dry spot
  let total = 0, wet = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = b[0] + (c + 0.5) * step, y = b[1] + (r + 0.5) * step;
    if (!lawn.some((a) => pointInPoly(x, y, a.pts)) || dry.some((a) => pointInPoly(x, y, a.pts))) continue;
    total++;
    if (heads.some((h) => inSpray(h, x, y))) { wet++; cell[r * cols + c] = 1; } else cell[r * cols + c] = 2;
  }
  if (!total) return null;
  // dry spots: connected patches of unwatered lawn
  const ft = base.ftPerPx;
  const minCells = ft ? 20 / (step * step * ft * ft) : (0.01 * base.w * base.h) / (step * step);
  const seen = new Uint8Array(cols * rows);
  const spots = [];
  for (let i = 0; i < cell.length; i++) {
    if (cell[i] !== 2 || seen[i]) continue;
    const stack = [i]; seen[i] = 1; let n = 0, sx = 0, sy = 0;
    const cells = [];
    while (stack.length) {
      const j = stack.pop(); n++; const r = Math.floor(j / cols), c = j % cols; sx += c; sy += r;
      cells.push([b[0] + (c + 0.5) * step, b[1] + (r + 0.5) * step]);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        const k = rr * cols + cc;
        if (cell[k] === 2 && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    if (n < minCells) continue;
    const size = ft ? n * step * step * ft * ft : (n * step * step) / (base.w * base.h);
    const x = b[0] + (sx / n + 0.5) * step, y = b[1] + (sy / n + 0.5) * step;
    // its outline (around the cells), and the two heads whose spray edge is closest
    const h2 = step / 2;
    const pts = hull(cells.flatMap(([cx, cy]) => [[cx - h2, cy - h2], [cx + h2, cy - h2], [cx + h2, cy + h2], [cx - h2, cy + h2]]));
    const nums = headNumbers(data);
    const near = heads.map((h) => ({ h, d: Math.max(0, Math.hypot(h.x - x, h.y - y) - h.r) })).sort((a, b2) => a.d - b2.d).slice(0, 2).map((q) => nums.get(q.h.id)).sort((a, b2) => a - b2);
    spots.push({ x, y, size, pts, cells, step, near,
      text: ft ? `about ${Math.round(size / 5) * 5 || 5} sq ft` : `about ${Math.max(1, Math.round(size * 100))}% of the picture` });
  }
  spots.sort((a, b2) => b2.size - a.size);
  return { pct: Math.round((wet / total) * 100), spots, total, wet };
}

// ---------- reading the AI's outlines (Find driveway & lawn) ----------
const LABEL_OF = { driveway: "Driveway", road: "Road", street: "Road", sidewalk: "Walkway", walkway: "Walkway", path: "Walkway", pathway: "Walkway",
  patio: "Patio", pool: "Pool", deck: "Deck", house: "House", building: "House", lawn: "lawn", grass: "lawn", turf: "lawn",
  garden_bed: "bed", "garden bed": "bed", garden: "bed", bed: "bed", flower_bed: "bed", fence: "fence" };
// keep the shape's corners: drops points that barely change it until there are at most `max`
export function simplify(pts, max = 20) {
  let out = pts;
  for (let tol = 0.5; out.length > max && tol < 1e6; tol *= 1.6) out = dp(pts, tol);
  return out;
}
function dp(pts, tol) {
  if (pts.length <= 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const seg = (a, b) => {
    let best = -1, bi = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], L = Math.hypot(x2 - x1, y2 - y1) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - pts[i][1]) - (x1 - pts[i][0]) * (y2 - y1)) / L; if (d > best) { best = d; bi = i; } }
    if (best > tol) { keep[bi] = 1; seg(a, bi); seg(bi, b); }
  };
  // split the ring at its farthest point from the start so both halves are open lines
  let far = 1, fd = 0;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > fd) { fd = d; far = i; } });
  keep[far] = 1; seg(0, far); seg(far, pts.length - 1);
  return pts.filter((_, i) => keep[i]);
}
const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
// The AI's reply (JSON, maybe wrapped in ```json) → { dry: [...], lawn: [...] } in picture pixels. Bad or unknown bits
// are skipped; nothing usable → both lists empty.
export function parseAreas(text, base) {
  let obj = null;
  const raw = typeof text === "string" ? text : JSON.stringify(text || {});
  const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
  for (const cand of [cleaned, cleaned.slice(cleaned.indexOf("{"), cleaned.lastIndexOf("}") + 1), cleaned.slice(cleaned.indexOf("["), cleaned.lastIndexOf("]") + 1)]) {
    try { obj = JSON.parse(cand); break; } catch { /* try the next */ }
  }
  const list = Array.isArray(obj) ? obj : obj && Array.isArray(obj.areas) ? obj.areas : [];
  const out = { dry: [], lawn: [], beds: [], fences: [] };
  const W = base.w, H = base.h;
  for (const a of list) {
    if (!a || typeof a !== "object") continue;
    const kind = LABEL_OF[String(a.label || a.type || "").toLowerCase().trim()];
    if (!kind) continue;
    let pts = [];
    const src = a.points || a.polygon || a.outline;
    if (Array.isArray(src)) pts = src.map((q) => (Array.isArray(q) ? [Number(q[0]), Number(q[1])] : q && typeof q === "object" ? [Number(q.x), Number(q.y)] : null)).filter((q) => q && isFinite(q[0]) && isFinite(q[1]));
    else if (Array.isArray(a.box_2d) && a.box_2d.length === 4) { const [y0, x0, y1, x1] = a.box_2d.map(Number); pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }
    if (pts.length < (kind === "fence" ? 2 : 3)) continue;
    const unit = pts.every(([x, y]) => x <= 1.001 && y <= 1.001) ? 1 : 1000; // 0–1 or 0–1000
    pts = pts.map(([x, y]) => [Math.min(W, Math.max(0, (x / unit) * W)), Math.min(H, Math.max(0, (y / unit) * H))]);
    pts = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.5);
    const name = String(a.name || "").trim().slice(0, 40);
    if (kind === "fence") { // an open line
      if (pts.length >= 2 && lineLength(pts) >= 0.05 * Math.max(W, H)) out.fences.push({ id: newId(), label: "Fence", property: true, pts: pts.length > 20 ? pts.filter((_, i) => i % Math.ceil(pts.length / 20) === 0 || i === pts.length - 1) : pts });
      continue;
    }
    pts = simplify(pts, 20);
    if (pts.length < 3 || polyArea(pts) < (kind === "lawn" ? 0.004 : 0.0015) * W * H) continue; // skip tiny bits
    if (kind === "bed") { out.beds.push({ id: newId(), label: "Garden bed", name: name && !/^garden bed$/i.test(name) ? name : "", pts }); continue; }
    if (kind === "lawn") out.lawn.push({ id: newId(), label: name && /lawn|grass|yard|strip/i.test(name) ? name : "Lawn", pts });
    else out.dry.push({ id: newId(), label: kind, pts });
  }
  return out;
}
// "driveway, road, walkway, pool, 2 lawn areas"
export function foundSummary(found) {
  const bits = found.dry.map((a) => a.label.toLowerCase());
  const n = (v, one, many) => (v === 1 ? `1 ${one}` : `${v} ${many}`);
  if ((found.beds || []).length) bits.push(n(found.beds.length, "garden bed", "garden beds"));
  if ((found.fences || []).length) bits.push(n(found.fences.length, "fence line", "fence lines"));
  if (found.lawn.length) bits.push(found.lawn.length === 1 ? "1 lawn area" : `${found.lawn.length} lawn areas`);
  return bits.join(", ");
}

// The AI's WHOLE picture (crisp and clean all over), with made-up water taken out: patches of bright white mist
// outside the spray areas (which also covers dry areas, the house and past fences: they're cut out of the spray
// areas) are replaced by the photo, colour-matched to the AI's picture. → { canvas, fit, removed }
export function cleanWhole(ai, photo, data, base, W, H) {
  const keep = keepMask(data, base, W, H);
  const fit = alignAi(ai, photo, keep, W, H);
  const draw = (img, t) => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (t) { ctx.translate(W / 2 + t.dx * W, H / 2 + t.dy * H); ctx.scale(t.s, t.s); ctx.drawImage(img, -W / 2, -H / 2, W, H); }
    else ctx.drawImage(img, 0, 0, W, H);
    return c;
  };
  const out = draw(ai, fit);
  const octx = out.getContext("2d", { willReadFrequently: true });
  const o = octx.getImageData(0, 0, W, H);
  const p = draw(photo).getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const a = o.data;
  // 1. find made-up water on a coarse grid (4 px cells): much brighter than the photo, bright, and white-blue
  const q = 4, cw = Math.ceil(W / q), ch = Math.ceil(H / q);
  const diff = new Float32Array(cw * ch), cand = new Uint8Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let la = 0, lp = 0, br = 0, ks = 0, n = 0;
    for (let y = cy * q; y < Math.min(H, cy * q + q); y++) for (let x = cx * q; x < Math.min(W, cx * q + q); x++) {
      const i = y * W + x, j = i * 4;
      la += (a[j] + a[j + 1] + a[j + 2]) / 3; lp += (p[j] + p[j + 1] + p[j + 2]) / 3; br += a[j + 2] - a[j]; ks += keep[i]; n++;
    }
    la /= n; lp /= n; br /= n; ks /= n;
    const k = cy * cw + cx;
    diff[k] = la - lp;
    cand[k] = ks < 40 && la - lp > 26 && la > 128 && br > -14 ? 1 : 0;
  }
  // 2. keep real patches (sprinkler-sized and clearly whiter), not a lighter roof or a sharper edge
  const ft = base.ftPerPx ? 1 / base.ftPerPx : base.w * 0.012; // picture pixels per foot
  const minCells = Math.max(6, ((1.5 * ft * (W / base.w)) / q) ** 2);
  const mask = new Uint8ClampedArray(W * H);
  const seen = new Uint8Array(cw * ch);
  let removed = 0;
  for (let s = 0; s < cand.length; s++) {
    if (!cand[s] || seen[s]) continue;
    const stack = [s], cells = []; seen[s] = 1; let dsum = 0;
    while (stack.length) {
      const k = stack.pop(); cells.push(k); dsum += diff[k];
      const cx = k % cw, cy = (k / cw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const nk = ny * cw + nx;
        if (cand[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
      }
    }
    if (cells.length < minCells || dsum / cells.length < 34) continue;
    removed++;
    for (const k of cells) {
      const cx = (k % cw) * q, cy = ((k / cw) | 0) * q;
      for (let y = cy; y < Math.min(H, cy + q); y++) for (let x = cx; x < Math.min(W, cx + q); x++) mask[y * W + x] = 255;
    }
  }
  // past the AI picture's edge after lining up: the photo too
  for (let i = 0; i < mask.length; i++) if (a[i * 4 + 3] < 255) mask[i] = 255;
  // what you outlined is real: driveways, walkways, patios, decks, pools and the house, and every fence line, come
  // back from the photo (the AI sometimes grows grass over them)
  const lock = outlineLock(data, base, W, H);
  if (lock.count) for (let i = 0; i < mask.length; i++) if (lock.mask[i] > mask[i]) mask[i] = lock.mask[i];
  // 3. grow and soften the patches (mist has a halo), then blend the photo in, coloured like the AI picture
  if (removed) {
    blur(mask, W, H, Math.max(2, Math.round((0.8 * ft * W) / base.w)));
    for (let i = 0; i < mask.length; i++) mask[i] = Math.min(255, mask[i] * 2.2);
  }
  const sum = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < keep.length; i += 7) {
    const j = i * 4;
    if (keep[i] > 8 || mask[i] > 8 || a[j + 3] < 255) continue;
    for (let c = 0; c < 3; c++) { sum[c] += a[j + c]; sum[c + 3] += p[j + c]; }
  }
  const gain = [0, 1, 2].map((c) => (sum[c + 3] > 0 ? Math.min(1.3, Math.max(0.75, sum[c] / sum[c + 3])) : 1));
  for (let i = 0; i < mask.length; i++) {
    const m = mask[i];
    if (!m) continue;
    const j = i * 4;
    for (let c = 0; c < 3; c++) a[j + c] = (a[j + c] * (255 - m) + Math.min(255, p[j + c] * gain[c]) * m) / 255;
    a[j + 3] = 255;
  }
  octx.putImageData(o, 0, 0);
  return { canvas: out, fit: { ...fit, gain }, removed, locked: lock.count };
}

// Areas the AI must not change, from the outlines: hard surfaces filled, fences as a band about 2 ft wide.
// Soft 0.4 ft edge. → { mask (0..255, W×H), count }
export function outlineLock(data, base, W, H) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  const sx = W / base.w, sy = H / base.h;
  const ft = (base.ftPerPx ? 1 / base.ftPerPx : base.w * 0.012) * sx; // canvas pixels per foot
  g.fillStyle = "#fff"; g.strokeStyle = "#fff"; g.lineJoin = "round"; g.lineCap = "round";
  let count = 0;
  for (const a of data.dry || []) {
    if (!a.pts || a.pts.length < 3) continue;
    g.beginPath(); a.pts.forEach(([x, y], i) => (i ? g.lineTo(x * sx, y * sy) : g.moveTo(x * sx, y * sy))); g.closePath(); g.fill(); count++;
  }
  g.lineWidth = Math.max(4, 2 * ft);
  for (const f of data.fences || []) {
    if (!f.pts || f.pts.length < 2) continue;
    g.beginPath(); f.pts.forEach(([x, y], i) => (i ? g.lineTo(x * sx, y * sy) : g.moveTo(x * sx, y * sy))); if (f.closed) g.closePath(); g.stroke(); count++;
  }
  const mask = new Uint8ClampedArray(W * H);
  if (!count) return { mask, count };
  const d = g.getImageData(0, 0, W, H).data;
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3];
  blur(mask, W, H, Math.max(1, Math.round(0.4 * ft)));
  return { mask, count };
}

// convex outline around points
export function hull(points) {
  const p = points.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
