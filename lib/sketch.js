// Start a design from a pencil drawing: turn the AI's reading of a drawing into studio items.
// The AI (design-render "read_sketch") lists each object with an outline (0–1000 across and down), a best guess,
// 3 other guesses and any writing on the drawing. The designer confirms each one, then each becomes a studio shape.
import { STUDIOS, toolOf, ftNum } from "@/lib/studios";
import { shrinkPhoto } from "@/lib/designs";

// what the AI can call things, with the name shown on the buttons
export const NAMES = {
  patio: "Patio / interlock", walkway: "Walkway / path", steps: "Steps", ramp: "Wheelchair ramp", "driveway border": "Driveway border",
  railing: "Railing", "garden bed": "Garden bed", mulch: "Mulch / river rock", lawn: "Lawn (keep)", sod: "New sod", edging: "Edging", tree: "Tree / shrub",
  light: "Light", "retaining wall": "Retaining wall", "garden wall": "Garden wall", "fire pit": "Fire pit", pergola: "Pergola",
  "outdoor kitchen": "Outdoor kitchen", "hot tub": "Hot tub", pool: "Pool", deck: "Deck", fence: "Fence", gate: "Gate", shed: "Shed",
  house: "House (keep)", garage: "Garage (keep)", driveway: "Driveway (keep)", other: "Something else",
};
export const ALL_NAMES = Object.keys(NAMES).filter((k) => k !== "other");
// which studio tool each name becomes; anything else is a named item the AI is told about
const TOOLS = {
  landscape: { patio: "patio", walkway: "walkway", steps: "steps", ramp: "ramp", "driveway border": "border", railing: "railing", "garden bed": "garden", mulch: "mulch", sod: "sod",
    edging: "edging", tree: "tree", light: "light", "retaining wall": "retwall", "garden wall": "wall", "fire pit": "firepit", pergola: "pergola", "outdoor kitchen": "kitchen", "hot tub": "hottub" },
  fencedeck: { fence: "fence", gate: "gate", deck: "deck", steps: "stairs", railing: "railing", pergola: "pergola", light: "decklight" },
  christmas: { light: "pathway", tree: "wrap" },
};
const KEEP = new Set(["house", "garage", "driveway", "lawn", "shed"]);
export const toolForName = (kind, name) => (TOOLS[kind] || {})[name] || null;

// the quick question after something is named: only the details that change how it looks
const FOLLOW = {
  patio: ["paver", "colour"], walkway: ["paver", "colour"], border: ["colour"], ramp: ["paver", "colour"], steps: ["material"], stairs: [],
  retwall: ["height", "block", "colour"], wall: ["height", "material"], hottub: ["shape", "size"], deck: ["material", "colour"], fence: ["style", "height"],
  firepit: ["shape"], kitchen: ["style"], pergola: ["material"],
};
export function followUps(kind, tool) {
  const t = toolOf(kind, tool);
  if (!t) return [];
  return (FOLLOW[tool] || []).map((k) => (t.styles || []).find((o) => o.key === k)).filter(Boolean);
}

