// "Just this property": where the client's property is, from what's drawn, and how the AI render is shown with the
// neighbours left out (crop, fade or blank). Everything here is in picture pixels of the design's base photo.
import { sprayPath } from "@/lib/designs";

export const PROPERTY_LOOKS = { crop: "Crop", fade: "Fade", blank: "Blank" };
export const BLANK_COLOR = "#f1f5f9";

const ftPx = (base) => (base && base.ftPerPx ? 1 / base.ftPerPx : Math.max(base.w, base.h) * 0.012); // picture pixels per foot
const closedFence = (f, tol) => f.pts && f.pts.length >= 3 && (f.closed || Math.hypot(f.pts[0][0] - f.pts[f.pts.length - 1][0], f.pts[0][1] - f.pts[f.pts.length - 1][1]) <= tol);

// The property line: { pts, source: "traced" | "fence" | "outlines" } or null when not enough is drawn.
//  1. a "Property line" outline you traced
//  2. property fences that close the yard (one closed fence, or fences whose ends join up into a ring)
//  3. one outline around everything outlined (house, driveway, lawn, beds, fences) and every head's spray, + ~5 ft
export function propertyLine(data, base) {
  if (!data || !base) return null;
  const traced = (data.property || []).filter((a) => a.pts && a.pts.length >= 3);
  if (traced.length) {
    const biggest = traced.reduce((a, b) => (area(b.pts) > area(a.pts) ? b : a));
    return { pts: biggest.pts, source: "traced" };
  }
  const tol = ftPx(base) * 3;
  const fences = (data.fences || []).filter((f) => f.property !== false && f.pts && f.pts.length >= 2);
  const one = fences.find((f) => closedFence(f, tol));
  if (one) return { pts: one.pts, source: "fence" };
  const ring = joinRing(fences.map((f) => f.pts), tol);
  if (ring) return { pts: ring, source: "fence" };
  const outlined = ["dry", "lawn", "beds", "fences"].flatMap((k) => (data[k] || []).filter((a) => a.pts && a.pts.length >= 2));
  if (!outlined.length) return null;
  const pts = outlined.flatMap((a) => a.pts);
  for (const h of data.heads || []) pts.push(...sprayPoints(h));
  const hull = convexHull(pts);
  if (hull.length < 3) return null;
  return { pts: grow(hull, ftPx(base) * 5), source: "outlines" };
}

// fences whose ends meet (within tol), joined into one closed ring
function joinRing(lines, tol) {
  if (lines.length < 2) return null;
  const left = lines.map((l) => l.slice());
  let ring = left.shift();
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  for (let guard = 0; left.length && guard < 50; guard++) {
    const end = ring[ring.length - 1];
    const i = left.findIndex((l) => near(l[0], end) || near(l[l.length - 1], end));
    if (i < 0) return null;
    const l = left.splice(i, 1)[0];
    ring = ring.concat(near(l[0], end) ? l.slice(1) : l.slice(0, -1).reverse());
  }
  return near(ring[0], ring[ring.length - 1]) && ring.length >= 4 ? ring.slice(0, -1) : null;
}

let probe = null;
function sprayPoints(h) {
  const r = h.r || 0;
  const ring = [];
  for (let a = 0; a < 360; a += 15) ring.push([h.x + Math.cos((a * Math.PI) / 180) * r * 0.98, h.y + Math.sin((a * Math.PI) / 180) * r * 0.98]);
  if (h.type === "drip" || !r || typeof document === "undefined") return [[h.x, h.y], ...ring];
  try {
    probe = probe || document.createElement("canvas").getContext("2d");
    const path = new Path2D(sprayPath(h));
    return [[h.x, h.y], ...ring.filter(([x, y]) => probe.isPointInPath(path, x, y))];
  } catch { return [[h.x, h.y], ...ring]; }
}

export function area(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(s / 2);
}

function convexHull(points) {
  const p = points.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])).map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// push a convex outline out by d on every side (rounded corners)
function grow(hull, d) {
  const out = [];
  const n = hull.length;
  for (let i = 0; i < n; i++) {
    const a = hull[(i + n - 1) % n], b = hull[i], c = hull[(i + 1) % n];
    const n1 = norm([b[1] - a[1], a[0] - b[0]]), n2 = norm([c[1] - b[1], b[0] - c[0]]);
    // outward normals point away from the hull's centre
    const a1 = Math.atan2(n1[1], n1[0]);
    let a2 = Math.atan2(n2[1], n2[0]);
    while (a2 < a1) a2 += Math.PI * 2;
    if (a2 - a1 > Math.PI) a2 -= Math.PI * 2;
    const steps = Math.max(1, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 8)));
    for (let k = 0; k <= steps; k++) { const t = a1 + ((a2 - a1) * k) / steps; out.push([b[0] + Math.cos(t) * d, b[1] + Math.sin(t) * d]); }
  }
  // the hull is clockwise or counter-clockwise depending on the sort; make sure we grew outward
  return area(out) >= area(hull) ? out : grow(hull.slice().reverse(), d);
}
const norm = ([x, y]) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

