// Equipment: brands and models for every head, pipe, timer, valve, valve box and backflow in a design.
// - The company's list ("My equipment"): built-in brands and models, plus the ones the company adds, with
//   favourites, prices (they feed quotes), hidden and renamed ones. Saved on the company (companies.equipment,
//   database update 067), or on this device until that's run.
// - Each item carries its own: head.eq = { brand, model, nozzle } · pipe.size = '¾" poly' (drip: size + eq.brand)
//   · part.eq = { brand, model, kind, stations } (kind: the timer type).
import { supabase } from "@/lib/supabase";

export const EQ_KINDS = {
  rotor: "Rotor heads", spray: "Spray heads", drip: "Drip emitters", dripline: "Drip line", pipe: "Pipe",
  controller: "Timer / controller", valve: "Zone valves", valvebox: "Valve boxes", backflow: "Backflow",
};
export const TIMER_TYPES = { wifi: "WiFi / smart", indoor: "Indoor plug-in", outdoor: "Outdoor", puck: "Battery puck / hose-end", box: "Battery in valve box" };
export const PIPE_SIZES = ['½" poly', '¾" poly', '1" poly', '1¼" poly', '¾" PVC', '1" PVC'];
export const NOZZLES = {
  spray: ["8H", "10A", "12A", "15A", "12Q", "MP1000", "MP2000", "MP3000", "R-VAN14", "R-VAN18"],
  rotor: ["1.5", "2.0", "2.5", "3.0", "4.0", "6.0"],
};

// built-in brands → models, per kind
const B = {
  rotor: { Hunter: ["PGP Ultra", "I-20", "PGJ", "I-25"], "Rain Bird": ["5004", "3504", "32SA"], Toro: ["T5", "Super 800"], Orbit: ["Voyager II"], "K-Rain": ["ProPlus"], Irritrol: ["550R"] },
  spray: { Hunter: ["Pro-Spray", "PS Ultra", "MP Rotator"], "Rain Bird": ["1804", "1806", "1812", "R-VAN"], Toro: ["570Z", "Precision"], Orbit: ["Voyager spray"], "K-Rain": ["Pro-S"], Irritrol: ["I-Pro"] },
  drip: { "Rain Bird": ["Xeri-Bug"], Hunter: ["PLD emitter"], Toro: ["Drip emitter"], Orbit: ["Drip emitter"] },
  dripline: { "Rain Bird": ["XFD"], Netafim: ["Techline CV"], Toro: ["DL2000"], Hunter: ["PLD-ESD"] },
  controller: { Hunter: ["Pro-HC", "X-Core", "Hydrawise HCC", "NODE (battery)"], "Rain Bird": ["ESP-TM2", "ESP-ME3", "ESP-9V (battery)"], "B-hyve (Orbit)": ["XR", "XD hose-end", "Smart indoor"], Rachio: ["3", "R3e"], Toro: ["TMC-212", "Evolution"], Orbit: ["Easy Dial"] },
  valve: { Hunter: ['PGV 1"', "ICV"], "Rain Bird": ['DV 1"', "PEB"], Toro: ["EZ-Flo"], Orbit: ["Anti-siphon"] },
  valvebox: { Carson: ['10" round', "Standard 1419"], NDS: ["Standard"], "Rain Bird": ["VB-STD"], Orbit: ["Valve box"] },
  backflow: { Watts: ['007 ¾"', "LF800M4"], Febco: ["765"], "Zurn Wilkins": ["720A"] },
};
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const modelId = (kind, brand, model) => `${kind}:${slug(brand)}:${slug(model)}`;

export const emptyCatalog = () => ({ custom: [], over: {}, brands: {}, pipeSizes: [], ask: true });
export function cleanCatalog(c) {
  const x = c && typeof c === "object" ? c : {};
  return {
    custom: Array.isArray(x.custom) ? x.custom.filter((m) => m && EQ_KINDS[m.kind] && m.brand).slice(0, 400) : [],
    over: x.over && typeof x.over === "object" ? x.over : {},
    brands: x.brands && typeof x.brands === "object" ? x.brands : {},
    pipeSizes: Array.isArray(x.pipeSizes) ? x.pipeSizes.filter(Boolean).slice(0, 30) : [],
    ask: x.ask !== false,
  };
}

