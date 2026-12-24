// Geometry for the drawing studio: where each item is (in words, for the AI), which areas overlap, and trimming
// one area by another. Everything works in the base picture's pixels.
import { toolFor, shapeKind, isStepSet } from "@/lib/studios";

export function inside(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i][1] > p[1]) !== (pts[j][1] > p[1]) && p[0] < ((pts[j][0] - pts[i][0]) * (p[1] - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
  }
  return c;
}
const distSeg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
// an item that covers ground (an area, or a set of steps with an outline)
export const isArea = (kind, s) => { const k = shapeKind(kind, s); return (k === "area" || k === "steps") && (s.pts || []).length >= 3 && !toolFor(kind, s).outline; };

const GRID_X = 64, GRID_Y = 48;
// which grid cells each area covers (later areas on top hide earlier ones where they overlap)
function coverage(design) {
  const kind = design.data.studio;
  const { w, h } = design.base;
  const shapes = design.data.shapes || [];
  const owner = new Int16Array(GRID_X * GRID_Y).fill(-1);
  const all = shapes.map(() => 0); // cells inside each area, ignoring what's on top
  const both = new Map(); // "i|j" → cells inside both (i below j)
  for (let gy = 0; gy < GRID_Y; gy++) for (let gx = 0; gx < GRID_X; gx++) {
    const p = [((gx + 0.5) / GRID_X) * w, ((gy + 0.5) / GRID_Y) * h];
    const hits = [];
    shapes.forEach((s, i) => { if (isArea(kind, s) && inside(p, s.pts)) { hits.push(i); all[i]++; } });
    if (hits.length) owner[gy * GRID_X + gx] = hits[hits.length - 1];
    for (let a = 0; a < hits.length; a++) for (let b = a + 1; b < hits.length; b++) { const k = `${hits[a]}|${hits[b]}`; both.set(k, (both.get(k) || 0) + 1); }
  }
  return { owner, all, both };
}

// pairs of areas that overlap: { under, over, cells } (indexes into shapes; the later one is on top)
export function overlaps(design) {
  const { all, both } = coverage(design);
  const out = [];
  for (const [k, n] of both) {
    const [i, j] = k.split("|").map(Number);
    if (n >= 2 || n / Math.max(1, Math.min(all[i], all[j])) > 0.05) out.push({ under: i, over: j, cells: n });
  }
  return out;
}

