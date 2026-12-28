// Draws a studio design's shapes (areas, lines, items, pen) as SVG in the base picture's own pixels.
// Used on screen, for thumbnails, and for the guide picture sent to the AI (numbered labels).
import { toolFor, shapeKind, isStepSet, isBoxSet, mapColor, pointAlong, wallSteps } from "@/lib/studios";

const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const P = (pts) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

export function centroid(pts) {
  if (!pts.length) return [0, 0];
  if (pts.length < 3) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-6) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return [cx / (3 * a), cy / (3 * a)];
}
// the middle of a line, along its length
export function midpoint(pts) {
  if (pts.length < 2) return pts[0] || [0, 0];
  const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let half = segs.reduce((s, x) => s + x, 0) / 2;
  for (let i = 0; i < segs.length; i++) {
    if (half <= segs[i]) { const t = segs[i] ? half / segs[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; }
    half -= segs[i];
  }
  return pts[pts.length - 1];
}
export const labelAt = (shape, kind) => {
  const sk = shapeKind(kind, shape);
  return sk === "area" || (sk === "steps" && shape.pts.length >= 3) ? centroid(shape.pts) : sk === "point" ? shape.pts[0] : midpoint(shape.pts);
};

// where each number label goes: beside its dot (not on it), then nudged apart so no two labels touch,
// and kept off the dots. Returns [x, y] per shape (in picture pixels). r = the label's radius.
export function labelSpots(shapes, base, kind, r) {
  const dots = [];
  const spots = shapes.map((s) => {
    const sk = shapeKind(kind, s);
    const [x, y] = labelAt(s, kind);
    if (sk === "point") { dots.push([x, y]); return [x + r * 2.3, y - r * 1.6]; }
    return [x, y];
  });
  const gap = r * 2 + r * 0.6; // label diameter plus a little air
  const clamp = (p) => [Math.max(r + 1, Math.min(base.w - r - 1, p[0])), Math.max(r + 1, Math.min(base.h - r - 1, p[1]))];
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const a = spots[i], b = spots[j];
        let dx = b[0] - a[0], dy = b[1] - a[1];
        let d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        if (d < 0.01) { dx = 1; dy = 0.3 * ((i % 2) ? 1 : -1); d = Math.hypot(dx, dy); }
        const push = (gap - d) / 2 + 0.5;
        spots[i] = [a[0] - (dx / d) * push, a[1] - (dy / d) * push];
        spots[j] = [b[0] + (dx / d) * push, b[1] + (dy / d) * push];
        moved = true;
      }
      // keep labels off the item dots
      for (const q of dots) {
        const a = spots[i];
        const dx = a[0] - q[0], dy = a[1] - q[1], d = Math.hypot(dx, dy) || 0.01;
        const need = r * 2.1;
        if (d < need) { spots[i] = [q[0] + (dx / d) * need, q[1] + (dy / d) * need]; moved = true; }
      }
      spots[i] = clamp(spots[i]);
    }
    if (!moved) break;
  }
  return spots;
}

