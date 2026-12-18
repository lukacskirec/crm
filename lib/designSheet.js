// Design studio: equipment, the summary table, labels on the render, the plan sheet image, PDF and saving.
import { supabase } from "@/lib/supabase";
import { localList } from "@/lib/localdb";
import { HEAD_TYPES, PART_TYPES, countDesign, sprayPath } from "@/lib/designs";
import { drawOutlines, outlineLegend } from "@/lib/designAccuracy";
import { drawPipes, hasPipes, drawPipeLegend, pipeLegend, legendCorner } from "@/lib/pipeOverlay";
import { propertyView, shadeOutside, cropCanvas } from "@/lib/property";
import { drawHeads, hasHeads, headsOn, headCounts } from "@/lib/headMarkers";
import { headModelsText, partGroups, pipeGroups } from "@/lib/equipment";

const BUCKET = "property-photos";
const isCloud = (account) => account && account.mode === "cloud";

// ---------- equipment ----------
export const EQUIPMENT = [
  { key: "spray", label: "Spray heads", for: "spray", picks: ["Hunter Pro-Spray", "Hunter MP Rotator", "Rain Bird 1800", "Toro 570Z"] },
  { key: "rotor", label: "Rotor heads", for: "rotor", picks: ["Hunter PGP Ultra", "Hunter I-20", "Rain Bird 5004", "Toro T5"] },
  { key: "drip", label: "Drip", for: "drip", picks: ["Rain Bird XFD", "Hunter PLD", "Netafim Techline"] },
  { key: "valve", label: "Zone valves", picks: ['Hunter PGV 1"', 'Rain Bird DV 1"', "Toro EZ-Flo"] },
  { key: "controller", label: "Controller (timer)", picks: ["Hunter X-Core", "Hunter Pro-HC (Wi-Fi)", "Rain Bird ESP-TM2", "Rachio 3"] },
  { key: "backflow", label: "Backflow", picks: ['Watts 007 3/4"', "Febco 765", "Zurn Wilkins 720A"] },
  { key: "mainSize", label: "Main line pipe", picks: ['1"', '1-1/4"', '3/4"'] },
  { key: "lateralSize", label: "Lateral pipe", picks: ['1"', '3/4"', '1/2" poly'] },
];
const clean = (e) => Object.fromEntries(EQUIPMENT.map((f) => [f.key, String((e && e[f.key]) || "").trim().slice(0, 60)]).filter(([, v]) => v));

// Company default = the answers on the company's most recently changed design that has some.
export async function equipmentDefaults(account, exceptId) {
  try {
    const rows = !isCloud(account)
      ? localList("designs").sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
      : ((await supabase.from("designs").select("id, data, updated_at").order("updated_at", { ascending: false }).limit(25)).data || []);
    const hit = rows.find((d) => d.id !== exceptId && d.data && d.data.equipment && Object.keys(clean(d.data.equipment)).length);
    return hit ? clean(hit.data.equipment) : {};
  } catch {
    return {};
  }
}
export const cleanEquipment = clean;