const pct = (v) => `${Math.round(v * 100)}%`;
function band(x, y) {
  const v = y < 0.34 ? "top" : y < 0.67 ? "middle" : "bottom";
  const hz = x < 0.34 ? "left" : x < 0.67 ? "centre" : "right";
  return v === "middle" && hz === "centre" ? "the middle" : `${v} ${hz}`;
}
// where an item is, in words: "lower right; from 5% to 95% across and 55% to 100% down, about 41% of the picture"
export function whereWords(design, i) {
  const kind = design.data.studio;
  const s = design.data.shapes[i];
  const { w, h } = design.base;
  const k = shapeKind(kind, s);
  const pts = isStepSet(s) ? s.lines.flat() : s.pts;
  const xs = pts.map((p) => p[0] / w), ys = pts.map((p) => p[1] / h);
  const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(1, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(1, Math.max(...ys));
  const cx = xs.reduce((a, b) => a + b, 0) / xs.length, cy = ys.reduce((a, b) => a + b, 0) / ys.length;
  if (k === "point") {
    const p = s.pts[0];
    // inside or right next to an area?
    let rel = "";
    (design.data.shapes || []).forEach((o, j) => {
      if (rel || j === i || !isArea(kind, o)) return;
      if (inside(p, o.pts)) rel = `, inside item ${j + 1} (${toolFor(kind, o).label.toLowerCase()})`;
      else if (o.pts.some((q, n) => distSeg(p, q, o.pts[(n + 1) % o.pts.length]) < Math.max(w, h) * 0.035)) rel = `, at the edge of item ${j + 1} (${toolFor(kind, o).label.toLowerCase()})`;
    });
    return `${band(cx, cy)}, at ${pct(cx)} across and ${pct(cy)} down${rel}`;
  }
  if (k === "line" || k === "pen") {
    const a = s.pts[0], b = s.pts[s.pts.length - 1];
    return `a line from ${pct(a[0] / w)} across, ${pct(a[1] / h)} down to ${pct(b[0] / w)} across, ${pct(b[1] / h)} down (${band(cx, cy)})`;
  }
  const area = coverage(design).all[i] / (GRID_X * GRID_Y);
  return `${band(cx, cy)}; from ${pct(x0)} to ${pct(x1)} across and ${pct(y0)} to ${pct(y1)} down${area ? `, about ${Math.max(1, Math.round(area * 100))}% of the picture` : ""}`;
}

// ---------- trimming: cut the part of area A that's inside area B off A (keeps the biggest piece) ----------
export function trimArea(a, b, base) {
  const step = Math.max(base.w, base.h) / 360;
  const xs = a.map((p) => p[0]), ys = a.map((p) => p[1]);
  const minX = Math.min(...xs) - step * 2, minY = Math.min(...ys) - step * 2;
  const W = Math.ceil((Math.max(...xs) - minX) / step) + 3, H = Math.ceil((Math.max(...ys) - minY) / step) + 3;
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = [minX + (x + 0.5) * step, minY + (y + 0.5) * step];
    if (inside(p, a) && !inside(p, b)) g[y * W + x] = 1;
  }
  // biggest connected piece
  const lab = new Int32Array(W * H).fill(0);
  let best = 0, bestN = 0, n = 0;
  for (let i = 0; i < W * H; i++) {
    if (!g[i] || lab[i]) continue;
    n++; let cnt = 0; const st = [i]; lab[i] = n;
    while (st.length) {
      const c = st.pop(); cnt++;
      const cx = c % W, cy = (c / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const j = y * W + x;
        if (g[j] && !lab[j]) { lab[j] = n; st.push(j); }
      }
    }
    if (cnt > bestN) { bestN = cnt; best = n; }
  }
  if (!best || bestN < 6) return null; // nothing left
  const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === best;
  // trace the outline of that piece (walk the cell edges with the piece on the right)
  let sx = -1, sy = -1;
  for (let y = 0; y < H && sx < 0; y++) for (let x = 0; x < W; x++) if (on(x, y)) { sx = x; sy = y; break; }
  const path = [];
  let x = sx, y = sy, dir = 0; // corner coordinates; dir 0=right 1=down 2=left 3=up
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  const cellRight = (cx, cy, d) => (d === 0 ? on(cx, cy) : d === 1 ? on(cx - 1, cy) : d === 2 ? on(cx - 1, cy - 1) : on(cx, cy - 1));
  const cellLeft = (cx, cy, d) => (d === 0 ? on(cx, cy - 1) : d === 1 ? on(cx, cy) : d === 2 ? on(cx - 1, cy) : on(cx - 1, cy - 1));
  for (let guard = 0; guard < W * H * 4; guard++) {
    path.push([x, y]);
    x += DX[dir]; y += DY[dir];
    if (x === sx && y === sy) break;
    // turn: prefer left (keeps the piece on the right), then straight, then right
    const l = (dir + 3) % 4, r = (dir + 1) % 4;
    if (cellRight(x, y, l) && !cellLeft(x, y, l)) dir = l;
    else if (cellRight(x, y, dir) && !cellLeft(x, y, dir)) { /* straight */ }
    else dir = r;
  }
  const pts = simplify(path, 1.2).map(([cx, cy]) => [minX + cx * step, minY + cy * step]);
  return pts.length >= 3 ? pts : null;
}
// Douglas–Peucker on a closed path
function simplify(pts, eps) {
  if (pts.length < 4) return pts;
  const dp = (a, b) => {
    let idx = -1, max = 0;
    for (let i = a + 1; i < b; i++) { const d = distSeg(pts[i], pts[a], pts[b]); if (d > max) { max = d; idx = i; } }
    return max > eps ? [...dp(a, idx).slice(0, -1), ...dp(idx, b)] : [pts[a], pts[b]];
  };
  const far = pts.reduce((m, p, i) => (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > Math.hypot(pts[m][0] - pts[0][0], pts[m][1] - pts[0][1]) ? i : m), 0);
  const out = [...dp(0, far).slice(0, -1), ...dp(far, pts.length - 1)];
  return out.slice(0, -1).length >= 3 ? out.slice(0, -1) : out;
}