// inner SVG markup. opts: labels (numbered badges), thumb (thinner), selected (id), draft ({tool, pts})
export function studioSvgInner(data, base, kind, { labels = false, thumb = false, selected = null, draft = null, plain = false, unit = null } = {}) {
  const u = unit || Math.max(base.w, base.h) / (thumb ? 260 : 420); // one "unit" of line width (on screen: fixed screen pixels)
  const out = [];
  const shapes = (data && data.shapes) || [];
  const one = (s, i, isDraft) => {
    const t = toolFor(kind, s);
    const c = t.color;
    const sel = s.id && s.id === selected;
    const pts = s.pts || [];
    if (!pts.length) return;
    const sk = isDraft ? (t.shape === "steps" ? "line" : t.shape) : shapeKind(kind, s);
    if (sk === "steps") {
      // a set of steps: a light fill between the step edges, then each edge
      const ls = s.lines, w = (t.width || 7) / 4 * u;
      if (isBoxSet(s)) {
        // a box of steps: the box, the bottom edge thick, and an arrow pointing up the steps
        const [b0, b1, t1, t0] = s.box;
        out.push(`<polygon points="${P(s.box)}" fill="${c}" fill-opacity="${plain ? 0.3 : 0.18}" stroke="${c}" stroke-width="${0.9 * u}" stroke-linejoin="round"/>`);
        out.push(`<polyline points="${P([b0, b1])}" fill="none" stroke="${c}" stroke-width="${w + 2.2 * u}" stroke-linecap="round"/>`);
        const bm = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2], tm = [(t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2];
        const L = Math.hypot(tm[0] - bm[0], tm[1] - bm[1]) || 1, ux = (tm[0] - bm[0]) / L, uy = (tm[1] - bm[1]) / L;
        const a0 = [bm[0] + ux * L * 0.2, bm[1] + uy * L * 0.2], a1 = [bm[0] + ux * L * 0.8, bm[1] + uy * L * 0.8], hs = Math.min(L * 0.18, 6 * u);
        const head = [[a1[0] - ux * hs - uy * hs * 0.7, a1[1] - uy * hs + ux * hs * 0.7], a1, [a1[0] - ux * hs + uy * hs * 0.7, a1[1] - uy * hs - ux * hs * 0.7]];
        out.push(`<g stroke="#fff" stroke-width="${1.1 * u}" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".92"><polyline points="${P([a0, a1])}"/><polyline points="${P(head)}"/></g>`);
      }
      for (let k = 1; k < ls.length; k++) out.push(`<polygon points="${P([ls[k - 1][0], ls[k - 1][1], ls[k][1], ls[k][0]])}" fill="${c}" fill-opacity="${plain ? 0.3 : 0.2}"/>`);
      for (const l of ls) {
        if (!thumb) out.push(`<polyline points="${P(l)}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="${w + 1.6 * u}" stroke-linecap="round"/>`);
        out.push(`<polyline points="${P(l)}" fill="none" stroke="${c}" stroke-width="${w + 0.6 * u}" stroke-linecap="round"/>`);
      }
      if (sel) for (const q of isBoxSet(s) ? s.box : ls.flat()) out.push(`<circle cx="${q[0]}" cy="${q[1]}" r="${2.2 * u}" fill="#fff" stroke="#111" stroke-width="${0.5 * u}"/>`);
    } else if (sk === "area" && !isDraft && pts.length >= 3) {
      // the guide for the AI: where a later area overlaps this one, hide this one there (the later one wins)
      const later = plain && i != null ? shapes.slice(i + 1).filter((o) => shapeKind(kind, o) === "area" && (o.pts || []).length >= 3 && !toolFor(kind, o).outline) : [];
      if (later.length) {
        out.push(`<mask id="k${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${base.w}" height="${base.h}"><rect width="${base.w}" height="${base.h}" fill="#fff"/>${later.map((o) => `<polygon points="${P(o.pts)}" fill="#000"/>`).join("")}</mask><g mask="url(#k${i})">`);
      }
      out.push(`<polygon points="${P(pts)}" fill="${c}" fill-opacity="${t.outline ? 0.08 : plain ? 0.55 : 0.38}" stroke="${t.hatch ? "#052e16" : c}" stroke-width="${(t.outline ? 2.4 : t.hatch ? 2.6 : 1.6) * u}" stroke-linejoin="round"${t.lights ? ` stroke-dasharray="${1.2 * u} ${1.2 * u}"` : ""}/>`);
      if (t.hatch) {
        // sod: a hatched fill and a strong outline so it never reads as hard ground
        const hid = `h${(s.id || "d" + i).toString().replace(/[^a-z0-9]/gi, "")}`;
        out.push(`<clipPath id="${hid}"><polygon points="${P(pts)}"/></clipPath><g clip-path="url(#${hid})" stroke="#14532d" stroke-opacity=".55" stroke-width="${0.7 * u}">${hatchLines(pts, 5 * u)}</g>`);
        out.push(`<polygon points="${P(pts)}" fill="none" stroke="${c}" stroke-width="${1.1 * u}" stroke-linejoin="round"/>`);
      }
      if (later.length) out.push("</g>");
    } else if (sk === "area" || sk === "line" || sk === "pen") {
      const w = (t.width || 6) / 4 * u;
      if (sk !== "pen" && !thumb) out.push(`<polyline points="${P(pts)}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="${w + 1.4 * u}" stroke-linecap="round" stroke-linejoin="round"/>`);
      out.push(`<polyline points="${P(pts)}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${t.lights ? ` stroke-dasharray="${0.2 * u} ${1.6 * u}"` : ""}/>`);
      if (isDraft) for (const p of pts) out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="${1.6 * u}" fill="#fff" stroke="${c}" stroke-width="${0.8 * u}"/>`);
    }
    // steps built into a retaining wall: short yellow bars across the wall
    if (t.retaining && !isDraft && pts.length >= 2) {
      for (const ws of wallSteps(s)) {
        const { p, dir } = pointAlong(pts, ws.t);
        const half = 9 * u, nx = -dir[1], ny = dir[0], w = 3.2 * u;
        for (const k of [-1, 0, 1]) {
          const ox = p[0] + dir[0] * k * w, oy = p[1] + dir[1] * k * w;
          out.push(`<line x1="${(ox - nx * half).toFixed(1)}" y1="${(oy - ny * half).toFixed(1)}" x2="${(ox + nx * half).toFixed(1)}" y2="${(oy + ny * half).toFixed(1)}" stroke="#facc15" stroke-width="${1.8 * u}" stroke-linecap="round"/>`);
        }
      }
    }
    if (sk === "point") {
      const [x, y] = pts[0];
      const r = (thumb ? 3.2 : 4.2) * u;
      if (t.icon === "light" || t.lights) out.push(`<circle cx="${x}" cy="${y}" r="${r * 2.2}" fill="${c}" fill-opacity=".25"/>`);
      out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="#fff" stroke-width="${0.9 * u}"/>`);
      if (t.icon === "tree") out.push(`<path d="M ${x} ${y - r * 0.6} L ${x - r * 0.5} ${y + r * 0.35} L ${x + r * 0.5} ${y + r * 0.35} Z" fill="#fff" fill-opacity=".9"/>`);
      else if (t.icon === "light" || t.icon === "sparkle") out.push(`<circle cx="${x}" cy="${y}" r="${r * 0.38}" fill="#fff"/>`);
      else if (t.icon === "fire") out.push(`<path d="M ${x} ${y - r * 0.6} Q ${x + r * 0.55} ${y} ${x} ${y + r * 0.45} Q ${x - r * 0.55} ${y} ${x} ${y - r * 0.6} Z" fill="#fff"/>`);
      else if (t.icon === "gate") out.push(`<rect x="${x - r * 0.45}" y="${y - r * 0.45}" width="${r * 0.9}" height="${r * 0.9}" fill="none" stroke="#fff" stroke-width="${0.6 * u}"/>`);
      else if (t.icon === "wreath") out.push(`<circle cx="${x}" cy="${y}" r="${r * 0.45}" fill="none" stroke="#fff" stroke-width="${0.7 * u}"/>`);
    }
    if (sel && sk !== "steps") {
      if (sk === "point") out.push(`<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${7 * u}" fill="none" stroke="#fff" stroke-width="${1 * u}" stroke-dasharray="${2 * u} ${1.5 * u}"/>`);
      else {
        out.push(`<polyline points="${P(sk === "area" ? [...pts, pts[0]] : pts)}" fill="none" stroke="#fff" stroke-width="${0.9 * u}" stroke-dasharray="${2.4 * u} ${1.6 * u}"/>`);
        for (const p of pts) out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="${2 * u}" fill="#fff" stroke="#111" stroke-width="${0.5 * u}"/>`);
      }
    }
  };
  // later items are drawn on top, so where two areas overlap the later one wins (the same as the AI is told)
  shapes.forEach((s, i) => one(s, i, false));
  if (labels) {
    const r = 4.6 * u;
    const spots = labelSpots(shapes, base, kind, r);
    shapes.forEach((s, i) => {
      const [lx, ly] = spots[i];
      const [ax, ay] = labelAt(s, kind);
      if (shapeKind(kind, s) === "point") out.push(`<line x1="${ax}" y1="${ay}" x2="${lx}" y2="${ly}" stroke="#fff" stroke-width="${0.6 * u}" stroke-opacity=".85"/>`);
      out.push(`<circle class="st-lbl" data-i="${i}" cx="${lx}" cy="${ly}" r="${r}" fill="#111827" stroke="#fff" stroke-width="${0.7 * u}"/><text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-weight="700" font-size="${5.4 * u}" fill="#fff">${i + 1}</text>`);
    });
  }
  if (draft && draft.pts && draft.pts.length) one({ tool: draft.tool, pts: draft.pts }, null, true);
  return out.join("");
}

// diagonal hatch lines across a polygon's box (clipped to the polygon by the caller)
function hatchLines(pts, gap) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const h = y1 - y0, out = [];
  for (let x = x0 - h; x < x1; x += gap) out.push(`<line x1="${x.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(x + h).toFixed(1)}" y2="${y0.toFixed(1)}"/>`);
  return out.join("");
}

// the colour map for the AI (image 3): no photo, each kind of thing one solid colour, dots for single items,
// big numbers. Later areas are painted over earlier ones, so where they overlap the later one wins.
export function studioMapSvg(data, base, kind) {
  const u = Math.max(base.w, base.h) / 420;
  const shapes = (data && data.shapes) || [];
  const out = [`<rect width="${base.w}" height="${base.h}" fill="#ffffff"/>`];
  shapes.forEach((s) => {
    const t = toolFor(kind, s), sk = shapeKind(kind, s), c = mapColor(kind, s.tool)[0];
    const pts = s.pts || [];
    if (!pts.length) return;
    if (sk === "steps") {
      const ls = s.lines, w = (t.width || 7) / 4 * u;
      for (let k = 1; k < ls.length; k++) out.push(`<polygon points="${P([ls[k - 1][0], ls[k - 1][1], ls[k][1], ls[k][0]])}" fill="${c}"/>`);
      for (const l of ls) out.push(`<polyline points="${P(l)}" fill="none" stroke="#000" stroke-width="${w * 0.6}" stroke-linecap="round"/>`);
    } else if (sk === "area" && pts.length >= 3) {
      out.push(t.outline
        ? `<polygon points="${P(pts)}" fill="none" stroke="${c}" stroke-width="${3 * u}" stroke-linejoin="round"/>`
        : `<polygon points="${P(pts)}" fill="${c}" stroke="#000" stroke-width="${0.6 * u}" stroke-linejoin="round"/>`);
    } else if (sk === "line" || sk === "pen" || sk === "area") {
      out.push(`<polyline points="${P(pts)}" fill="none" stroke="${c}" stroke-width="${Math.max(3, (t.width || 6) / 3) * u}" stroke-linecap="round" stroke-linejoin="round"/>`);
    } else if (sk === "point") {
      out.push(`<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${5 * u}" fill="${c}" stroke="#000" stroke-width="${0.8 * u}"/>`);
    }
  });
  const r = 7 * u;
  const spots = labelSpots(shapes, base, kind, r);
  shapes.forEach((s, i) => {
    const [lx, ly] = spots[i];
    out.push(`<circle cx="${lx}" cy="${ly}" r="${r}" fill="#fff" stroke="#000" stroke-width="${0.9 * u}"/><text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-weight="700" font-size="${8.4 * u}" fill="#000">${i + 1}</text>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${base.w} ${base.h}" width="${base.w}" height="${base.h}">${out.join("")}</svg>`;
}
export async function studioMap(data, base, kind, W, H) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  const svg = studioMapSvg(data, base, kind);
  const over = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
  g.drawImage(over, 0, 0, W, H);
  return c;
}

export function studioSvg(data, base, kind, opts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${base.w} ${base.h}" width="${base.w}" height="${base.h}">${studioSvgInner(data, base, kind, opts)}</svg>`;
}

// the guide picture for the AI: the photo with the plan and numbered labels drawn on it
export async function studioGuide(img, data, base, kind) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, W, H);
  const svg = studioSvg(data, { ...base, w: base.w, h: base.h }, kind, { labels: true, plain: true });
  const over = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
  g.drawImage(over, 0, 0, W, H);
  return c;
}

export { esc };
