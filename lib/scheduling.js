// Scheduling helpers: 14-day rain forecast, best route for a day, and seasonal sprinkler visits.
import { supabase } from "@/lib/supabase";

// ---------- rain forecast (Open-Meteo, free, no key) ----------
const FC_KEY = "forecast14_v1";
export async function forecast14({ lat, lon, city }) {
  let la = lat;
  let lo = lon;
  if ((la == null || lo == null) && city) {
    const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&format=json`).then((r) => r.json()).catch(() => null);
    const hit = g && g.results && g.results[0];
    if (hit) { la = hit.latitude; lo = hit.longitude; }
  }
  if (la == null || lo == null) return null;
  const key = `${la.toFixed(2)},${lo.toFixed(2)}`;
  try { const c = JSON.parse(localStorage.getItem(FC_KEY) || "null"); if (c && c.key === key && Date.now() - c.at < 3 * 3600000) return c.days; } catch { /* no storage */ }
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&daily=precipitation_probability_max,precipitation_sum,weather_code,temperature_2m_max&timezone=auto&forecast_days=14`).catch(() => null);
  if (!r || !r.ok) return null;
  const j = await r.json();
  const days = {};
  (j.daily.time || []).forEach((d, i) => { days[d] = { rain: j.daily.precipitation_probability_max[i] ?? 0, mm: j.daily.precipitation_sum[i] ?? 0, code: j.daily.weather_code[i], high: Math.round(j.daily.temperature_2m_max[i]) }; });
  try { localStorage.setItem(FC_KEY, JSON.stringify({ key, at: Date.now(), days })); } catch { /* no storage */ }
  return days;
}
export const wet = (f) => !!f && (f.rain >= 60 || f.mm >= 5);
// first day after `from` that isn't wet and isn't a Sunday (within the forecast)
export function nextDryDay(days, from, addDays) {
  for (let i = 1; i <= 13; i++) {
    const d = addDays(from, i);
    if (new Date(`${d}T12:00:00`).getDay() === 0) continue;
    const f = days && days[d];
    if (!f) return d; // beyond the forecast
    if (!wet(f)) return d;
  }
  return addDays(from, 1);
}

// ---------- route ----------
const km = (a, b) => {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
// Shortest-hop order (closest next stop), starting from `start` (e.g. the shop) or the earliest job.
export function routeOrder(jobs, start = null) {
  const placed = jobs.filter((j) => j.lat != null && j.lng != null);
  const unplaced = jobs.filter((j) => j.lat == null || j.lng == null);
  const left = [...placed];
  const out = [];
  let here = start;
  let total = 0;
  if (!here && left.length) {
    left.sort((a, b) => String(a.start_time || "99").localeCompare(String(b.start_time || "99")));
    const first = left.shift();
    out.push(first);
    here = first;
  }
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (km(here, left[i]) < km(here, left[bi])) bi = i;
    total += km(here, left[bi]);
    here = left.splice(bi, 1)[0];
    out.push(here);
  }
  return { order: out, unplaced, km: Math.round(total * 1.3) }; // ×1.3: roads aren't straight lines
}
export function mapsLink(stops) {
  const addr = stops.map((j) => j.address).filter(Boolean);
  if (!addr.length) return "";
  const dest = addr[addr.length - 1];
  const way = addr.slice(0, -1).slice(0, 9); // Google Maps allows 9 stops between
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(dest)}${way.length ? `&waypoints=${encodeURIComponent(way.join("|"))}` : ""}`;
}

// ---------- seasonal sprinkler visits ----------
export const SEASONAL = [
  { key: "spring", label: "Spring start-up", item: "Spring start-up", from: "-03-01" },
  { key: "fall", label: "Fall winterization", item: "Fall winterization", from: "-08-01" },
];
const isSprinkler = (j) => j.service === "irrigation" || /sprinkler|irrigation/i.test([j.service, j.notes, ...(Array.isArray(j.items) ? j.items.map((i) => i.description) : [])].join(" "));

// Clients who've had sprinkler work, minus anyone who already has this visit this season.
export async function sprinklerClients(visit, year) {
  const [{ data: jobs, error }, { data: custs }] = await Promise.all([
    supabase.from("jobs").select("id, customer_id, customer_name, address, property_id, service, notes, items, scheduled_on, created_at, status").not("customer_id", "is", null).limit(5000),
    supabase.from("customers").select("id, name, address, phone, email").limit(5000),
  ]);
  if (error) return { error: error.message, list: [] };
  const since = `${year}${visit.from}`;
  const byClient = {};
  for (const j of jobs || []) {
    if (!isSprinkler(j)) continue;
    const c = (byClient[j.customer_id] = byClient[j.customer_id] || { id: j.customer_id, jobs: [], already: false });
    c.jobs.push(j);
    const when = String(j.scheduled_on || j.created_at || "").slice(0, 10);
    if (when >= since && j.status !== "cancelled" && new RegExp(visit.item.split(" ")[1] || visit.item, "i").test([j.notes, ...(Array.isArray(j.items) ? j.items.map((i) => i.description) : [])].join(" "))) c.already = true;
  }
  const cmap = Object.fromEntries((custs || []).map((c) => [c.id, c]));
  const list = Object.values(byClient).filter((c) => cmap[c.id]).map((c) => {
    const last = c.jobs.sort((a, b) => String(b.scheduled_on || b.created_at).localeCompare(String(a.scheduled_on || a.created_at)))[0];
    return { ...cmap[c.id], already: c.already, address: last.address || cmap[c.id].address || "", property_id: last.property_id || null, last: last.scheduled_on || String(last.created_at).slice(0, 10) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { list, error: null };
}
export async function createSeasonalJobs(account, visit, clients, price) {
  const rows = clients.map((c) => ({
    company_id: account.company.id, created_by: account.user.id, customer_id: c.id, customer_name: c.name, address: c.address,
    property_id: c.property_id, service: "irrigation", status: "unscheduled", scheduled_on: null, crew_ids: [],
    price: price === "" || price == null ? null : Number(price),
    items: [{ id: Math.random().toString(36).slice(2, 10), description: visit.item, qty: 1, unit: "visit", price: Number(price) || 0 }],
    notes: visit.item,
  }));
  if (!rows.length) return null;
  const { error } = await supabase.from("jobs").insert(rows);
  return error ? error.message : null;
}