// ---------- summary table ----------
// [label, value] rows: what goes in, by zone, with the brands and models from Equipment.
export function summaryRows(design, { all = false } = {}) {
  const data = design.data || {};
  const eq = clean(data.equipment);
  const c = countDesign(data, design.base);
  const rows = [];
  const withModel = (n, key) => `${n}${eq[key] ? ` · ${eq[key]}` : ""}`;
  const ftOf = (px) => (design.base && design.base.ftPerPx ? Math.round(px * design.base.ftPerPx) : null);
  // heads, by brand and model
  for (const t of Object.keys(HEAD_TYPES)) {
    if (!c.byType[t]) continue;
    const models = headModelsText(data, t);
    rows.push([HEAD_TYPES[t].plural, models ? `${c.byType[t]} · ${models}` : withModel(c.byType[t], t)]);
  }
  for (const z of data.zones || []) {
    const b = c.byZone[z.name];
    if (!b) continue;
    rows.push([`  ${z.name}`, Object.keys(HEAD_TYPES).filter((t) => b[t]).map((t) => `${b[t]} ${t === "drip" ? "drip" : t}`).join(", ")]);
  }
  const partNames = (type) => partGroups(data, type).filter((g) => g.text).map((g) => (g.count > 1 ? `${g.text} (${g.count})` : g.text)).join(", ");
  if (c.valvesTotal) {
    const boxes = (data.parts || []).filter((p) => p.type === "valvebox").map((p) => Math.max(1, Math.round(Number(p.valves) || 1)));
    const vn = partNames("valve");
    rows.push(["Zone valves", (vn ? `${c.valvesTotal} · ${vn}` : withModel(c.valvesTotal, "valve")) + (boxes.length > 1 ? ` (boxes: ${boxes.join(" + ")})` : "")]);
  }
  if (c.parts.valvebox) { const n = partNames("valvebox"); rows.push([c.parts.valvebox === 1 ? "Valve box" : "Valve boxes", n ? `${c.parts.valvebox} · ${n}` : String(c.parts.valvebox)]); }
  if (c.parts.controller || eq.controller) { const n = partNames("controller"); rows.push(["Controller (timer)", c.parts.controller ? (n ? `${c.parts.controller} · ${n}` : withModel(c.parts.controller, "controller")) : eq.controller]); }
  if (c.parts.water) rows.push(["Water source", String(c.parts.water)]);
  if (c.parts.backflow || eq.backflow) { const n = partNames("backflow"); rows.push(["Backflow", c.parts.backflow ? (n ? `${c.parts.backflow} · ${n}` : withModel(c.parts.backflow, "backflow")) : eq.backflow]); }
  // pipe, by size
  const sizes = (kind) => pipeGroups(data).filter((g) => g.kind === kind);
  const pipeText = (kind, totalFt) => {
    const gs = sizes(kind);
    if (gs.length === 1) return `~${totalFt} ft${gs[0].size ? ` · ${gs[0].size}` : ""}`;
    return `~${totalFt} ft · ${gs.map((g) => `${g.size || "size not set"}${ftOf(g.px) != null ? ` ~${ftOf(g.px)} ft` : ""}`).join(", ")}`;
  };
  if (c.mainFt) rows.push(["Main line", pipeText("main", c.mainFt)]);
  if (c.lateralFt) rows.push(["Lateral pipe", pipeText("lateral", c.lateralFt)]);
  if (c.drip.lines) {
    const brands = [...new Set((data.pipes || []).filter((p) => p.kind === "drip" && p.eq && p.eq.brand).map((p) => [p.eq.brand, p.eq.model].filter(Boolean).join(" ")))];
    rows.push(["Drip line", `${c.dripFt != null ? `~${c.dripFt} ft · ` : ""}${c.drip.lines} line${c.drip.lines === 1 ? "" : "s"}${brands.length ? ` · ${brands.join(", ")}` : ""}`]);
    rows.push(["Drip regulators + filters", `${c.drip.regulators} + ${c.drip.filters}`]);
  }
  if (c.tees) rows.push(["Tees / fittings", String(c.tees)]);
  // ticked off on the plan sheet, and your own lines
  const sl = data.sheetLines || {};
  const off = new Set(sl.off || []);
  const out = all ? rows : rows.filter(([l]) => !off.has(l.trim()));
  for (const x of sl.extra || []) if (x && x.label) out.push([x.label, x.value || ""]);
  return out;
}

