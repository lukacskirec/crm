// Sprinkler layouts: data helpers shared by the editor, the client page and quotes.
// Everything is drawn in the base image's own pixels (base.w × base.h).
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { setupMsg } from "@/lib/dbUpdates";
import { countTees } from "@/lib/designGeo";
import { headLines, dryLines, lawnLines, bedLines, fenceLines } from "@/lib/designAccuracy";
import { dripParts, dripPromptLines } from "@/lib/drip";
import { headGroups, partGroups, pipeGroups, priceOf, equipmentPromptLine } from "@/lib/equipment";
import { studioOf, studioQuoteItems } from "@/lib/studios";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const BUCKET = "property-photos";

export const HEAD_TYPES = {
  spray: { label: "Spray head", plural: "Spray heads", ft: 12, share: 0.06 },
  rotor: { label: "Rotor head", plural: "Rotor heads", ft: 30, share: 0.14 },
  drip: { label: "Drip emitter", plural: "Drip emitters", ft: 2, share: 0.015 },
};
export const PART_TYPES = {
  valve: { label: "Zone valve", plural: "Zone valves" },
  valvebox: { label: "Valve box", plural: "Valve boxes" }, // holds `valves` zone valves (default 1)
  controller: { label: "Controller (timer)", plural: "Controllers (timers)" },
  backflow: { label: "Backflow preventer", plural: "Backflow preventers" },
  water: { label: "Water source", plural: "Water sources" }, // the tap / tie-in point
};
// pipes are a main line (from the water source to the valves, always under pressure) or a lateral (valve → heads)
// …or a drip line: a hose with tiny holes that drips into garden beds (its own settings: see lib/drip.js)
export const PIPE_KINDS = { main: { label: "Main line", short: "Main" }, lateral: { label: "Lateral", short: "Lateral" }, drip: { label: "Drip line", short: "Drip" } };
export const pipeKind = (p) => (p && p.kind === "main" ? "main" : p && p.kind === "drip" ? "drip" : "lateral");
export const ZONE_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4", "#ef4444", "#84cc16", "#f97316", "#14b8a6"];

export const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));

export function blankData() {
  return { zones: [{ id: uid(), name: "Zone 1", color: ZONE_COLORS[0] }], heads: [], parts: [], pipes: [] };
}

// ---------- satellite base (Mapbox Static Images, 1280×1280 at @2x) ----------
// Feet per image pixel at a given latitude and zoom (Mapbox: 512 px world at zoom 0, @2x doubles pixels).
export function ftPerPx(lat, zoom) {
  const mPerCssPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * Math.pow(2, zoom));
  return (mPerCssPx / 2) * 3.28084;
}
export function satelliteBase(lng, lat, zoom = 19.5) {
  return { source: "satellite", lng, lat, zoom, w: 1280, h: 1280, ftPerPx: ftPerPx(lat, zoom) };
}
export function satelliteUrl(b) {
  return `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/${b.lng.toFixed(6)},${b.lat.toFixed(6)},${b.zoom},0/640x640@2x?access_token=${TOKEN}`;
}
export const hasMapbox = () => !!TOKEN;