// every model for a kind: built-in + added, with the company's changes → [{ id, kind, brand, model, price, fav, hidden, builtin }]
export function modelsFor(cat, kind) {
  const c = cleanCatalog(cat);
  const list = [];
  for (const [brand, models] of Object.entries(B[kind] || {})) for (const model of models) list.push({ id: modelId(kind, brand, model), kind, brand, model, builtin: true });
  for (const m of c.custom.filter((m2) => m2.kind === kind)) list.push({ id: m.id || modelId(kind, m.brand, m.model), kind, brand: m.brand, model: m.model || "", price: m.price, builtin: false });
  return list.map((m) => {
    const o = c.over[m.id] || {};
    return { ...m, model: o.name || m.model, price: o.price != null && o.price !== "" ? Number(o.price) : m.price != null && m.price !== "" ? Number(m.price) : null, fav: !!o.fav, hidden: !!o.hidden };
  });
}
// brands for a kind (built-in, from added models, and added brand names), favourites' brand first
export function brandsFor(cat, kind, { all = false } = {}) {
  const c = cleanCatalog(cat);
  const ms = modelsFor(c, kind).filter((m) => all || !m.hidden);
  const set = new Set([...ms.filter((m) => m.fav).map((m) => m.brand), ...Object.keys(B[kind] || {}), ...ms.map((m) => m.brand), ...((c.brands[kind]) || [])]);
  return [...set];
}
export const pipeSizes = (cat) => [...new Set([...PIPE_SIZES, ...cleanCatalog(cat).pipeSizes])];
export function favouriteOf(cat, kind) { return modelsFor(cat, kind).find((m) => m.fav && !m.hidden) || null; }
export function priceOf(cat, kind, brand, model) {
  const hit = modelsFor(cat, kind).find((m) => m.brand === brand && m.model === model);
  return hit && hit.price != null && !Number.isNaN(hit.price) ? hit.price : null;
}

// ---------- labels ----------
export const eqName = (eq) => (eq ? [eq.brand, eq.model].filter(Boolean).join(" ") : "");
export function eqText(kind, eq) {
  if (!eq) return "";
  const bits = [eqName(eq)];
  if ((kind === "rotor" || kind === "spray") && eq.nozzle) bits.push(`${eq.nozzle} nozzle`);
  if (kind === "controller") { if (eq.kind && TIMER_TYPES[eq.kind]) bits.push(TIMER_TYPES[eq.kind]); if (eq.stations) bits.push(`${eq.stations} stations`); }
  return bits.filter(Boolean).join(" · ");
}
// a head's / part's equipment, or the design's older one-per-type answer
export function headEq(h, data) {
  if (h.eq && (h.eq.brand || h.eq.model)) return h.eq;
  const old = data && data.equipment && data.equipment[h.type];
  return old ? { brand: "", model: String(old), legacy: true } : null;
}
export function partEq(p, data) {
  if (p.eq && (p.eq.brand || p.eq.model)) return p.eq;
  const old = data && data.equipment && data.equipment[p.type];
  return old ? { brand: "", model: String(old), legacy: true } : null;
}
export function pipeSize(p, data) {
  if (p.kind === "drip") return p.size ? `${p.size}" drip` : "";
  if (p.size) return p.size;
  const old = data && data.equipment && data.equipment[p.kind === "main" ? "mainSize" : "lateralSize"];
  return old ? String(old) : "";
}

// ---------- the company's list: load / save ----------
const localKey = (account) => `crewly_equipment:${(account && account.company && account.company.id) || "local"}`;
export async function loadCatalog(account) {
  const co = account && account.company;
  if (co && co.equipment && typeof co.equipment === "object" && Object.keys(co.equipment).length) return { cat: cleanCatalog(co.equipment), where: "company" };
  try { const s = localStorage.getItem(localKey(account)); if (s) return { cat: cleanCatalog(JSON.parse(s)), where: co && "equipment" in co ? "company" : "device" }; } catch { /* private mode */ }
  return { cat: emptyCatalog(), where: co && "equipment" in co ? "company" : "device" };
}
// → "" when saved for the company, or a note when it's only on this device
export async function saveCatalog(account, cat) {
  const c = cleanCatalog(cat);
  try { localStorage.setItem(localKey(account), JSON.stringify(c)); } catch { /* private mode */ }
  if (!account || account.mode !== "cloud" || !account.company) return "";
  const { error } = await supabase.from("companies").update({ equipment: c }).eq("id", account.company.id);
  if (error) return /equipment|schema cache|column/.test(error.message) ? "Saved on this device. Run database update 067 to share it with your team." : error.message;
  account.company.equipment = c;
  return "";
}