const clampN = (v) => Math.max(0, Math.min(1000, Number(v) || 0));
// the AI's reply → { readable, problem, yard, objects }
export function parseSketch(text, w, h) {
  let j = null;
  try { j = JSON.parse(String(text || "").replace(/^```(json)?|```$/gm, "").trim()); } catch { /* below */ }
  if (!j || typeof j !== "object") return { readable: false, problem: "The AI's answer didn't make sense. Try again.", yard: "", objects: [] };
  const objects = (Array.isArray(j.objects) ? j.objects : []).map((o, i) => {
    const pts = (Array.isArray(o.points) ? o.points : []).map((p) => [clampN(p.x) / 1000 * w, clampN(p.y) / 1000 * h]);
    const guess = NAMES[o.guess] ? o.guess : "other";
    const others = [...new Set((Array.isArray(o.others) ? o.others : []).filter((x) => NAMES[x] && x !== guess && x !== "other"))].slice(0, 3);
    for (const fill of ["patio", "garden bed", "walkway", "tree", "retaining wall"]) if (others.length < 3 && fill !== guess && !others.includes(fill)) others.push(fill);
    const form = ["area", "line", "point"].includes(o.form) ? o.form : pts.length === 1 ? "point" : pts.length === 2 ? "line" : "area";
    return { id: `o${i}`, guess, others, name: String(o.name || NAMES[guess] || "Item").slice(0, 60), form, pts, text: String(o.text || "").slice(0, 80), size: String(o.size || "").slice(0, 40), material: String(o.material || "").slice(0, 40), sure: o.sure !== false };
  }).filter((o) => o.pts.length >= 1);
  const readable = j.readable !== false && objects.length > 0;
  return { readable, problem: readable ? "" : String(j.problem || "I couldn't find anything drawn on it.").slice(0, 200), yard: j.yard === "front" || j.yard === "back" ? j.yard : "", objects };
}

// what to call it on the buttons ("Hot tub")
export const nameOf = (k) => NAMES[k] || k;
// "Something else" typed in: match it to a name if it's close, otherwise keep their words
export function matchTyped(text) {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return null;
  const hit = ALL_NAMES.find((k) => t === k || t === NAMES[k].toLowerCase() || NAMES[k].toLowerCase().split(/[ /()]+/).filter(Boolean).includes(t) || t.includes(k));
  return hit || null;
}

