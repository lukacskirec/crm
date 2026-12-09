// Holiday lighting: seasons, measurements, storage, calendar jobs and rebooking.
import { supabase } from "@/lib/supabase";

export const STATUS = {
  planned: { label: "Booked", hue: "#60a5fa" },
  installed: { label: "Lights up", hue: "#facc15" },
  taken_down: { label: "Taken down", hue: "#4ade80" },
  cancelled: { label: "Cancelled", hue: "#94a3b8" },
};

export const MEASURES = [
  { key: "roofline_ft", label: "Roofline", unit: "ft" },
  { key: "trees", label: "Trees wrapped", unit: "" },
  { key: "bushes", label: "Bushes", unit: "" },
  { key: "windows", label: "Windows / doors", unit: "" },
  { key: "stakes", label: "Ground stakes", unit: "" },
  { key: "clips", label: "Clips", unit: "" },
];

export const COLORS = ["Warm white", "Cool white", "Multi-colour", "Red", "Green", "Blue", "Red & white", "Purple"];

// Sept–Dec belongs to this year's season; Jan–Aug is still last season (takedowns).
export function currentSeason(d = new Date()) {
  return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
}
export const seasonLabel = (y) => `${y}–${String(y + 1).slice(2)}`;
export const defaultTakedown = (season) => `${season + 1}-01-10`;

export async function loadSeason(season) {
  const { data, error } = await supabase
    .from("holiday_lights")
    .select("*, customers(id, name, phone, address)")
    .eq("season", season)
    .order("install_on", { ascending: true, nullsFirst: false });
  if (error) return { error };
  return { rows: data || [] };
}

export async function loadStorage() {
  // latest season's row per client that has lights in storage
  const { data, error } = await supabase
    .from("holiday_lights")
    .select("id, season, storage, customer_id, customers(name, address)")
    .order("season", { ascending: false });
  if (error) return { error };
  const seen = new Set();
  const out = [];
  for (const r of data || []) {
    if (seen.has(r.customer_id)) continue;
    seen.add(r.customer_id);
    if (r.storage && r.storage.stored) out.push(r);
  }
  return { rows: out };
}

export async function saveRow(row, patch) {
  const { error } = await supabase.from("holiday_lights").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id);
  return error ? error.message : null;
}

export async function addHouse(account, customer, season, base = {}) {
  const { data, error } = await supabase
    .from("holiday_lights")
    .insert({
      company_id: account.company.id,
      created_by: account.user.id,
      customer_id: customer.id,
      season,
      takedown_on: defaultTakedown(season),
      ...base,
    })
    .select("*, customers(id, name, phone, address)")
    .single();
  if (error) return { error: /duplicate|unique/i.test(error.message) ? `${customer.name} is already on the ${seasonLabel(season)} list.` : error.message };
  return { row: data };
}

// Price from the holiday lighting price book: roofline × per-foot price + trees × per-tree price, at least the minimum.
export function priceFromBook(svc, measure) {
  if (!svc) return null;
  let total = 0;
  for (const it of svc.items || []) {
    if (it.type !== "per") continue;
    const u = `${it.unit || ""} ${it.label || ""}`.toLowerCase();
    const qty = /ft|feet|foot|roof/.test(u) ? Number(measure.roofline_ft) || 0
      : /tree|bush/.test(u) ? (Number(measure.trees) || 0) + (/bush/.test(u) ? Number(measure.bushes) || 0 : 0)
      : /window|door/.test(u) ? Number(measure.windows) || 0 : 0;
    total += qty * (Number(it.price) || 0);
  }
  for (const it of svc.items || []) if (it.type === "fixed") total += Number(it.price) || 0;
  return Math.max(total, Number(svc.minimum) || 0);
}

// Put the install or takedown on the calendar (creates the job, or moves it if it exists).
export async function scheduleJob(account, row, kind) {
  const date = kind === "install" ? row.install_on : row.takedown_on;
  const idField = kind === "install" ? "install_job_id" : "takedown_job_id";
  if (!date) return { error: `Pick the ${kind === "install" ? "install" : "takedown"} date first.` };
  const c = row.customers || {};
  if (row[idField]) {
    const { error } = await supabase.from("jobs").update({ scheduled_on: date, updated_at: new Date().toISOString() }).eq("id", row[idField]);
    return error ? { error: error.message } : { id: row[idField], moved: true };
  }
  const m = row.measure || {};
  const bits = [m.roofline_ft && `${m.roofline_ft} ft roofline`, m.trees && `${m.trees} trees`, m.bushes && `${m.bushes} bushes`].filter(Boolean).join(", ");
  const st = row.storage || {};
  const { data, error } = await supabase
    .from("jobs")
    .insert({
      company_id: account.company.id,
      created_by: account.user.id,
      customer_id: row.customer_id,
      customer_name: c.name || "Client",
      address: c.address || "",
      scheduled_on: date,
      status: "scheduled",
      service: kind === "install" ? "Holiday lights install" : "Holiday lights takedown",
      price: kind === "install" && row.price ? Number(row.price) : null,
      crew_ids: [account.user.id],
      notes: [
        kind === "install" ? "Christmas lights install" : "Christmas lights takedown",
        bits,
        st.stored && (st.bin || st.shelf) ? `Their lights: ${[st.bin && `bin ${st.bin}`, st.shelf && `shelf ${st.shelf}`].filter(Boolean).join(", ")}` : "",
        row.notes,
      ].filter(Boolean).join(" · "),
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  await saveRow(row, { [idField]: data.id });
  return { id: data.id };
}

// Copy last season's houses into a new season (same measurements, storage and price ± a change).
export async function rebook(account, rows, season, pricePct = 0) {
  const inserts = rows.map((r) => ({
    company_id: account.company.id,
    created_by: account.user.id,
    customer_id: r.customer_id,
    season,
    measure: r.measure || {},
    storage: r.storage || {},
    notes: r.notes || "",
    price: r.price ? Math.round(Number(r.price) * (1 + pricePct / 100)) : null,
    takedown_on: defaultTakedown(season),
  }));
  const { data, error } = await supabase.from("holiday_lights").insert(inserts).select("id");
  return error ? { error: error.message } : { count: (data || []).length };
}