// Is "Just this property" on? On by default once there's a property line; the Pipes-style switch can turn it off.
export function propertyOn(data, base, opts = {}) {
  if (opts.property === false) return null;
  return propertyLine(data, base);
}

// The crop for "Crop": the property's box with a little room, kept to a sensible picture shape (between 3:4 and
// 16:9) and inside the picture. → { x, y, w, h } in picture pixels
export function cropBox(line, base) {
  const xs = line.pts.map((q) => q[0]), ys = line.pts.map((q) => q[1]);
  const pad = Math.max(base.w, base.h) * 0.02;
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  let w = x1 - x0, h = y1 - y0;
  const r = w / h;
  if (r < 0.75) { const nw = h * 0.75; x0 -= (nw - w) / 2; w = nw; }
  if (r > 16 / 9) { const nh = w / (16 / 9); y0 -= (nh - h) / 2; h = nh; }
  w = Math.min(w, base.w); h = Math.min(h, base.h);
  x0 = Math.max(0, Math.min(base.w - w, x0)); y0 = Math.max(0, Math.min(base.h - h, y0));
  // not worth cropping if it keeps nearly everything
  if (w * h > base.w * base.h * 0.92) return { x: 0, y: 0, w: base.w, h: base.h, full: true };
  return { x: x0, y: y0, w, h };
}

// What to do for these options: { line, look, crop } (crop is the full picture unless the look is "crop")
export function propertyView(data, base, opts = {}) {
  const line = propertyOn(data, base, opts);
  if (!line) return null;
  const look = PROPERTY_LOOKS[opts.propertyLook] ? opts.propertyLook : "crop";
  const crop = look === "crop" ? cropBox(line, base) : { x: 0, y: 0, w: base.w, h: base.h, full: true };
  return { line, look, crop };
}

// ---------- canvas ----------
// Soften (fade) or blank everything outside the property line. The canvas shows the whole picture (rect = where).
// In "crop" the leftover corners outside the line are faded lightly.
export function shadeOutside(ctx, view, base, rect) {
  if (!view) return;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const sx = rect.dw / base.w, sy = rect.dh / base.h;
  const path = () => {
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    view.line.pts.forEach(([x, y], i) => (i ? ctx.lineTo(rect.ox + x * sx, rect.oy + y * sy) : ctx.moveTo(rect.ox + x * sx, rect.oy + y * sy)));
    ctx.closePath();
  };
  ctx.save();
  path(); ctx.clip("evenodd");
  if (view.look === "blank") {
    ctx.fillStyle = BLANK_COLOR; ctx.fillRect(0, 0, W, H);
  } else {
    // blur by shrinking and enlarging (works in every browser), then lighten
    const k = view.look === "fade" ? 14 : 8;
    const t = document.createElement("canvas");
    t.width = Math.max(1, Math.round(W / k)); t.height = Math.max(1, Math.round(H / k));
    const tc = t.getContext("2d"); tc.imageSmoothingQuality = "high"; tc.drawImage(ctx.canvas, 0, 0, t.width, t.height);
    ctx.imageSmoothingQuality = "high"; ctx.drawImage(t, 0, 0, W, H);
    ctx.fillStyle = `rgba(255,255,255,${view.look === "fade" ? 0.42 : 0.28})`; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  // a soft edge along the line
  ctx.save();
  ctx.beginPath();
  view.line.pts.forEach(([x, y], i) => (i ? ctx.lineTo(rect.ox + x * sx, rect.oy + y * sy) : ctx.moveTo(rect.ox + x * sx, rect.oy + y * sy)));
  ctx.closePath();
  ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = Math.max(1.5, rect.dw / 500); ctx.stroke();
  ctx.restore();
}

// Cut the canvas down to the crop (picture pixels → canvas pixels with the same scale). → a new canvas
export function cropCanvas(canvas, crop, base) {
  if (!crop || crop.full) return canvas;
  const s = canvas.width / base.w;
  const c = document.createElement("canvas");
  c.width = Math.round(crop.w * s); c.height = Math.round(crop.h * s);
  c.getContext("2d").drawImage(canvas, crop.x * s, crop.y * s, crop.w * s, crop.h * s, 0, 0, c.width, c.height);
  return c;
}