const centre = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
// sizes written on the drawing: "12x16" (sq ft), "40 ft" (length), "3 ft high" (wall height)
export function readSize(text) {
  const s = String(text || "").toLowerCase().replace(/[′’']/g, " ft ").replace(/[″"]/g, " in ");
  const out = {};
  const box = s.match(/(\d+(?:\.\d+)?)\s*(?:ft)?\s*[x×by]+\s*(\d+(?:\.\d+)?)/);
  if (box) out.sqft = Math.round(Number(box[1]) * Number(box[2]));
  const high = s.match(/(\d+(?:\.\d+)?)\s*ft\s*(?:high|tall|h\b)/);
  if (high) out.height = Number(high[1]);
  const long = !box && s.match(/(\d+(?:\.\d+)?)\s*(?:ft|feet|lf)\b(?!\s*(?:high|tall))/);
  if (long && !high) out.ft = Number(long[1]);
  const sq = s.match(/(\d+(?:\.\d+)?)\s*(?:sq\.?\s*ft|sf|square)/);
  if (sq) out.sqft = Number(sq[1]);
  return out;
}
// a written material that matches one of the item's choices ("flagstone" → Natural stone look)
const ALIASES = { flagstone: "natural stone", interlock: "paver", pavers: "paver", armourstone: "armour stone", "armor stone": "armour stone", composite: "composite", cedar: "cedar", allan: "allan block", unilock: "unilock", permacon: "permacon" };
export function readStyle(kind, tool, words) {
  const t = toolOf(kind, tool);
  const w = ` ${String(words || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()} `;
  if (!t || !w.trim()) return {};
  const style = {};
  const terms = [w, ...Object.entries(ALIASES).filter(([k]) => w.includes(` ${k}`)).map(([, v]) => ` ${v} `)];
  for (const o of t.styles || []) {
    const hit = o.options.find((v) => {
      const lv = v.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
      if (lv.length < 4 || /^(on|off|none|yes|no|\d+.*)$/.test(lv)) return false; // too short to read off a drawing
      const core = lv.replace(/ (look|colours|blend|style blocks)$/, "");
      return terms.some((x) => x.includes(` ${lv} `) || x.includes(` ${core} `));
    });
    if (hit) style[o.key] = hit;
  }
  return style;
}

// the details already known from the writing on the drawing (material, colour, wall height)
export function writtenStyle(kind, tool, obj) {
  const t = toolOf(kind, tool);
  if (!t) return {};
  const style = readStyle(kind, tool, `${obj.material} ${obj.text}`);
  const hgt = readSize(`${obj.size} ${obj.text}`).height;
  const o = hgt && (t.styles || []).find((x) => x.key === "height");
  const v = o && o.options.find((x) => ftNum(x) === hgt);
  if (v) style.height = v;
  return style;
}
// one confirmed object → a studio shape. answer: { name, typed?, style, ai, ignore }
export function toShape(kind, obj, answer, id) {
  if (!answer || answer.ignore) return null;
  const tool = answer.name ? toolForName(kind, answer.name) : null;
  const t = tool ? toolOf(kind, tool) : null;
  const written = readSize(`${obj.size} ${obj.text}`);
  const size = {};
  if (written.sqft) size.sqft = written.sqft;
  if (written.ft) size.ft = written.ft;
  const note = [obj.text && obj.text.toLowerCase() !== (answer.typed || nameOf(answer.name)).toLowerCase() ? `Written on the drawing: ${obj.text}` : "", obj.size && !obj.text.includes(obj.size) ? `size ${obj.size}` : "", obj.material ? obj.material : ""].filter(Boolean).join(", ");
  let pts = obj.pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
  const form = t ? (t.shape === "steps" ? "area" : t.shape) : obj.form;
  if (form === "point") pts = [centre(pts)];
  else if (form === "area" && pts.length < 3) {
    // a line or a dot named as an area: a small box around it
    const [cx, cy] = centre(pts), r = pts.length === 2 ? Math.max(12, Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) / 2) : 24;
    pts = [[cx - r, cy - r / 2], [cx + r, cy - r / 2], [cx + r, cy + r / 2], [cx - r, cy + r / 2]];
  } else if (form === "line" && pts.length < 2) pts = [[pts[0][0] - 30, pts[0][1]], [pts[0][0] + 30, pts[0][1]]];
  const style = { ...(t ? readStyle(kind, tool, `${obj.material} ${obj.text}`) : {}), ...(answer.style || {}) };
  if (t && written.height) { const o = (t.styles || []).find((x) => x.key === "height"); const v = o && o.options.find((x) => ftNum(x) === written.height); if (v) style.height = v; }
  const shape = { id, tool: tool || "item", pts, style, note: note.slice(0, 200), fromDrawing: obj.id };
  if (Object.keys(size).length) shape.size = size;
  if (answer.ai && !(answer.style && Object.keys(answer.style).length)) shape.aiPick = true;
  if (!tool) { shape.name = answer.typed || nameOf(answer.name).replace(/ \(keep\)$/, ""); shape.form = form; shape.keep = KEEP.has(answer.name); }
  return shape;
}

export const isStudioKind = (k) => !!(STUDIOS[k] && STUDIOS[k].tools);

// ---------- pages: photos, or PDF pages drawn to pictures ----------
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
async function pdfCanvases(file, max = 1600, maxPages = 6) {
  const lib = await import(/* webpackIgnore: true */ PDFJS);
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = [];
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, max / Math.max(v1.width, v1.height)) });
    const c = document.createElement("canvas");
    c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport }).promise;
    out.push(c);
  }
  return out;
}
const toBlob = (c) => new Promise((res) => c.toBlob(res, "image/jpeg", 0.86));
// a picked file → one or more pages { id, url, blob, w, h }
export async function filePages(file) {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  let canvases;
  if (isPdf) {
    try { canvases = await pdfCanvases(file); } catch (e) { console.error("pdf", e); throw new Error("Couldn't open that PDF. Take a photo of the drawing instead."); }
  } else canvases = [(await shrinkPhoto(file, 1600)).canvas];
  const out = [];
  for (const c of canvases) {
    const blob = await toBlob(c);
    out.push({ id: Math.random().toString(36).slice(2, 9), url: c.toDataURL("image/jpeg", 0.86), blob, w: c.width, h: c.height });
  }
  return out;
}
