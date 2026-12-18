// "Pipes" on the AI render: the main line and each zone's laterals exactly as designed, plus the valve box,
// controller, backflow and water source, drawn on top of the picture (never by the AI). Used on screen (SVG, in
// RenderOverlay), on the client page, and on saved copies (canvas).
import { pipeKind, pipeLength } from "@/lib/designs";
import { labelLayout } from "@/lib/designSheet";
import { isDrip, dripHoles, DRIP_COLOR, dripZones } from "@/lib/drip";
import { pipeSize } from "@/lib/equipment";

export const MAIN_COLOR = "#1e3a8a";
const PART_STYLE = {
  valvebox: { fill: "#166534", letter: "VB", label: "Valve box" },
  controller: { fill: "#0f172a", letter: "C", label: "Controller (timer)" },
  backflow: { fill: "#7c2d12", letter: "B", label: "Backflow" },
  water: { fill: "#0369a1", letter: "", label: "Water source" },
  valve: { fill: null, letter: "V", label: "Zone valve" },
};

export const hasPipes = (data) => (data.pipes || []).some((p) => p.pts && p.pts.length >= 2);

// "Zone 1 – Front lawn" (or just the zone's name when it already says Zone)
export function zoneTitle(z, i) {
  const name = (z.name || "").trim();
  if (!name) return `Zone ${i + 1}`;
  return /^zone\b/i.test(name) ? name : `Zone ${i + 1} – ${name}`;
}

// Legend rows: [{ color, label, ft, main }] — main line first, then each zone that has pipe, in zone order
export function pipeLegend(data, base) {
  const ft = (px) => (base && base.ftPerPx ? Math.round(px * base.ftPerPx) : null);
  const rows = [];
  const pipes = (data.pipes || []).filter((p) => p.pts && p.pts.length >= 2);
  const main = pipes.filter((p) => pipeKind(p) === "main").reduce((s, p) => s + pipeLength(p.pts), 0);
  // the size when every pipe in the row is the same ("¾\" poly"), or "mixed sizes"
  const sizeOf = (list) => { const set = [...new Set(list.map((p) => pipeSize(p, data)).filter(Boolean))]; return set.length === 1 ? set[0] : set.length > 1 ? "mixed sizes" : ""; };
  if (main) rows.push({ color: MAIN_COLOR, label: "Main line", ft: ft(main), main: true, size: sizeOf(pipes.filter((p) => pipeKind(p) === "main")) });
  (data.zones || []).forEach((z, i) => {
    const len = pipes.filter((p) => pipeKind(p) === "lateral" && p.zone === z.id).reduce((s, p) => s + pipeLength(p.pts), 0);
    if (len) rows.push({ color: z.color, label: zoneTitle(z, i), ft: ft(len), size: sizeOf(pipes.filter((p) => pipeKind(p) === "lateral" && p.zone === z.id)) });
  });
  const loose = pipes.filter((p) => pipeKind(p) === "lateral" && !(data.zones || []).some((z) => z.id === p.zone)).reduce((s, p) => s + pipeLength(p.pts), 0);
  if (loose) rows.push({ color: "#94a3b8", label: "Other pipe", ft: ft(loose) });
  // drip lines: one row, or one per zone when there are several drip zones
  const dz = dripZones(data, base);
  dz.forEach((z) => rows.push({ color: DRIP_COLOR, drip: true, label: dz.length > 1 ? `Drip line – ${z.name}` : "Drip line", ft: z.ft }));
  return rows;
}
// The corner with the least going on (parts, heads, labels, pipes), for the legend: "bl" | "br" | "tl" | "tr"
export function legendCorner(data, base, crop = null) {
  const C = crop && !crop.full ? crop : { x: 0, y: 0, w: base.w, h: base.h };
  const W = C.w, H = C.h, bw = W * 0.42, bh = H * 0.34;
  const pts = [
    ...(data.parts || []).map((p) => [p.x, p.y, 3]),
    ...(data.heads || []).map((h) => [h.x, h.y, 1]),
    ...(data.pipes || []).flatMap((p) => (p.pts || []).map(([x, y]) => [x, y, 1])),
  ];
  let labels = [];
  try { labels = labelLayout(data, base, { bounds: crop && !crop.full ? crop : null }); } catch { labels = []; }
  for (const l of labels) pts.push([l.x, l.y, 3]);
  const box = { bl: [C.x, C.y + H - bh], br: [C.x + W - bw, C.y + H - bh], tl: [C.x, C.y], tr: [C.x + W - bw, C.y] };
  let best = "bl", bestN = Infinity;
  for (const k of ["bl", "br", "tl", "tr"]) {
    const [x0, y0] = box[k];
    const n = pts.reduce((s2, [x, y, wgt]) => s2 + (x >= x0 && x <= x0 + bw && y >= y0 && y <= y0 + bh ? wgt : 0), 0);
    if (n < bestN) { bestN = n; best = k; }
  }
  return best;
}
export const legendText = (r) => `${r.label}${r.ft ? ` · ~${r.ft} ft` : ""}${r.size ? ` · ${r.size}` : ""}`;

