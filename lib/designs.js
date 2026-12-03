// Sprinkler layouts: data helpers shared by the editor, the client page and quotes.
// Everything is drawn in the base image's own pixels (base.w × base.h).
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const BUCKET = "property-photos";

export const HEAD_TYPES = {
  spray: { label: "Spray head", plural: "Spray heads", ft: 12, share: 0.06 },
  rotor: { label: "Rotor head", plural: "Rotor heads", ft: 30, share: 0.14 },
  drip: { label: "Drip emitter", plural: "Drip emitters", ft: 2, share: 0.015 },
};
export const PART_TYPES = {
  valve: { label: "Zone valve", plural: "Zone valves" },
  controller: { label: "Controller", plural: "Controllers" },
  backflow: { label: "Backflow preventer", plural: "Backflow preventers" },
};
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
  const parts = { valve: 0, controller: 0, backflow: 0 };
  for (const p of d.parts || []) parts[p.type] = (parts[p.type] || 0) + 1;
  const pipePx = (d.pipes || []).reduce((s, p) => s + pipeLength(p.pts || []), 0);
  return { byType, byZone, parts, pipeFt: base && base.ftPerPx ? Math.round(pipePx * base.ftPerPx) : null, heads: (d.heads || []).length };
}

// Counts → quote line items (prices left blank to fill in).
export function quoteItemsFromDesign(design) {
  const c = countDesign(design.data, design.base);
  const items = [];
  const add = (description, qty) => qty > 0 && items.push({ id: uid(), service: "irrigation", description, qty, price: "" });
  add(HEAD_TYPES.spray.plural, c.byType.spray);
  add(HEAD_TYPES.rotor.plural, c.byType.rotor);
  add(HEAD_TYPES.drip.plural, c.byType.drip);
  add(PART_TYPES.valve.plural, c.parts.valve);
  add(PART_TYPES.controller.label, c.parts.controller);
  add(PART_TYPES.backflow.label, c.parts.backflow);
  if (c.pipeFt) add("Pipe (feet)", c.pipeFt);
  return items;
}

// ---------- storage (Supabase when signed in, this phone otherwise) ----------
const isCloud = (account) => account && account.mode === "cloud";

export async function listDesigns(account, customerId) {
  if (!isCloud(account)) return localList("designs").filter((d) => d.customer_id === customerId).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  const { data, error } = await supabase.from("designs").select("id, name, base, data, property_id, updated_at").eq("customer_id", customerId).order("updated_at", { ascending: false });
  if (error) return { error: /designs|does not exist|schema cache/.test(error.message) ? "Run supabase/015_designs.sql in Supabase to use designs." : error.message };
  return data || [];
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
  if (error) throw new Error(/designs|does not exist|schema cache/.test(error.message) ? "Run supabase/015_designs.sql in Supabase to use designs." : error.message);
  return data;
}

export async function saveDesign(account, id, patch) {
  const row = { ...patch, updated_at: new Date().toISOString() };
  if (!isCloud(account)) { localUpdate("designs", id, row); return null; }
  const { error } = await supabase.from("designs").update(row).eq("id", id);
  return error ? error.message : null;
}

export async function deleteDesign(account, design) {
  if (!isCloud(account)) { localDelete("designs", design.id); return null; }
  if (design.base && design.base.path) await supabase.storage.from(BUCKET).remove([design.base.path]);
  const { error } = await supabase.from("designs").delete().eq("id", design.id);
  return error ? error.message : null;
}

// Photo → smaller JPEG (max 2000 px; 1400 px when kept on this phone)
async function shrink(file, max) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, w: canvas.width, h: canvas.height };
}

export async function photoBase(account, file) {
  if (!isCloud(account)) {
    const { canvas, w, h } = await shrink(file, 1400);
    return { source: "photo", dataUrl: canvas.toDataURL("image/jpeg", 0.8), w, h };
  }
  const { canvas, w, h } = await shrink(file, 2000);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  const path = `${account.company.id}/designs/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw error;
  return { source: "photo", path, w, h };
}

export async function baseImageUrl(base) {
  if (!base) return null;
  if (base.source === "satellite") return satelliteUrl(base);
  if (base.dataUrl) return base.dataUrl;
  if (base.path) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(base.path, 60 * 60);
    return data ? data.signedUrl : null;
  }
  return null;
}