export async function geocodeAddress(address) {
  if (!TOKEN || !address) return null;
  try {
    const r = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(address)}.json?access_token=${TOKEN}&limit=1&country=ca,us&types=address`);
    const j = await r.json();
    const f = j.features && j.features[0];
    return f ? { lng: f.center[0], lat: f.center[1] } : null;
  } catch {
    return null;
  }
}

// ---------- sizes ----------
export function defaultRadius(type, base) {
  const t = HEAD_TYPES[type];
  if (base && base.ftPerPx) return t.ft / base.ftPerPx;
  return Math.max(base ? base.w : 1000, base ? base.h : 1000) * t.share;
}
export const pxToFt = (px, base) => (base && base.ftPerPx ? px * base.ftPerPx : null);

// Pie-slice outline for a head's spray: arc degrees wide, centred on rot (0 = up, clockwise).
export function sprayPath(h) {
  const r = h.r;
  if (h.arc >= 360) return `M ${h.x - r} ${h.y} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`;
  const toXY = (deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [h.x + r * Math.cos(a), h.y + r * Math.sin(a)];
  };
  const start = h.rot - h.arc / 2;
  const end = h.rot + h.arc / 2;
  const [sx, sy] = toXY(start);
  const [ex, ey] = toXY(end);
  const large = h.arc > 180 ? 1 : 0;
  return `M ${h.x} ${h.y} L ${sx} ${sy} A ${r} ${r} 0 ${large} 1 ${ex} ${ey} Z`;
}

export const pipeLength = (pts) => pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

// ---------- counts ----------
export function countDesign(data, base) {
  const d = data || blankData();
  const zoneName = Object.fromEntries((d.zones || []).map((z) => [z.id, z.name]));
  const byType = { spray: 0, rotor: 0, drip: 0 };
  const byZone = {};
  for (const h of d.heads || []) {
    byType[h.type] = (byType[h.type] || 0) + 1;
    const z = zoneName[h.zone] || "No zone";
    byZone[z] = byZone[z] || { spray: 0, rotor: 0, drip: 0 };
    byZone[z][h.type] += 1;
  }
  const parts = { valve: 0, valvebox: 0, controller: 0, backflow: 0, water: 0 };
  let boxValves = 0; // zone valves sitting in valve boxes
  for (const p of d.parts || []) {
    parts[p.type] = (parts[p.type] || 0) + 1;
    if (p.type === "valvebox") boxValves += Math.max(1, Math.round(Number(p.valves) || 1));
  }
  const px = { main: 0, lateral: 0, drip: 0 };
  for (const p of d.pipes || []) px[pipeKind(p)] += pipeLength(p.pts || []);
  const toFt = (v) => (base && base.ftPerPx ? Math.round(v * base.ftPerPx) : null);
  return {
    byType, byZone, parts, boxValves, valvesTotal: parts.valve + boxValves,
    pipeFt: toFt(px.main + px.lateral), mainFt: toFt(px.main), lateralFt: toFt(px.lateral), dripFt: toFt(px.drip),
    drip: dripParts(d, base),
    heads: (d.heads || []).length,
    tees: countTees(d),
  };
}

// Counts → quote line items. Prices come from the price book's irrigation service where a line matches
// (pass `priceBook` = that service), otherwise they're left blank to fill in. Everything stays editable.
export function quoteItemsFromDesign(design, priceBook = null, cat = null) {
  // drawing studio designs (landscaping, fence & deck, Christmas): one line per drawn item, with its size
  if (studioOf(design) !== "sprinkler") return studioQuoteItems(design, priceFor(priceBook), uid);
  const data = design.data || {};
  const c = countDesign(data, design.base);
  const items = [];
  const price = priceFor(priceBook);
  const off = new Set((data.sheetLines && data.sheetLines.off) || []); // lines ticked off on the plan sheet
  // row: the plan sheet line this belongs to · own: a price from My equipment (wins over the price book)
  const add = (description, qty, unit = "each", details = "", row = "", own = null, book = description) => {
    if (!(qty > 0) || (row && off.has(row))) return;
    items.push({ id: uid(), service: "irrigation", description, details, qty, unit, price: own != null ? own : price(book) });
  };
  const eq = data.equipment || {};
  const join = (...bits) => bits.filter(Boolean).join(" · ");
  // heads: one line per brand and model (prices from My equipment)
  for (const t of Object.keys(HEAD_TYPES)) {
    const gs = headGroups(data).filter((g) => g.type === t);
    if (!gs.some((g) => g.brand || g.model) || gs.every((g) => !g.name)) { add(HEAD_TYPES[t].plural, c.byType[t], "each", eq[t] || "", HEAD_TYPES[t].plural); continue; }
    for (const g of gs) {
      add(g.name ? `${HEAD_TYPES[t].plural} – ${g.name}` : HEAD_TYPES[t].plural, g.count, "each", g.nozzles.length ? `${g.nozzles.join(", ")} nozzle${g.nozzles.length > 1 ? "s" : ""}` : "",
        HEAD_TYPES[t].plural, g.brand ? priceOf(cat, t, g.brand, g.model) : null, HEAD_TYPES[t].plural);
    }
  }
  const partLines = (type, desc, total, row, extraDetails = "") => {
    const gs = partGroups(data, type);
    if (!gs.some((g) => g.text)) { add(desc, total, "each", join(eq[type], extraDetails), row); return; }
    for (const g of gs) add(desc, g.count, "each", join(g.text, extraDetails), row, g.brand ? priceOf(cat, type, g.brand, g.model) : null);
  };
  // zone valves: placed ones by model; the ones counted in valve boxes go on one line (the box's valve model, if set)
  {
    const inBoxes = c.boxValves ? `${c.boxValves} in ${c.parts.valvebox} valve box${c.parts.valvebox === 1 ? "" : "es"}` : "";
    const gs = partGroups(data, "valve");
    if (!gs.some((g) => g.text)) add(PART_TYPES.valve.plural, c.valvesTotal, "each", join(eq.valve, inBoxes), "Zone valves");
    else {
      for (const g of gs) add(PART_TYPES.valve.plural, g.count, "each", g.text, "Zone valves", g.brand ? priceOf(cat, "valve", g.brand, g.model) : null);
      if (c.boxValves) add(PART_TYPES.valve.plural, c.boxValves, "each", join(eq.valve, inBoxes), "Zone valves");
    }
  }
  partLines("valvebox", PART_TYPES.valvebox.plural, c.parts.valvebox, c.parts.valvebox === 1 ? "Valve box" : "Valve boxes");
  partLines("controller", "Controller (timer)", c.parts.controller, "Controller (timer)");
  partLines("backflow", PART_TYPES.backflow.label, c.parts.backflow, "Backflow");
  add("Water source tie-in", c.parts.water, "each", "", "Water source");
  add("Tees / fittings", c.tees, "each", "Where laterals branch off a line, and heads set right on a line", "Tees / fittings");
  // pipe, by size
  const ft = (px) => (design.base && design.base.ftPerPx ? Math.round(px * design.base.ftPerPx) : null);
  for (const [kind, desc, row, old] of [["main", "Main line pipe", "Main line", eq.mainSize], ["lateral", "Lateral pipe", "Lateral pipe", eq.lateralSize]]) {
    const gs = pipeGroups(data).filter((g) => g.kind === kind);
    if (gs.length <= 1) { const tot = kind === "main" ? c.mainFt : c.lateralFt; if (tot) add(desc, tot, "ft", (gs[0] && gs[0].size) || old || "", row); continue; }
    for (const g of gs) if (ft(g.px)) add(g.size ? `${desc} (${g.size})` : desc, ft(g.px), "ft", "", row, null, desc);
  }
  // drip lines: footage by tubing size, and per drip zone a pressure regulator and filter; end caps, connectors, stakes
  if (c.drip.lines) {
    const dripBrand = [...new Set((data.pipes || []).filter((p) => p.kind === "drip" && p.eq && p.eq.brand).map((p) => [p.eq.brand, p.eq.model].filter(Boolean).join(" ")))].join(", ");
    const one = (data.pipes || []).find((p) => p.kind === "drip" && p.eq && p.eq.brand);
    const dripPrice = one ? priceOf(cat, "dripline", one.eq.brand, one.eq.model || "") : null;
    for (const [size, f] of Object.entries(c.drip.bySize)) if (f) add(`Drip line (${size}" tubing)`, Math.round(f), "ft", dripBrand || eq.drip || "", "Drip line", dripPrice, "Drip line");
    if (c.drip.ft == null) add("Drip line", c.drip.lines, "each", "Length not measured on a photo: set the feet", "Drip line");
    add("Drip pressure regulator", c.drip.regulators, "each", "One per drip zone", "Drip regulators + filters");
    add("Drip filter", c.drip.filters, "each", "One per drip zone", "Drip regulators + filters");
    add("Drip end caps", c.drip.endCaps, "each", "", "Drip line");
    add("Drip connectors / fittings", c.drip.connectors, "each", "Where each drip line starts", "Drip line");
    add("Drip line stakes", c.drip.stakes, "each", "About one every 3 ft", "Drip line");
  }
  if (c.pipeFt == null && (data.pipes || []).length) add("Pipe", 1, "each", "Length not measured on a photo: set the feet");
  // your own lines from the plan sheet
  for (const x of (data.sheetLines && data.sheetLines.extra) || []) if (x && x.label) add(x.label, 1, "each", x.value || "", "", null, x.label);
  return items;
}

