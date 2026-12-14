// Door-to-door stats from pin history: every status tap is a knock, by whoever made it.
import { supabase } from "@/lib/supabase";

export const PERIODS = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "all", label: "All time" },
];

export function periodStart(key, now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (key === "today") return d.getTime();
  if (key === "week") { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); } // Monday
  if (key === "month") { d.setDate(1); return d.getTime(); }
  return 0;
}

const TALK = new Set(["sold", "client", "not_interested", "come_back"]);
const SALE = new Set(["sold", "client"]);

export async function loadDoorData(account) {
  const [pinsRes, teamRes] = await Promise.all([
    supabase.from("pins").select("id, status, history, created_by, price, lat, lng, created_at, is_sample").limit(20000),
    supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id),
  ]);
  let pins = pinsRes.data || [];
  if (pinsRes.error && /is_sample/.test(pinsRes.error.message || "")) {
    const r = await supabase.from("pins").select("id, status, history, created_by, price, lat, lng, created_at").limit(20000);
    pins = r.data || [];
  }
  return { pins: pins.filter((p) => !p.is_sample), team: teamRes.data || [] };
}

// Every knock: { pin, status, at, by, price }
export function knocks(pins) {
  const out = [];
  for (const p of pins) {
    const hist = Array.isArray(p.history) && p.history.length ? p.history : [{ status: p.status, at: new Date(p.created_at).getTime() }];
    for (const h of hist) {
      const at = typeof h.at === "number" ? h.at : new Date(h.at).getTime();
      if (!at || !h.status) continue;
      out.push({ pin: p.id, status: h.status, at, by: h.by || p.created_by, price: SALE.has(h.status) ? Number(p.price) || 0 : 0 });
    }
  }
  return out;
}

export function summarize(ks) {
  const doors = new Set();
  let talks = 0, sales = 0, revenue = 0;
  const soldPins = new Set();
  for (const k of ks) {
    doors.add(k.pin);
    if (TALK.has(k.status)) talks++;
    if (SALE.has(k.status) && !soldPins.has(k.pin)) { soldPins.add(k.pin); sales++; revenue += k.price; }
  }
  return { doors: doors.size, talks, sales, revenue, close: talks ? Math.round((sales / talks) * 100) : 0 };
}

export function stats(pins, team, period) {
  const from = periodStart(period);
  const all = knocks(pins).filter((k) => k.at >= from);
  const total = summarize(all);
  const byPerson = new Map();
  for (const k of all) {
    if (!byPerson.has(k.by)) byPerson.set(k.by, []);
    byPerson.get(k.by).push(k);
  }
  const names = Object.fromEntries(team.map((t) => [t.id, t.full_name || "Teammate"]));
  const people = [...byPerson.entries()].map(([id, ks]) => ({ id, name: names[id] || "Former teammate", ...summarize(ks) }))
    .sort((a, b) => b.sales - a.sales || b.revenue - a.revenue || b.doors - a.doors);
  // when people say yes: talks and sales by hour of day
  const hours = Array.from({ length: 24 }, (_, h) => ({ h, talks: 0, sales: 0 }));
  for (const k of all) {
    const h = new Date(k.at).getHours();
    if (TALK.has(k.status)) hours[h].talks++;
    if (SALE.has(k.status)) hours[h].sales++;
  }
  // last 14 days of doors and sales for the team
  const days = [];
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const allKs = knocks(pins);
  for (let i = 13; i >= 0; i--) {
    const d0 = start.getTime() - i * 864e5;
    const ks = allKs.filter((k) => k.at >= d0 && k.at < d0 + 864e5);
    days.push({ day: new Date(d0), ...summarize(ks) });
  }
  return { total, people, hours, days };
}
