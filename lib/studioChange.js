// "Change this render": marks (a point, an area or a line) with notes on a picked AI render, the pictures and the
// prompt for the AI to change only what's marked, and the versions each round saves.
// Marks are stored with coordinates from 0 to 1 across and down the render, so they fit any render size.

export const MARK_TYPES = [
  { key: "point", label: "Point", hint: "Tap a spot" },
  { key: "area", label: "Area", hint: "Tap around it, corner by corner, then Done" },
  { key: "line", label: "Line", hint: "Tap where it starts, then where it ends" },
];
export const PICKS = {
  point: ["No grass here", "Add grass here", "Make this a garden bed", "Add mulch", "Add interlock here", "Remove this", "Make this smaller", "Make this bigger", "Different colour", "Add a light here", "Add a tree / shrub here"],
  line: ["Add a curb here", "Add edging here", "Straighten this edge", "Curve this edge", "Add a border row here"],
};
PICKS.area = PICKS.point;
export const MARK_COLOR = "#ff2bd6";

export const markNote = (m) => [m.pick, (m.text || "").trim()].filter(Boolean).join(". ");
export const needs = (type) => (type === "point" ? 1 : type === "line" ? 2 : 3);
let n = 0;
export const markId = () => `m${Date.now().toString(36)}${(n++).toString(36)}`;

const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
function band(x, y) {
  const v = y < 0.34 ? "top" : y < 0.67 ? "middle" : "bottom";
  const h = x < 0.34 ? "left" : x < 0.67 ? "centre" : "right";
  return v === "middle" && h === "centre" ? "the middle" : `${v} ${h}`;
}
function inside(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i][1] > p[1]) !== (pts[j][1] > p[1]) && p[0] < ((pts[j][0] - pts[i][0]) * (p[1] - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
  }
  return c;
}
// how much of the picture an area covers (0..1), by sampling
function cover(pts) {
  let k = 0;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (inside([(x + 0.5) / 40, (y + 0.5) / 40], pts)) k++;
  return k / 1600;
}
// where a mark is, in words
export function markWhere(m) {
  const p = m.pts;
  if (m.type === "point") return `${band(p[0][0], p[0][1])}, at ${pct(p[0][0])} across and ${pct(p[0][1])} down`;
  if (m.type === "line") return `${band((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2)}; a line from ${pct(p[0][0])} across, ${pct(p[0][1])} down to ${pct(p[1][0])} across, ${pct(p[1][1])} down`;
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const cx = xs.reduce((a, b) => a + b, 0) / xs.length, cy = ys.reduce((a, b) => a + b, 0) / ys.length;
  const c = cover(p);
  return `${band(cx, cy)}; from ${pct(Math.min(...xs))} to ${pct(Math.max(...xs))} across and ${pct(Math.min(...ys))} to ${pct(Math.max(...ys))} down${c ? `, about ${Math.max(1, Math.round(c * 100))}% of the picture` : ""}`;
}

// the prompt for one round of changes
export function changePrompt(marks, { mask = false, time } = {}) {
  const lines = marks.map((m, i) => `Mark ${i + 1} (${m.type}, ${markWhere(m)}): ${markNote(m)}.`);
  return [
    `Image 1 is a finished photo-real picture of a client's property with a landscape design. Image 2 is the same picture with numbered change marks drawn on it in bright magenta.${mask ? " Image 3 is a mask of the same size: white where the marks are, black everywhere else." : ""} Make image 1 again with ONLY the marked changes.`,
    "",
    "The changes (do exactly what each note says, only there):",
    ...lines,
    "",
    "Rules:",
    "- Change ONLY what is marked, exactly as each note says. Everything that isn't marked stays exactly the same as image 1, pixel for pixel as far as possible: the house, roof, windows, sky, framing, camera angle, lighting, shadows, colours, plants, trees, hardscape and every item not marked.",
    "- Do not add anything new outside the marks, and do not remove or move anything outside the marks.",
    "- A point mark means a change at or right around that spot. An area mark means inside that outline only. A line mark means along that line only.",
    "- Where a mark doesn't ask for it, grass, garden beds and mulch never become a hard surface, and patios, walkways and other hard surfaces are never made bigger, extended or joined to anything.",
    "- Make each change look real and finished, blended naturally into the picture.",
    "- Never draw the marks, numbers, outlines or any text in the picture.",
    `- Keep the same size, framing and ${time ? `${time} ` : ""}lighting as image 1.`,
  ].join("\n");
}