// The price book's irrigation service → "what does this line cost?" by name (add-ons, picks and per-unit items).
function priceFor(svc) {
  if (!svc) return () => "";
  const book = [];
  for (const it of svc.items || []) {
    if (it.type === "per" || it.type === "fixed") book.push([it.unit || it.label, it.price]);
    for (const o of it.options || []) book.push([o.label, o.price]);
  }
  for (const a of svc.addons || []) book.push([a.label, a.price]);
  const norm = (t) => String(t || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z ]/g, " ").replace(/\b(heads?|pipes?|preventers?|feet|ft)\b/g, "").replace(/(x|ch|sh)es\b/g, "$1").replace(/([^s])s\b/g, "$1").replace(/\s+/g, " ").trim();
  return (description) => {
    const want = norm(description);
    if (!want) return "";
    // same name only ("Valve box" = "Valve boxes"): a looser match would price a backflow preventer as a backflow test
    const hit = book.find(([label]) => norm(label) === want);
    return hit && Number(hit[1]) > 0 ? Number(hit[1]) : "";
  };
}

// ---------- storage (Supabase when signed in, this phone otherwise) ----------
const isCloud = (account) => account && account.mode === "cloud";

export async function listDesigns(account, customerId) {
  if (!isCloud(account)) return localList("designs").filter((d) => d.customer_id === customerId).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  let { data, error } = await supabase.from("designs").select("id, name, base, data, customer_id, property_id, updated_at, sheet_path, share_token, chosen_render_id, quote_id").eq("customer_id", customerId).order("updated_at", { ascending: false });
  // before 059 (sheet_path) / 058 (share_token): list without them
  if (error && /sheet_path|share_token|schema cache/.test(error.message || "")) ({ data, error } = await supabase.from("designs").select("id, name, base, data, property_id, updated_at").eq("customer_id", customerId).order("updated_at", { ascending: false }));
  if (error) return { error: /designs|does not exist|schema cache/.test(error.message) ? setupMsg("015") : error.message };
  return data || [];
}