// sizes in picture pixels for a picture of this size
const sizes = (base) => { const u = Math.max(base.w, base.h) / 700; return { u, main: 7 * u, lat: 4 * u, edge: 2.2 * u, part: 10 * u }; };
const zoneColor = (data) => { const m = Object.fromEntries((data.zones || []).map((z) => [z.id, z.color])); return (id) => m[id] || "#94a3b8"; };

// ---------- canvas (saved picture, PDF, plan sheet) ----------
// rect: where the picture sits on the canvas ({ ox, oy, dw, dh }). legend: draw the legend in the bottom-left corner.
export function drawPipes(ctx, data, base, rect, { legend = true, onlyDrip = false } = {}) {
  const sx = rect.dw / base.w, sy = rect.dh / base.h;
  const S = sizes(base);
  const col = zoneColor(data);
  const pipes = (data.pipes || []).filter((p) => p.pts && p.pts.length >= 2 && (!onlyDrip || isDrip(p)));
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.ox, rect.oy, rect.dw, rect.dh); ctx.clip();
  ctx.setTransform(sx, 0, 0, sy, rect.ox, rect.oy);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const line = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
  // laterals under the main line; each: soft shadow, white edge, colour (slightly see-through)
  const order = [...pipes.filter((p) => pipeKind(p) !== "main"), ...pipes.filter((p) => pipeKind(p) === "main")];
  for (const p of order) {
    if (isDrip(p)) {
      // drip line: dark hose with a white edge, and the drip holes as tiny blue dots
      line(p.pts);
      ctx.globalAlpha = 0.35; ctx.strokeStyle = "#000"; ctx.lineWidth = S.lat * 0.9 + S.edge * 2 + 2 * S.u; ctx.stroke();
      ctx.globalAlpha = 0.95; ctx.strokeStyle = "#fff"; ctx.lineWidth = S.lat * 0.9 + S.edge * 2; ctx.stroke();
      ctx.globalAlpha = 0.95; ctx.strokeStyle = DRIP_COLOR; ctx.lineWidth = S.lat * 0.9; ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = "#7dd3fc";
      for (const [x, y] of dripHoles(p, base, 300)) { ctx.beginPath(); ctx.arc(x, y, S.u * 1.4, 0, Math.PI * 2); ctx.fill(); }
      continue;
    }
    const main = pipeKind(p) === "main";
    const w = main ? S.main : S.lat;
    line(p.pts);
    ctx.globalAlpha = 0.35; ctx.strokeStyle = "#000"; ctx.lineWidth = w + S.edge * 2 + 2 * S.u; ctx.stroke();
    ctx.globalAlpha = 0.95; ctx.strokeStyle = "#fff"; ctx.lineWidth = w + S.edge * 2; ctx.stroke();
    ctx.globalAlpha = 0.88; ctx.strokeStyle = main ? MAIN_COLOR : col(p.zone); ctx.lineWidth = w; ctx.stroke();
    if (main) { ctx.globalAlpha = 0.9; ctx.strokeStyle = "#93c5fd"; ctx.lineWidth = 1.6 * S.u; ctx.setLineDash([8 * S.u, 7 * S.u]); ctx.stroke(); ctx.setLineDash([]); }
  }
  ctx.globalAlpha = 1;
  // parts
  for (const p of onlyDrip ? [] : data.parts || []) {
    const st = PART_STYLE[p.type];
    if (!st) continue;
    const s = S.part;
    ctx.fillStyle = st.fill || col(p.zone); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * S.u;
    ctx.beginPath();
    if (p.type === "water") ctx.arc(p.x, p.y, s * 1.1, 0, Math.PI * 2);
    else if (p.type === "valvebox") rr(ctx, p.x - s * 1.3, p.y - s, s * 2.6, s * 2, 4 * S.u);
    else rr(ctx, p.x - s, p.y - s, s * 2, s * 2, 4 * S.u);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fff";
    if (p.type === "water") {
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 6.5 * S.u);
      ctx.bezierCurveTo(p.x - 5 * S.u, p.y - 0.5 * S.u, p.x - 5 * S.u, p.y + 5 * S.u, p.x, p.y + 5 * S.u);
      ctx.bezierCurveTo(p.x + 5 * S.u, p.y + 5 * S.u, p.x + 5 * S.u, p.y - 0.5 * S.u, p.x, p.y - 6.5 * S.u); ctx.fill();
    } else {
      ctx.font = `800 ${(p.type === "valvebox" ? 10.5 : 12.5) * S.u}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(st.letter, p.x, p.y + 0.6 * S.u);
    }
  }
  ctx.restore();
  if (legend) drawPipeLegend(ctx, pipeLegend(data, base), rect, legendCorner(data, base));
}

// legend card in a corner of the picture: "Pipes" rows, then a "Heads" section (spray / rotor / drip counts)
export function drawPipeLegend(ctx, rows, rect, corner = "bl", heads = []) {
  if (!rows.length && !heads.length) return;
  const fs = Math.max(11, Math.min(26, rect.dw / 60));
  const pad = fs * 0.7, lh = fs * 1.5;
  const lines = [];
  if (rows.length) { lines.push({ title: "Pipes" }); rows.forEach((r) => lines.push({ row: r })); }
  if (heads.length) { lines.push({ title: "Heads" }); heads.forEach((h) => lines.push({ head: h })); }
  const font = (wgt) => `${wgt} ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.save();
  ctx.font = font(700);
  const tw = Math.max(...lines.map((l) => ctx.measureText(l.title || (l.row ? legendText(l.row) : `${l.head.label}: ${l.head.count}`)).width));
  const w = tw + fs * 2.4 + pad * 2, h = lh * lines.length + pad * 1.4;
  const x = corner[1] === "r" ? rect.ox + rect.dw - w - fs * 0.8 : rect.ox + fs * 0.8;
  const y = corner[0] === "t" ? rect.oy + fs * 0.8 : rect.oy + rect.dh - h - fs * 0.8;
  ctx.fillStyle = "rgba(15,23,42,.82)"; rr(ctx, x, y, w, h, fs * 0.6); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = Math.max(1, fs * 0.06); ctx.stroke();
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  lines.forEach((l, i) => {
    const cy = y + pad + lh * (i + 0.5);
    if (l.title) { ctx.fillStyle = "#fff"; ctx.font = font(800); ctx.fillText(l.title, x + pad, cy); return; }
    ctx.font = font(600);
    if (l.row) {
      const r = l.row;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#fff"; ctx.lineWidth = (r.main ? 0.5 : 0.36) * fs + 3; ctx.beginPath(); ctx.moveTo(x + pad + fs * 0.2, cy); ctx.lineTo(x + pad + fs * 1.4, cy); ctx.stroke();
      ctx.strokeStyle = r.color; ctx.lineWidth = (r.main ? 0.5 : 0.36) * fs; ctx.stroke();
      if (r.drip) { ctx.fillStyle = "#7dd3fc"; for (const dx of [0.45, 0.8, 1.15]) { ctx.beginPath(); ctx.arc(x + pad + fs * dx, cy, fs * 0.07, 0, Math.PI * 2); ctx.fill(); } }
      ctx.fillStyle = "#fff"; ctx.fillText(legendText(r), x + pad + fs * 2.1, cy);
    } else {
      headGlyph(ctx, l.head.type, x + pad + fs * 0.8, cy, fs * 0.36);
      ctx.fillStyle = "#fff"; ctx.fillText(`${l.head.label}: ${l.head.count}`, x + pad + fs * 2.1, cy);
    }
  });
  ctx.restore();
}
// legend shapes (white on the dark card): spray dot, rotor ring with a notch, drip square
function headGlyph(ctx, type, x, y, s) {
  ctx.save(); ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff";
  if (type === "dripline") { ctx.strokeStyle = "#a16207"; ctx.lineWidth = s * 0.7; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x - s * 1.4, y); ctx.lineTo(x + s * 1.4, y); ctx.stroke(); ctx.fillStyle = "#7dd3fc"; for (const d of [-0.8, 0, 0.8]) { ctx.beginPath(); ctx.arc(x + s * d, y, s * 0.22, 0, Math.PI * 2); ctx.fill(); } }
  else if (type === "rotor") { ctx.lineWidth = s * 0.55; ctx.beginPath(); ctx.arc(x, y, s * 0.9, -Math.PI / 2 + 0.7, -Math.PI / 2 - 0.7 + Math.PI * 2); ctx.stroke(); }
  else if (type === "drip") ctx.fillRect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6);
  else { ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- the client's copy: the picture with a footer ----------
// picture: a canvas already showing the render with its overlay. → a new canvas with a white footer under it.
export function withFooter(picture, { address = "", company = "", phone = "", date = new Date(), client = "" } = {}) {
  const W = picture.width;
  const fs = Math.max(14, Math.round(W / 55));
  const foot = Math.round(fs * 4.2);
  const c = document.createElement("canvas");
  c.width = W; c.height = picture.height + foot;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, c.height);
  ctx.drawImage(picture, 0, 0);
  ctx.fillStyle = "#e2e8f0"; ctx.fillRect(0, picture.height, W, Math.max(1, fs * 0.08));
  const pad = fs * 1.1, y1 = picture.height + foot * 0.36, y2 = picture.height + foot * 0.7;
  const when = date.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
  ctx.textBaseline = "middle";
  ctx.textAlign = "left"; ctx.fillStyle = "#0f172a"; ctx.font = `800 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(fit(ctx, [client, address].filter(Boolean).join(" · ") || "Your sprinkler layout", W * 0.58), pad, y1);
  ctx.fillStyle = "#64748b"; ctx.font = `600 ${fs * 0.82}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(`Sprinkler layout · ${when}`, pad, y2);
  ctx.textAlign = "right"; ctx.fillStyle = "#0f172a"; ctx.font = `800 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(fit(ctx, company || "", W * 0.4), W - pad, y1);
  if (phone) { ctx.fillStyle = "#64748b"; ctx.font = `700 ${fs * 0.88}px system-ui, -apple-system, Segoe UI, sans-serif`; ctx.fillText(phone, W - pad, y2); }
  return c;
}
function fit(ctx, s, max) {
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 4 && ctx.measureText(s + "…").width > max) s = s.slice(0, -1);
  return s + "…";
}