// ---------- drawing ----------
const P = (pts, W, H) => pts.map((p) => `${(p[0] * W).toFixed(1)},${(p[1] * H).toFixed(1)}`).join(" ");
// number spots: beside the mark, nudged apart
export function markSpots(marks, W, H, r) {
  const spots = marks.map((m) => {
    const ps = m.pts.map((p) => [p[0] * W, p[1] * H]);
    if (m.type === "point") return [ps[0][0] + r * 2.2, ps[0][1] - r * 1.6];
    if (m.type === "line") return [(ps[0][0] + ps[1][0]) / 2 + r * 1.4, (ps[0][1] + ps[1][1]) / 2 - r * 1.4];
    const cx = ps.reduce((a, p) => a + p[0], 0) / ps.length, cy = ps.reduce((a, p) => a + p[1], 0) / ps.length;
    return [cx, cy];
  });
  const gap = r * 2.6;
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i], b = spots[j];
      let dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
      if (d >= gap) continue;
      if (d < 0.01) { dx = 1; dy = 0.3; d = Math.hypot(dx, dy); }
      const push = (gap - d) / 2 + 0.5;
      spots[i] = [a[0] - (dx / d) * push, a[1] - (dy / d) * push];
      spots[j] = [b[0] + (dx / d) * push, b[1] + (dy / d) * push];
      moved = true;
    }
    for (const s of spots) { s[0] = Math.max(r + 1, Math.min(W - r - 1, s[0])); s[1] = Math.max(r + 1, Math.min(H - r - 1, s[1])); }
    if (!moved) break;
  }
  return spots;
}
// the marks as SVG markup (on screen and in image 2). opts: { sel, draft, u }
export function marksSvg(marks, W, H, { sel = null, draft = null, labels = true } = {}) {
  const u = Math.max(W, H) / 420;
  const c = MARK_COLOR, out = [];
  const one = (m, isDraft) => {
    const ps = m.pts;
    const on = sel && m.id === sel;
    const sw = (on ? 2.6 : 2) * u;
    if (m.type === "area" && ps.length >= 3 && !isDraft) out.push(`<polygon points="${P(ps, W, H)}" fill="${c}" fill-opacity=".22" stroke="#fff" stroke-width="${sw + 1.6 * u}" stroke-linejoin="round"/><polygon points="${P(ps, W, H)}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linejoin="round"${on ? ` stroke-dasharray="${3 * u} ${2 * u}"` : ""}/>`);
    else if (m.type === "line" || (m.type === "area")) {
      if (ps.length >= 2) out.push(`<polyline points="${P(ps, W, H)}" fill="none" stroke="#fff" stroke-width="${sw + 1.6 * u}" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${P(ps, W, H)}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${isDraft ? ` stroke-dasharray="${3 * u} ${2 * u}"` : ""}/>`);
      ps.forEach((p) => out.push(`<circle cx="${p[0] * W}" cy="${p[1] * H}" r="${2.2 * u}" fill="${c}" stroke="#fff" stroke-width="${0.8 * u}"/>`));
    } else if (m.type === "point") {
      out.push(`<circle cx="${ps[0][0] * W}" cy="${ps[0][1] * H}" r="${5 * u}" fill="${c}" fill-opacity=".35" stroke="#fff" stroke-width="${1.2 * u}"/><circle cx="${ps[0][0] * W}" cy="${ps[0][1] * H}" r="${2.2 * u}" fill="${c}" stroke="#fff" stroke-width="${0.8 * u}"/>`);
    }
    if (on && !isDraft && m.type !== "point") ps.forEach((p, k) => out.push(`<circle class="rc-vtx" data-k="${k}" cx="${p[0] * W}" cy="${p[1] * H}" r="${3.4 * u}" fill="#fff" stroke="${c}" stroke-width="${1 * u}"/>`));
  };
  marks.forEach((m) => one(m, false));
  if (draft && draft.pts.length) one({ ...draft, id: "_d" }, true);
  if (labels) {
    const r = 5 * u;
    const spots = markSpots(marks, W, H, r);
    marks.forEach((m, i) => {
      const [x, y] = spots[i];
      out.push(`<circle class="rc-lbl" data-i="${i}" cx="${x}" cy="${y}" r="${r}" fill="#111827" stroke="${c}" stroke-width="${1 * u}"/><text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-weight="700" font-size="${5.8 * u}" fill="#fff">${i + 1}</text>`);
    });
  }
  return out.join("");
}
const svgImage = (inner, W, H) => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => res(i); i.onerror = rej;
  i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${inner}</svg>`)}`;
});
// image 2: the render with the marks and numbers on it
export async function markedPicture(img, marks, W, H) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0, W, H);
  g.drawImage(await svgImage(marksSvg(marks, W, H, {}), W, H), 0, 0, W, H);
  return c;
}
// the marked spots, a little bigger than drawn so the AI can blend the change in
function spotsSvg(marks, W, H, fill) {
  const u = Math.max(W, H) / 420;
  return marks.map((m) => {
    if (m.type === "point") return `<circle cx="${m.pts[0][0] * W}" cy="${m.pts[0][1] * H}" r="${22 * u}" fill="${fill}"/>`;
    if (m.type === "line") return `<polyline points="${P(m.pts, W, H)}" fill="none" stroke="${fill}" stroke-width="${16 * u}" stroke-linecap="round"/>`;
    return `<polygon points="${P(m.pts, W, H)}" fill="${fill}" stroke="${fill}" stroke-width="${10 * u}" stroke-linejoin="round"/>`;
  }).join("");
}
// image 3: white where the marks are, black elsewhere (JPEG)
export async function maskPicture(marks, W, H) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  g.drawImage(await svgImage(spotsSvg(marks, W, H, "#fff"), W, H), 0, 0, W, H);
  return c;
}
// the OpenAI edit mask (PNG): see-through where it may paint (the marks), solid everywhere else
export async function editMask(marks, W, H) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = "destination-out";
  g.drawImage(await svgImage(spotsSvg(marks, W, H, "#000"), W, H), 0, 0, W, H);
  return c.toDataURL("image/png");
}

// ---------- versions ----------
// meta: data.renders. A version made by a round has { from, root, marks, round }. Version 1 is the render the
// changes started from.
export function rootOf(meta, id) {
  let cur = id, seen = 0;
  while (cur && meta[cur] && meta[cur].from && seen++ < 50) cur = meta[cur].from;
  return cur;
}
// every version in the family of `id`, oldest first: [{ r, n, parent }]
export function versionsOf(list, meta, id) {
  const root = rootOf(meta, id);
  const fam = (list || []).filter((r) => r.id === root || (meta[r.id] && meta[r.id].root === root));
  const m = (r) => meta[r.id] || {};
  fam.sort((a, b) => (a.id === root ? -1 : b.id === root ? 1
    : String(a.created_at).localeCompare(String(b.created_at)) || String(m(a).round || "").localeCompare(String(m(b).round || "")) || (m(a).take || 0) - (m(b).take || 0)));
  return fam.map((r, i) => ({ r, n: i + 1, parent: i === 0 ? null : (meta[r.id] || {}).from || null }));
}
export function changesText(marks) {
  return (marks || []).map(markNote).filter(Boolean).map((t) => t.charAt(0).toLowerCase() + t.slice(1)).join(", ");
}