// ---------- "Same as last time" (per kind, on this device) ----------
export function lastPick(kind) { try { const s = localStorage.getItem(`crewly_eq_last:${kind}`); return s ? JSON.parse(s) : null; } catch { return null; } }
export function rememberPick(kind, v) { try { localStorage.setItem(`crewly_eq_last:${kind}`, JSON.stringify(v)); } catch { /* private mode */ } }

// ---------- what's in a design, by brand and model ----------
const HEAD_KINDS = ["spray", "rotor", "drip"];
// heads → [{ type, name, count, ids, nozzles: [..] }] (name "" = not set yet)
export function headGroups(data) {
  const m = new Map();
  for (const h of data.heads || []) {
    if (!HEAD_KINDS.includes(h.type)) continue;
    const e = headEq(h, data);
    const name = e ? (e.legacy ? e.model : eqName(e)) : "";
    const k = `${h.type}|${name}`;
    if (!m.has(k)) m.set(k, { type: h.type, name, count: 0, ids: [], nozzles: new Set(), brand: e && !e.legacy ? e.brand : "", model: e && !e.legacy ? e.model : name });
    const g = m.get(k); g.count++; g.ids.push(h.id); if (e && e.nozzle) g.nozzles.add(e.nozzle);
  }
  return [...m.values()].map((g) => ({ ...g, nozzles: [...g.nozzles] })).sort((a, b) => HEAD_KINDS.indexOf(a.type) - HEAD_KINDS.indexOf(b.type) || (a.name ? 0 : 1) - (b.name ? 0 : 1) || b.count - a.count);
}
// parts of a type → [{ type, name, text, count, ids }]
export function partGroups(data, type) {
  const m = new Map();
  for (const p of data.parts || []) {
    if (p.type !== type) continue;
    const e = partEq(p, data);
    const text = e ? (e.legacy ? e.model : eqText(type, e)) : "";
    if (!m.has(text)) m.set(text, { type, name: e ? (e.legacy ? e.model : eqName(e)) : "", text, count: 0, ids: [], brand: e && !e.legacy ? e.brand : "", model: e && !e.legacy ? e.model : "" });
    const g = m.get(text); g.count++; g.ids.push(p.id);
  }
  return [...m.values()];
}
// pipes → [{ kind: "main" | "lateral" | "drip", size, px, ids }]
export function pipeGroups(data) {
  const m = new Map();
  const len = (pts) => pts.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0);
  for (const p of data.pipes || []) {
    if (!p.pts || p.pts.length < 2) continue;
    const kind = p.kind === "main" ? "main" : p.kind === "drip" ? "drip" : "lateral";
    const size = pipeSize(p, data);
    const k = `${kind}|${size}`;
    if (!m.has(k)) m.set(k, { kind, size, px: 0, ids: [] });
    const g = m.get(k); g.px += len(p.pts); g.ids.push(p.id);
  }
  return [...m.values()];
}
// "Hunter PGP Ultra (3), Rain Bird 5004 (2)" for a head type
export function headModelsText(data, type) {
  const gs = headGroups(data).filter((g) => g.type === type);
  if (!gs.some((g) => g.name)) return "";
  if (gs.length === 1) return gs[0].name + (gs[0].nozzles.length ? ` · ${gs[0].nozzles.join(", ")} nozzle${gs[0].nozzles.length > 1 ? "s" : ""}` : "");
  return gs.map((g) => `${g.name || "not set"} (${g.count})`).join(", ");
}
// the equipment line for the AI: "Hunter PGP Ultra rotors, Rain Bird 1804 spray heads, ¾" poly pipe"
export function equipmentPromptLine(data) {
  const bits = [];
  for (const g of headGroups(data)) if (g.name) bits.push(`${g.name} ${g.type === "rotor" ? "rotors" : g.type === "spray" ? "pop-up spray heads" : "drip emitters"}`);
  for (const t of ["controller", "valvebox", "backflow"]) for (const g of partGroups(data, t)) if (g.name) bits.push(`${g.name} ${t === "controller" ? "timer" : t === "valvebox" ? "valve box" : "backflow"}`);
  return bits.length ? [...new Set(bits)].join(", ") : "";
}