// ---------- labels ----------
const LABELLED = { controller: "Timer / controller", valvebox: "Valve box", water: "Water source", backflow: "Backflow", valve: "Zone valve" };
export function labelText(part, eq = {}) {
  if (part.type === "valvebox") { const n = Math.max(1, Math.round(Number(part.valves) || 1)); return `Valve box (${n} valve${n === 1 ? "" : "s"})`; }
  if (part.type === "controller" && part.eq && (part.eq.brand || part.eq.model)) return `Timer: ${[part.eq.brand, part.eq.model].filter(Boolean).join(" ")}`;
  if (part.type === "controller" && eq.controller) return `Timer: ${eq.controller}`;
  return LABELLED[part.type] || PART_TYPES[part.type]?.label || "";
}
// Where each label sits (picture pixels): moved by hand (data.labels[partId] = [x, y]) or placed automatically
// near its part, pointing away from the middle, without overlapping another label or running off the picture.
// fs: label text size in picture pixels (on screen it's set so the text stays readable at the shown size).
export function labelLayout(data, base, { fs: fsIn, bounds } = {}) {
  const B = bounds || { x: 0, y: 0, w: base.w, h: base.h };
  const W = B.w, H = B.h, X0 = B.x, Y0 = B.y;
  const fs = Math.max(Math.max(W, H) / 52, fsIn || 0);
  const eq = clean(data.equipment);
  const parts = (data.parts || []).filter((p) => LABELLED[p.type]);
  const placed = [];
  const hits = (b) => placed.some((o) => !(b.x1 < o.x0 || b.x0 > o.x1 || b.y1 < o.y0 || b.y0 > o.y1));
  const boxAt = (cx, cy, w, h) => ({ x0: cx - w / 2 - 6, x1: cx + w / 2 + 6, y0: cy - h / 2 - 6, y1: cy + h / 2 + 6 });
  const mid = [X0 + W / 2, Y0 + H / 2];
  const out = [];
  for (const p of parts) {
    const text = labelText(p, eq);
    const w = text.length * fs * 0.56 + fs * 1.2;
    const h = fs * 1.9;
    let pos = data.labels && data.labels[p.id];
    if (!pos) {
      const away = Math.atan2(p.y - mid[1], p.x - mid[0]);
      const dist = Math.max(W, H) * 0.09;
      let best = null;
      for (let k = 0; k < 16 && !best; k++) {
        const a = away + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        for (const d of [dist, dist * 1.5, dist * 2]) {
          const cx = p.x + Math.cos(a) * d;
          const cy = p.y + Math.sin(a) * d;
          const b = boxAt(cx, cy, w, h);
          if (b.x0 < X0 || b.y0 < Y0 || b.x1 > X0 + W || b.y1 > Y0 + H || hits(b)) continue;
          best = [cx, cy];
          break;
        }
      }
      pos = best || [Math.min(X0 + W - w / 2 - 8, Math.max(X0 + w / 2 + 8, p.x)), Math.min(Y0 + H - h / 2 - 8, Math.max(Y0 + h / 2 + 8, p.y - dist))];
    }
    placed.push(boxAt(pos[0], pos[1], w, h));
    out.push({ id: p.id, type: p.type, text, x: pos[0], y: pos[1], px: p.x, py: p.y, w, h, fs });
  }
  return out;
}