// Every design in the company for the Design Studio page, newest first, with the client, the job site
// and whether it has an AI render.
export async function listAllDesigns(account) {
  if (!isCloud(account)) {
    const cs = Object.fromEntries(localList("customers").map((c) => [c.id, c]));
    const ps = Object.fromEntries(localList("properties").map((p) => [p.id, p]));
    return localList("designs").map((d) => ({ ...d, customer: cs[d.customer_id] || null, property: ps[d.property_id] || null, renders: 0 }))
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  }
  const cols = "id, name, base, data, customer_id, property_id, updated_at, share_token, shared_at, client_opened_at, quote_id, chosen_render_id";
  const rel = "customer:customers(id, name, address), property:properties(id, label, address), design_renders(count)";
  let { data, error } = await supabase.from("designs").select(`${cols}, sheet_path, ${rel}`).order("updated_at", { ascending: false });
  if (error) ({ data, error } = await supabase.from("designs").select(`${cols}, ${rel}`).order("updated_at", { ascending: false })); // before 059
  if (error) {
    // 058 not run yet (or the render count can't be read): list without the sharing and render details
    ({ data, error } = await supabase.from("designs").select("id, name, base, data, customer_id, property_id, updated_at, customer:customers(id, name, address), property:properties(id, label, address)").order("updated_at", { ascending: false }));
  }
  if (error) return { error: /designs|does not exist|schema cache/.test(error.message) ? setupMsg("015") : error.message };
  return (data || []).map((d) => ({ ...d, renders: d.design_renders && d.design_renders[0] ? d.design_renders[0].count || 0 : 0 }));
}

export async function getDesign(account, id) {
  if (!isCloud(account)) return localList("designs").find((d) => d.id === id) || null;
  const { data } = await supabase.from("designs").select("*").eq("id", id).maybeSingle();
  return data || null;
}

export async function createDesign(account, row) {
  const now = new Date().toISOString();
  if (!isCloud(account)) return localInsert("designs", { ...row, created_at: now, updated_at: now });
  const { data, error } = await supabase.from("designs")
    .insert({ ...row, company_id: account.company.id, created_by: account.user.id }).select().single();
  if (error) throw new Error(/designs|does not exist|schema cache/.test(error.message) ? setupMsg("015") : error.message);
  return data;
}

