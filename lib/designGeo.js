// Sprinkler layout geometry: hit testing, snapping and connections between pipes, heads and parts.
//
// Connections live in the design data (older designs have none and open unchanged):
//   pipe.from / pipe.to = { kind: "pipe", id, t } | { kind: "head", id } | { kind: "part", id }
//   head.on             = { id: pipeId, t }      (a head sitting on a main line or lateral)
// t is the position along a pipe: segment index + fraction (1.5 = halfway along the 2nd segment), so a joint
// stays at the same spot on the pipe when the pipe's points move.

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// the point at position t along a pipe's points
export function pointAt(pts, t) {
  if (!pts || !pts.length) return [0, 0];
  if (pts.length === 1) return pts[0];
  const tt = Math.min(pts.length - 1, Math.max(0, Number(t) || 0));
  const i = Math.min(pts.length - 2, Math.floor(tt));
  const f = tt - i;
  const [a, b] = [pts[i], pts[i + 1]];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

// nearest point on a pipe to (x, y): { x, y, t, d }
export function project(pts, x, y) {
  let best = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const f = len2 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
    const px = a[0] + dx * f;
    const py = a[1] + dy * f;
    const d = dist(x, y, px, py);
    if (!best || d < best.d) best = { x: px, y: py, t: i + f, d };
  }
  return best || (pts[0] ? { x: pts[0][0], y: pts[0][1], t: 0, d: dist(x, y, pts[0][0], pts[0][1]) } : null);
}

// What's under a tap: the nearest head or part within `tol`, or pipe within `pipeTol`, whichever is closest.
// Heads and parts get a small head start (`bias`) because they're small targets sitting on top of lines.
// skip: ids to ignore (e.g. the thing being dragged). kinds: which kinds to look for.
export function hitTest(data, x, y, tol, pipeTol = tol * 0.7, { skip = [], kinds = ["head", "part", "pipe"], bias = 0 } = {}) {
  let best = null;
  const consider = (kind, o, d, extra) => {
    if (d > (kind === "pipe" ? pipeTol : tol)) return;
    const score = kind === "pipe" ? d : d - bias;
    if (!best || score < best.score) best = { kind, id: o.id, d, score, ...extra };
  };
  if (kinds.includes("head")) for (const h of data.heads || []) if (!skip.includes(h.id)) consider("head", h, dist(x, y, h.x, h.y), { x: h.x, y: h.y });
  if (kinds.includes("part")) for (const p of data.parts || []) if (!skip.includes(p.id)) consider("part", p, dist(x, y, p.x, p.y), { x: p.x, y: p.y });
  if (kinds.includes("pipe")) for (const p of data.pipes || []) {
    if (skip.includes(p.id) || !p.pts || p.pts.length < 2) continue;
    const q = project(p.pts, x, y);
    if (q) consider("pipe", p, q.d, { x: q.x, y: q.y, t: q.t, pipeKind: p.kind === "main" ? "main" : "lateral" });
  }
  return best;
}

// a hit → the connection stored on a pipe end
export const toLink = (hit) => (!hit ? null : hit.kind === "pipe" ? { kind: "pipe", id: hit.id, t: hit.t } : { kind: hit.kind, id: hit.id });

function linkPos(data, link, byId) {
  if (!link) return null;
  if (link.kind === "head") { const h = byId.heads[link.id]; return h ? [h.x, h.y] : null; }
  if (link.kind === "part") { const p = byId.parts[link.id]; return p ? [p.x, p.y] : null; }
  if (link.kind === "pipe") { const p = byId.pipes[link.id]; return p && p.pts && p.pts.length >= 2 ? pointAt(p.pts, link.t) : null; }
  return null;
}

// Keep everything that's joined in place: pipe ends follow what they're joined to, heads on a line follow the
// line, and joins to anything deleted are dropped. Returns new data (or the same object if nothing changed).
export function resolve(data) {
  if (!data) return data;
  let pipes = data.pipes || [];
  let heads = data.heads || [];
  const parts = data.parts || [];
  const ids = { heads: new Set(heads.map((h) => h.id)), parts: new Set(parts.map((p) => p.id)), pipes: new Set(pipes.map((p) => p.id)) };
  const alive = (l, self) => l && (l.kind === "head" ? ids.heads.has(l.id) : l.kind === "part" ? ids.parts.has(l.id) : l.kind === "pipe" ? ids.pipes.has(l.id) && l.id !== self : false);
  let changed = false;
  // drop joins to things that are gone
  pipes = pipes.map((p) => {
    const from = p.from && !alive(p.from, p.id) ? undefined : p.from;
    const to = p.to && !alive(p.to, p.id) ? undefined : p.to;
    if (from === p.from && to === p.to) return p;
    changed = true;
    const n = { ...p };
    if (from) n.from = from; else delete n.from;
    if (to) n.to = to; else delete n.to;
    return n;
  });
  heads = heads.map((h) => {
    if (!h.on || ids.pipes.has(h.on.id)) return h;
    changed = true;
    const n = { ...h };
    delete n.on;
    return n;
  });
  // move joined ends; a few passes so a branch off a branch follows too
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    const byId = { heads: Object.fromEntries(heads.map((h) => [h.id, h])), parts: Object.fromEntries(parts.map((p) => [p.id, p])), pipes: Object.fromEntries(pipes.map((p) => [p.id, p])) };
    heads = heads.map((h) => {
      if (!h.on) return h;
      const p = byId.pipes[h.on.id];
      if (!p || !p.pts || p.pts.length < 2) return h;
      const [x, y] = pointAt(p.pts, h.on.t);
      if (Math.abs(x - h.x) < 0.01 && Math.abs(y - h.y) < 0.01) return h;
      moved = true;
      return { ...h, x, y };
    });
    byId.heads = Object.fromEntries(heads.map((h) => [h.id, h]));
    pipes = pipes.map((p) => {
      if ((!p.from && !p.to) || !p.pts || p.pts.length < 2) return p;
      let pts = p.pts;
      const fix = (i, link) => {
        const q = linkPos(data, link, byId);
        if (!q || (Math.abs(q[0] - pts[i][0]) < 0.01 && Math.abs(q[1] - pts[i][1]) < 0.01)) return;
        if (pts === p.pts) pts = pts.slice();
        pts[i] = q;
      };
      fix(0, p.from);
      fix(pts.length - 1, p.to);
      if (pts === p.pts) return p;
      moved = true;
      return { ...p, pts };
    });
    if (!moved) break;
    changed = true;
  }
  return changed ? { ...data, pipes, heads } : data;
}

// Where pipes and heads are joined: a dot is drawn at each. kind "tee" = a pipe joined to another pipe, or a
// head sitting on a line (both need a tee or saddle fitting); "end" = a pipe joined to a head or part.
export function joints(data) {
  const out = [];
  for (const p of data.pipes || []) {
    if (!p.pts || p.pts.length < 2) continue;
    if (p.from) out.push({ x: p.pts[0][0], y: p.pts[0][1], kind: p.from.kind === "pipe" ? "tee" : "end", id: `${p.id}:from` });
    if (p.to) out.push({ x: p.pts[p.pts.length - 1][0], y: p.pts[p.pts.length - 1][1], kind: p.to.kind === "pipe" ? "tee" : "end", id: `${p.id}:to` });
  }
  for (const h of data.heads || []) if (h.on) out.push({ x: h.x, y: h.y, kind: "tee", id: `${h.id}:on` });
  return out;
}

// Tees / fittings for the parts list and quote: laterals branching off the main or another lateral, and
// heads put right on a line.
export const countTees = (data) => joints(data).filter((j) => j.kind === "tee").length;
