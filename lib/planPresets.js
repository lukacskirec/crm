// Plan types: ready-made maintenance plans for each service. A company sees the ones for the services it
// picked at sign-up, and can add, edit or remove them (saved in company_settings.plan_presets).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";

// season: when the plan runs each year ("MM-DD"). windows: once-a-year visits booked inside these dates.
export const STARTER_PRESETS = [
  { service: "lawn_mowing", name: "Weekly mowing", repeat_unit: "week", repeat_every: 1, season: { from: "05-01", to: "10-31" }, items: [{ description: "Mow, trim and blow", price: 55 }] },
  { service: "lawn_mowing", name: "Every-other-week mowing", repeat_unit: "week", repeat_every: 2, season: { from: "05-01", to: "10-31" }, items: [{ description: "Mow, trim and blow", price: 60 }] },
  { service: "lawn_mowing", name: "Fertilizer & weed control program", repeat_unit: "week", repeat_every: 6, season: { from: "04-15", to: "10-15" }, items: [{ description: "Fertilizer and weed control application", price: 75 }] },
  { service: "lawn_mowing", name: "Fall cleanup", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Fall", from: "10-15", to: "11-30" }], items: [{ description: "Leaf cleanup and final cut", price: 250 }] },
  { service: "window_cleaning", name: "Quarterly window cleaning", repeat_unit: "month", repeat_every: 3, items: [{ description: "Exterior window cleaning", price: 180 }] },
  { service: "window_cleaning", name: "Spring + fall windows", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Spring", from: "04-01", to: "05-31" }, { label: "Fall", from: "09-15", to: "11-15" }], items: [{ description: "Interior and exterior window cleaning", price: 300 }] },
  { service: "window_cleaning", name: "Monthly storefront", repeat_unit: "month", repeat_every: 1, items: [{ description: "Storefront glass cleaning", price: 60 }] },
  { service: "gutter_cleaning", name: "Fall gutter cleaning", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Fall", from: "10-15", to: "11-30" }], items: [{ description: "Gutter and downspout cleaning", price: 200 }] },
  { service: "gutter_cleaning", name: "Spring + fall gutters", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Spring", from: "04-15", to: "05-31" }, { label: "Fall", from: "10-15", to: "11-30" }], items: [{ description: "Gutter and downspout cleaning", price: 180 }] },
  { service: "pressure_washing", name: "Yearly spring wash", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Spring", from: "04-15", to: "06-15" }], items: [{ description: "House and driveway wash", price: 350 }] },
  { service: "irrigation", name: "Spring start-up + fall winterization", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Spring start-up", from: "04-01", to: "05-15" }, { label: "Fall winterization", from: "10-01", to: "11-15" }], items: [{ description: "Sprinkler system visit", price: 95 }] },
  { service: "irrigation", name: "Monthly sprinkler check", repeat_unit: "month", repeat_every: 1, season: { from: "05-15", to: "09-15" }, items: [{ description: "Zone check and head adjustments", price: 65 }] },
  { service: "landscaping", name: "Garden maintenance every 2 weeks", repeat_unit: "week", repeat_every: 2, season: { from: "05-01", to: "10-15" }, items: [{ description: "Weeding, pruning and edging", price: 120 }] },
  { service: "landscaping", name: "Spring + fall cleanup", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Spring", from: "04-01", to: "05-15" }, { label: "Fall", from: "10-15", to: "11-30" }], items: [{ description: "Seasonal cleanup", price: 300 }] },
  { service: "holiday_lighting", name: "Install + takedown", repeat_unit: "year", repeat_every: 1, windows: [{ label: "Install", from: "10-15", to: "11-30" }, { label: "Takedown", from: "01-05", to: "01-31" }], items: [{ description: "Holiday lighting visit", price: 400 }] },
  { service: "snow_removal", name: "Seasonal snow contract", repeat_unit: "month", repeat_every: 1, billing: "monthly", season: { from: "11-15", to: "04-15" }, items: [], price: 250 },
].map((p, i) => ({ id: `starter-${i}`, billing: "per_visit", windows: [], season: null, price: null, ...p }));

export async function loadPresets(account) {
  const { data, error } = await supabase.from("company_settings").select("plan_presets").eq("company_id", account.company.id).maybeSingle();
  const own = !error && data && Array.isArray(data.plan_presets);
  return { list: own ? data.plan_presets : STARTER_PRESETS, own };
}
export async function savePresets(account, list) {
  const clean = list.filter((p) => p.name && p.name.trim()).map((p) => ({ ...p, id: p.id && !String(p.id).startsWith("starter-") ? p.id : Math.random().toString(36).slice(2, 10), name: p.name.trim() }));
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, plan_presets: clean, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  if (error) return /plan_presets|schema cache/.test(error.message || "") ? setupMsg("032") : error.message;
  return null;
}
export async function resetPresets(account) {
  const { error } = await supabase.from("company_settings").update({ plan_presets: null }).eq("company_id", account.company.id);
  return error ? error.message : null;
}

// "Every 3 months", "Once a year: Spring Apr 1 – May 31, Fall Sep 15 – Nov 15"…
const md = (s) => { if (!s) return ""; const [m, d] = s.split("-").map(Number); return new Date(2026, m - 1, d).toLocaleDateString("en-CA", { month: "short", day: "numeric" }); };
export function describeRepeat(p) {
  const n = Number(p.repeat_unit === "week" ? p.every_weeks || p.repeat_every : p.repeat_every) || 1;
  if (p.repeat_unit === "month") return n === 1 ? "Every month" : n === 12 ? "Once a year" : `Every ${n} months`;
  if (p.repeat_unit === "year") return (p.windows || []).length ? `Once a year: ${(p.windows || []).map((w) => `${w.label ? `${w.label} ` : ""}${md(w.from)} – ${md(w.to)}`).join(", ")}` : n === 1 ? "Once a year" : `Every ${n} years`;
  return n === 1 ? "Every week" : `Every ${n} weeks`;
}

// a preset -> the plan form: first visit and end of season worked out from today
export function presetToPlan(p, today = new Date()) {
  const iso = (d) => d.toISOString().slice(0, 10);
  const y = today.getFullYear();
  const at = (year, mmdd) => new Date(`${year}-${mmdd}T12:00:00`);
  let starts = iso(today);
  let ends = "";
  if (p.season && p.season.from && p.season.to) {
    let s = at(y, p.season.from);
    let e = at(y, p.season.to);
    if (e < s) e = at(y + 1, p.season.to); // runs over New Year (e.g. snow, Nov – Apr)
    if (today > e) { s = at(y + 1, p.season.from); e = at(e.getFullYear() + 1, p.season.to); }
    starts = iso(today > s ? today : s);
    ends = iso(e);
  }
  const price = p.price != null ? p.price : (p.items || []).reduce((t, i) => t + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
  return {
    name: p.name, service: p.service, repeat_unit: p.repeat_unit, every_weeks: p.repeat_unit === "week" ? p.repeat_every : 1, repeat_every: p.repeat_unit === "week" ? 1 : p.repeat_every,
    windows: (p.windows || []).map((w) => ({ ...w })), starts_on: starts, ends_on: ends, billing: p.billing || "per_visit",
    price: String(price || ""), items: (p.items || []).map((i) => ({ description: i.description, qty: i.qty || 1, unit: "visit", price: i.price })),
  };
}