export async function saveDesign(account, id, patch) {
  const row = { ...patch, updated_at: new Date().toISOString() };
  if (!isCloud(account)) { localUpdate("designs", id, row); return null; }
  const { error } = await supabase.from("designs").update(row).eq("id", id);
  return error ? error.message : null;
}

// Deletes the design, its AI renders and saved client picture (files too). Its share link stops working with it.
export async function deleteDesign(account, design) {
  if (!isCloud(account)) { localDelete("designs", design.id); return null; }
  const { data: renders } = await supabase.from("design_renders").select("path").eq("design_id", design.id);
  const { error } = await supabase.from("designs").delete().eq("id", design.id);
  if (error) return error.message;
  const files = [design.base && design.base.path, design.base && design.base.clean && design.base.clean.path, design.sheet_path, ...(renders || []).map((r) => r.path)].filter(Boolean);
  if (files.length) await supabase.storage.from(BUCKET).remove(files);
  return null;
}

// A copy of the drawing on the same picture (its own copy of the photo), not shared, no renders.
export async function duplicateDesign(account, design) {
  const now = new Date().toISOString();
  let base = design.base;
  if (isCloud(account) && base && base.path) {
    const to = `${account.company.id}/designs/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase.storage.from(BUCKET).copy(base.path, to);
    if (error) throw new Error(error.message || "Couldn't copy the picture.");
    base = { ...base, path: to };
    if (base.clean && base.clean.path) {
      const to2 = `${account.company.id}/designs/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-clean.jpg`;
      const { error: e2 } = await supabase.storage.from(BUCKET).copy(base.clean.path, to2);
      base = e2 ? { ...base, clean: null, useClean: false } : { ...base, clean: { ...base.clean, path: to2 } };
    }
  }
  const row = { customer_id: design.customer_id, property_id: design.property_id || null, name: `${design.name || "Sprinkler layout"} (copy)`, base, data: design.data };
  if (!isCloud(account)) return localInsert("designs", { ...row, created_at: now, updated_at: now });
  const { data, error } = await supabase.from("designs").insert({ ...row, company_id: account.company.id, created_by: account.user.id }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

// Photo → smaller JPEG (max 2000 px; 1400 px when kept on this phone)
// Read a chosen photo at no more than `max` pixels. Big phone photos (24–48 MP) can fail to load at full size on
// iPhone, so this asks the browser to shrink while decoding, and falls back to an <img> if that doesn't work.
const HEIC = /\.(heic|heif)$/i;
function decodeError(file) {
  const heic = HEIC.test(file.name || "") || /heic|heif/i.test(file.type || "");
  return new Error(heic
    ? "This browser can't read iPhone HEIC photos. Try again from your iPhone, or pick a JPG or PNG (on iPhone: Settings → Camera → Formats → Most Compatible)."
    : "Couldn't read that photo. Try another one, or take a new photo.");
}
async function bitmapOf(file, max) {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const probe = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(probe.width, probe.height));
    if (k >= 1) return probe;
    const w = Math.round(probe.width * k), h = Math.round(probe.height * k);
    probe.close && probe.close();
    try { return await createImageBitmap(file, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" }); } catch { /* resize not supported */ }
    return await createImageBitmap(file);
  } catch { return null; }
}
function imageOf(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(decodeError(file)); };
    img.src = url;
  });
}
async function shrink(file, max) {
  if (file && file.type && !/^image\//.test(file.type) && !HEIC.test(file.name || "")) throw new Error("That file isn't a photo. Pick a JPG, PNG or HEIC photo.");
  const src = (await bitmapOf(file, max)) || (await imageOf(file));
  const W = src.width || src.naturalWidth, H = src.height || src.naturalHeight;
  if (!W || !H) throw decodeError(file);
  const scale = Math.min(1, max / Math.max(W, H));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(W * scale));
  canvas.height = Math.max(1, Math.round(H * scale));
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Your phone ran out of memory for that photo. Close some apps and try again.");
  g.drawImage(src, 0, 0, canvas.width, canvas.height);
  if (src.close) src.close();
  return { canvas, w: canvas.width, h: canvas.height };
}

export async function photoBase(account, file) {
  if (!isCloud(account)) {
    const { canvas, w, h } = await shrink(file, 1400);
    return { source: "photo", dataUrl: canvas.toDataURL("image/jpeg", 0.8), w, h };
  }
  const { canvas, w, h } = await shrink(file, 2000);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new Error("Couldn't prepare that photo. Try again, or pick a smaller photo.");
  const path = `${account.company.id}/designs/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(/network|fetch/i.test(error.message || "") ? "The photo didn't upload. Check your connection and try again." : `The photo didn't upload: ${error.message}`);
  return { source: "photo", path, w, h };
}

// The picture a design is drawn on: the clean base picture when there is one and it's switched on
// (base.clean, base.useClean), otherwise the photo / satellite. original: always the photo.
export const usesClean = (base) => !!(base && base.clean && base.clean.path && base.useClean !== false);
export async function baseImageUrl(base, { original = false } = {}) {
  if (!base) return null;
  if (!original && usesClean(base)) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(base.clean.path, 60 * 60);
    if (data && data.signedUrl) return data.signedUrl;
  }
  if (base.source === "satellite") return satelliteUrl(base);
  if (base.dataUrl) return base.dataUrl;
  if (base.path) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(base.path, 60 * 60);
    return data ? data.signedUrl : null;
  }
  return null;
}