// ---------- drawing on a canvas (render, labels, coverage) ----------
// Draws the overlay for picture-pixel coordinates mapped into the rectangle (ox, oy, dw, dh) of the canvas.
export function drawOverlay(ctx, data, base, rect, { coverage = true, labels = true, dry = false, pipes = false, heads: headsOpt, pipeLegend: withLegend = true, labelBounds = null } = {}) {
  const heads = headsOn({ heads: headsOpt, pipes });
  const sx = rect.dw / base.w, sy = rect.dh / base.h;
  const zones = Object.fromEntries((data.zones || []).map((z) => [z.id, z.color]));
  const col = (z) => zones[z] || "#94a3b8";
  // "Areas" (off unless switched on): lawn and dry areas
  if (dry) drawOutlines(ctx, data, rect, base, { k: rect.dw / 700 > 1 ? rect.dw / 700 : 1 });
  if (coverage) {
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.ox, rect.oy, rect.dw, rect.dh); ctx.clip(); // spray past the edge of the picture isn't drawn
    ctx.setTransform(sx, 0, 0, sy, rect.ox, rect.oy);
    for (const h of data.heads || []) {
      const path = h.type === "drip" ? null : new Path2D(sprayPath(h));
      ctx.fillStyle = col(h.zone);
      ctx.strokeStyle = col(h.zone);
      ctx.globalAlpha = 0.28;
      if (path) ctx.fill(path); else { ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.fill(); }
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.5 / Math.min(sx, sy);
      if (path) ctx.stroke(path); else ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(h.x, h.y, 5 / Math.min(sx, sy), 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
      ctx.lineWidth = 2.5 / Math.min(sx, sy); ctx.strokeStyle = col(h.zone); ctx.stroke();
    }
    ctx.restore();
  }
  // "Pipes": the lines exactly as designed, the parts, and a legend
  if (pipes && hasPipes(data)) drawPipes(ctx, data, base, rect, { legend: withLegend });
  // the Heads view shows drip lines too (they water like heads do)
  else if (heads && (data.pipes || []).some((p) => p.kind === "drip")) drawPipes(ctx, data, base, rect, { legend: false, onlyDrip: true });
  // "Heads": every head marked where it is in the design, numbered like the studio
  if (heads && hasHeads(data)) {
    const zc = Object.fromEntries((data.zones || []).map((z) => [z.id, z.color]));
    drawHeads(ctx, data, base, rect, (id) => zc[id] || "#94a3b8");
  }
  if (labels) {
    const scale = rect.dw / base.w; // label size follows the picture's width (or the crop's), never stretched
    for (const l of labelLayout(data, base, { bounds: labelBounds && !labelBounds.full ? labelBounds : null })) {
      const x = rect.ox + l.x * sx, y = rect.oy + l.y * sy, px = rect.ox + l.px * sx, py = rect.oy + l.py * sy;
      const fs = l.fs * scale, w = l.w * scale, h = l.h * scale;
      ctx.save();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(2, fs * 0.16);
      ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = fs * 0.4;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
      if (!(pipes && hasPipes(data))) { ctx.beginPath(); ctx.arc(px, py, fs * 0.32, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill(); } // the part's icon shows instead
      ctx.fillStyle = "rgba(15,23,42,.92)";
      roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = Math.max(1.5, fs * 0.09); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(l.text, x, y + fs * 0.04);
      ctx.restore();
    }
  }
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export const loadImage = (src) => new Promise((res, rej) => {
  const im = new Image();
  if (!/^(data|blob):/.test(src)) im.crossOrigin = "anonymous";
  im.onload = () => res(im);
  im.onerror = () => rej(new Error("Couldn't load the picture."));
  im.src = src;
});

// The render with labels and coverage drawn on it, at the render's own size.
export async function renderWithOverlay(renderUrl, design, opts) {
  return composeRender(await loadImage(renderUrl), design, opts);
}
// The picture (image or canvas) with everything switched on: "Just this property" (fade / blank outside the property
// line, or crop to it), coverage, outlines, pipes, labels, and the pipe legend in the clearest corner of what's left.
export function composeRender(im, design, opts = {}) {
  const data = design.data, base = design.base;
  const c = document.createElement("canvas");
  c.width = im.naturalWidth || im.width; c.height = im.naturalHeight || im.height;
  const ctx = c.getContext("2d");
  ctx.drawImage(im, 0, 0);
  const rect = { ox: 0, oy: 0, dw: c.width, dh: c.height };
  const view = propertyView(data, base, opts);
  if (view) shadeOutside(ctx, view, base, rect);
  const crop = view ? view.crop : null;
  drawOverlay(ctx, data, base, rect, { ...opts, pipeLegend: false, labelBounds: crop });
  const out = view ? cropCanvas(c, crop, base) : c;
  const pRows = opts.pipes && hasPipes(data) ? pipeLegend(data, base) : [];
  const hRows = headsOn(opts) && (hasHeads(data) || (data.pipes || []).some((p) => p.kind === "drip")) ? headCounts(data, base) : [];
  if (pRows.length || hRows.length) {
    drawPipeLegend(out.getContext("2d"), pRows, { ox: 0, oy: 0, dw: out.width, dh: out.height }, legendCorner(data, base, crop), hRows);
  }
  return out;
}

// ---------- the plan sheet ----------
// One landscape picture: the render (with labels and coverage) on the left; title, client, address, date, zone
// legend and the equipment table on the right, with the company's logo and colours from its quote template.
export async function composePlanSheet({ design, renderUrl, client, address, company, logoUrl, color = "#2563eb", opts, note = "AI picture for illustration. Exact layout is in the drawing." }) {
  const W = 2400, H = 1500, PAD = 56, SIDE = 760;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  // render, fitted into the left box
  const im = composeRender(await loadImage(renderUrl), design, opts || {});
  const boxW = W - SIDE - PAD * 2, boxH = H - PAD * 2;
  const s = Math.min(boxW / im.width, boxH / im.height);
  const dw = im.width * s, dh = im.height * s;
  const ox = PAD + (boxW - dw) / 2, oy = PAD + (boxH - dh) / 2;
  ctx.save(); roundRect(ctx, ox, oy, dw, dh, 18); ctx.clip(); ctx.drawImage(im, ox, oy, dw, dh); ctx.restore();
  // side panel
  const x0 = W - SIDE, xw = SIDE - PAD;
  ctx.fillStyle = "#f8fafc"; ctx.fillRect(x0 - 20, 0, SIDE + 20, H);
  ctx.fillStyle = color; ctx.fillRect(x0 - 20, 0, 10, H);
  let y = PAD;
  ctx.textBaseline = "top"; ctx.textAlign = "left";
  if (logoUrl) {
    try {
      const logo = await loadImage(logoUrl);
      const lh = 90, lw = Math.min(xw, (logo.naturalWidth / logo.naturalHeight) * lh);
      ctx.drawImage(logo, x0 + 10, y, lw, (lw / logo.naturalWidth) * logo.naturalHeight);
      y += lh + 22;
    } catch { /* no logo: use the name */ }
  }
  const text = (t, size, weight = 500, fill = "#0f172a", maxW = xw - 10) => {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, sans-serif`; ctx.fillStyle = fill;
    const words = String(t || "").split(" "); let line = "";
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x0 + 10, y); y += size * 1.25; line = w; } else line = test;
    }
    if (line) { ctx.fillText(line, x0 + 10, y); y += size * 1.25; }
  };
  if (!logoUrl && company) { text(company, 30, 800, color); y += 6; }
  text(design.name || "Sprinkler layout", 46, 800);
  y += 4;
  if (client) text(client, 30, 700, "#334155");
  if (address) text(address, 26, 500, "#475569");
  text(new Date().toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }), 24, 500, "#64748b");
  y += 22;
  // zone legend
  const zones = (design.data.zones || []).filter((z) => (design.data.heads || []).some((h) => h.zone === z.id) || (design.data.pipes || []).some((p) => p.zone === z.id));
  if (zones.length) {
    text("Zones", 26, 800, color);
    for (const z of zones) {
      ctx.fillStyle = z.color; roundRect(ctx, x0 + 12, y + 4, 26, 26, 6); ctx.fill();
      ctx.font = "600 26px system-ui, -apple-system, Segoe UI, sans-serif"; ctx.fillStyle = "#0f172a"; ctx.fillText(z.name, x0 + 52, y + 2);
      y += 38;
    }
    y += 14;
  }
  // outlines shown on the picture ("Areas" switched on)
  const shownKinds = opts && opts.dry ? outlineLegend(design.data) : [];
  if (shownKinds.length) {
    text("Also shown", 26, 800, color);
    ctx.font = "500 23px system-ui, -apple-system, Segoe UI, sans-serif"; ctx.fillStyle = "#334155";
    ctx.fillText(shownKinds.join(" · "), x0 + 12, y + 2);
    y += 46;
  }
  // table
  text("Parts and equipment", 26, 800, color);
  y += 4;
  const rows = summaryRows(design);
  ctx.font = "500 23px system-ui, -apple-system, Segoe UI, sans-serif";
  for (const [label, value] of rows) {
    if (y > H - PAD - 60) { text("…", 23, 600, "#64748b"); break; }
    const sub = label.startsWith("  ");
    ctx.strokeStyle = "#e2e8f0"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x0 + 10, y - 6); ctx.lineTo(W - PAD, y - 6); ctx.stroke();
    ctx.font = `${sub ? 500 : 700} 23px system-ui, -apple-system, Segoe UI, sans-serif`; ctx.fillStyle = sub ? "#475569" : "#0f172a";
    ctx.fillText(label.trim(), x0 + (sub ? 34 : 10), y);
    ctx.font = "500 23px system-ui, -apple-system, Segoe UI, sans-serif"; ctx.fillStyle = "#0f172a"; ctx.textAlign = "right";
    let v = String(value);
    while (ctx.measureText(v).width > xw * 0.6 && v.length > 4) v = v.slice(0, -2);
    if (v !== String(value)) v = `${v.trimEnd()}…`;
    ctx.fillText(v, W - PAD, y); ctx.textAlign = "left";
    y += 36;
  }
  ctx.font = "500 18px system-ui, -apple-system, Segoe UI, sans-serif"; ctx.fillStyle = "#94a3b8";
  if (note) ctx.fillText(note, x0 + 10, H - PAD - 22);
  if (design.base && design.base.attribution) ctx.fillText(design.base.attribution, x0 + 10, H - PAD + 2);
  return c;
}

// ---------- files ----------
export const toBlob = (canvas, type = "image/jpeg", q = 0.9) => new Promise((res) => canvas.toBlob(res, type, q));

// A one-page PDF (US Letter, landscape when the picture is) with the JPEG on it. No library needed.
export async function pdfFromCanvas(canvas) {
  return pdfFromCanvases([canvas]);
}
// Several pages, one picture each (US Letter, each page landscape when its picture is).
export async function pdfFromCanvases(canvases) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let len = 0;
  const push = (b) => { const u = typeof b === "string" ? enc.encode(b) : b; parts.push(u); len += u.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push("\nendobj\n"); };
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = canvases.length;
  const pageIds = canvases.map((_, i) => 3 + i * 3);
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${n} >>`);
  for (let i = 0; i < n; i++) {
    const canvas = canvases[i];
    const jpg = new Uint8Array(await (await toBlob(canvas, "image/jpeg", 0.92)).arrayBuffer());
    const land = canvas.width >= canvas.height;
    const PW = land ? 792 : 612, PH = land ? 612 : 792, M = 24;
    const sc = Math.min((PW - M * 2) / canvas.width, (PH - M * 2) / canvas.height);
    const iw = canvas.width * sc, ih = canvas.height * sc, ix = (PW - iw) / 2, iy = (PH - ih) / 2;
    const content = `q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${ix.toFixed(2)} ${iy.toFixed(2)} cm /Im0 Do Q`;
    const id = pageIds[i];
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    obj(id + 1, [`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, "\nendstream"]);
    obj(id + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  const total = 3 + n * 3;
  const xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n${Array.from({ length: total - 1 }, (_, i) => `${String(offsets[i + 1]).padStart(10, "0")} 00000 n \n`).join("")}`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

// Save to the phone (share sheet on iPhone, which has "Save Image") or download on a computer.
export async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: name }); return "shared"; } catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return "downloaded";
}
export const fileName = (design, what, ext) => `${(design.name || "design").replace(/[^\w-]+/g, "-")}-${what}.${ext}`;

// "Save to client": the picture becomes the design's client picture (thumbnail on the client's Designs list and the
// top of the shared link), and a copy goes in the job site's photos. Returns the new sheet_path.
export async function saveToClient(account, design, blob) {
  const company = account.company.id;
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `${company}/designs/${design.id}/sheet-${stamp}.jpg`;
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg" });
  if (up.error) throw new Error(up.error.message || "Couldn't upload the picture.");
  const { error } = await supabase.from("designs").update({ sheet_path: path }).eq("id", design.id);
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw new Error(/sheet_path|schema cache/.test(error.message) ? "Run database update 059 first (Settings → Setup & updates)." : error.message);
  }
  if (design.sheet_path && design.sheet_path !== path) await supabase.storage.from(BUCKET).remove([design.sheet_path]);
  let photo = false;
  if (design.property_id) {
    const copy = `${company}/${design.property_id}/design-${stamp}.jpg`;
    const c2 = await supabase.storage.from(BUCKET).upload(copy, blob, { contentType: "image/jpeg" });
    if (!c2.error) {
      const { data: prop } = await supabase.from("properties").select("photos").eq("id", design.property_id).maybeSingle();
      if (prop) { await supabase.from("properties").update({ photos: [...(prop.photos || []), copy] }).eq("id", design.property_id); photo = true; }
    }
  }
  return { path, photo };
}