// ---------- AI render ----------
// What the AI is asked for. Image 1 = the real aerial photo. Image 2 = the guide: the same photo with the plan drawn
// on it, a numbered yellow dot at every head, and dry areas outlined in dashed red.
// polish: image 1 is the photo with Crewly's water already painted on ("Make it photo-real"); water: subtle | normal | strong
// whole: the AI's whole picture is kept (crisp and professional all over), not only the spray areas
export function renderPrompt(design, { short = false, polish = false, water = "normal", whole = false } = {}) {
  const data = design.data || {};
  const c = countDesign(data, design.base);
  const n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
  const parts = [
    c.parts.valvebox && `${n(c.parts.valvebox, "valve box", "valve boxes")} (green rectangular lids flush with the ground)`,
    c.parts.controller && "the controller (timer) mounted on the house wall",
    c.parts.backflow && "a backflow preventer (brass/copper assembly) near the house",
    c.parts.water && "the water source tie-in at the house",
  ].filter(Boolean);
  const heads = headLines(data, design.base, { short });
  const dry = dryLines(data, design.base);
  const lawn = lawnLines(data, design.base);
  const beds = bedLines(data, design.base);
  const fences = fenceLines(data, design.base);
  const drips = dripPromptLines(data, design.base);
  const look = water === "strong" ? "bold, bright and clearly visible from above" : water === "subtle" ? "light and subtle, but still visible" : "clearly visible";
  const text = [
    "You are making a sales picture for a lawn sprinkler (irrigation) company.",
    polish
      ? "Image 1 is a real aerial photo of the client's property with the planned sprinkler water already painted on: white-blue spray fans and streams at exactly the right places, with the grass under them slightly darker. It is accurate but looks painted."
      : "Image 1 is a real aerial photo of the client's property.",
    "Image 2 is a GUIDE ONLY: the same photo with the planned system marked on it. Do not draw any of its marks: no yellow numbered dots, no coloured fan shapes, no lines, no dashed or dotted outlines, no letters or boxes.",
    "Guide legend: each yellow dot with a number is a sprinkler head; the coloured fan or circle around it is the exact area that head waters. Coloured lines are lateral pipes (one colour per zone); the thick dark blue line is the main line. Green 'VB' box = valve box, dark 'C' square = controller, brown 'B' square = backflow preventer, blue circle with a white drop = water source. Dashed red outlines are hard surfaces that must stay dry; dotted green outlines are the lawn; dotted brown outlines are garden beds; solid brown lines are fences.",
    "",
    polish
      ? `Make image 1 look like a real photograph. Turn every painted spray into real sprinkler water (fine mist, droplets catching the sunlight, a soft wet sheen on the grass under it), ${look}. Keep each spray exactly where it is, the same size, shape and direction. Don't add, remove, move, shrink or grow any spray. There are exactly these ${heads.length} heads:`
      : `Create one photorealistic aerial image of image 1 with exactly these ${heads.length} sprinkler heads installed and running, and no others:`,
    ...heads.map((l) => `- ${l}`),
    "",
    "Rules:",
    "- Draw water ONLY at these numbered heads. No other sprinklers anywhere: not by the driveway, the road, the house, sheds, gardens or neighbours' yards.",
    "- Every listed head must show water. Each spray matches its pattern (full, half, quarter circle or the stated angle), points the stated way, and reaches about the stated distance: the same area as its fan in image 2, no bigger.",
    `- The water is a soft, sunlit white-blue mist, ${look}, landing on the lawn and garden beds only.`,
    "- Keep driveways, roads, sidewalks, walkways, patios, decks, pools and roofs completely dry: no spray reaching them, no wet look.",
    ...(dry.length ? ["- These areas are marked in image 2 and must stay dry:", ...dry.map((l) => `  - ${l}`)] : []),
    ...(lawn.length ? ["- Water lands on the lawn and garden beds only. The lawn areas:", ...lawn.map((l) => `  - ${l}`)] : []),
    ...(beds.length ? ["- Garden beds:", ...beds.map((l) => `  - ${l}`)] : []),
    ...(fences.length ? ["- Fences:", ...fences.map((l) => `  - ${l}`)] : []),
    ...(drips.length ? ["- Drip lines (no spray from these):", ...drips.map((l) => `  - ${l}`)] : []),
    dry.length ? "- Each outlined hard surface keeps exactly its real surface from image 1 (asphalt, concrete, pavers, wood or roof) right up to its outline. Never grow grass, plants or mulch over it, and don't move or reshape its edges." : null,
    fences.length ? "- Each fence stays exactly where it is in image 1 and stays visible. Grass and garden beds stop at the fence; nothing grows over or through it." : null,
    parts.length ? `- Also show ${parts.join("; ")}.` : null,
    "- Pipes are only faint, freshly-closed narrow trench lines in the lawn along the drawn paths. No exposed pipe.",
    whole
      ? "- Make the whole picture look like a crisp, professional aerial photo of a well-kept property: sharp detail, clean natural colours, healthy green lawn, no blur or haze. Keep every building, roof, driveway, car, fence, tree, garden, pool and lawn edge exactly where and how it is in image 1, with the same camera angle, framing, scale and size."
      : "- Don't change anything outside the sprays: the house, roof, driveway, cars, fences, trees, gardens, pool, neighbours and the lawn stay exactly as in image 1, with the same camera angle, framing, scale and size.",
    "- Crisp detail, as sharp as possible: no blur, no haze, no softening of the photo.",
    "- Focus on the client's property; keep the neighbouring properties plain and unchanged.",
    ...(equipmentPromptLine(data) ? [`- The equipment is ${equipmentPromptLine(data)}. Where the timer, a valve box or the backflow shows, make it look like that real equipment, with no logos, brand names or text.`] : []),
    "- Don't draw any sprinkler head bodies, nozzles, pop-ups or markers of your own anywhere: the real heads are marked on the picture afterwards.",
    "- No people, no text, no labels, no numbers, no symbols, no watermark.",
  ].filter((l) => l != null).join("\n");
  // a big yard: the shorter list, so it fits what the AI is sent (the server keeps the first 12,000 characters)
  return !short && text.length > 11500 ? renderPrompt(design, { short: true, polish, water, whole }) : text;
}

// the image model's closest supported shape for this base picture
export function renderAspect(base) {
  const r = base && base.w && base.h ? base.w / base.h : 1;
  const opts = [["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["3:2", 1.5], ["2:3", 2 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16], ["5:4", 1.25], ["4:5", 0.8]];
  return opts.reduce((best, o) => (Math.abs(Math.log(o[1] / r)) < Math.abs(Math.log(best[1] / r)) ? o : best))[0];
}

// signed links for renders (they live in the private property-photos bucket)
export async function renderUrls(paths) {
  if (!supabase || !paths.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
  return Object.fromEntries((data || []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
}

export const shareLink = (token) => (typeof window !== "undefined" ? `${window.location.origin}/d/${token}` : `/d/${token}`);
export function newShareToken() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 56]).join("");
}
export { shrink as shrinkPhoto };
