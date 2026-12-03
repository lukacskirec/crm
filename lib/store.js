// Pin storage. Uses Supabase (shared with the whole company) when it's set up,
// otherwise falls back to this browser only (localStorage).
import { supabase } from "@/lib/supabase";

const KEY = "d2d_pins_v1";

export function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ---- shape conversion: app (camelCase, ms timestamps) <-> database (snake_case) ----
function fromRow(r) {
  return {
    id: r.id,
    lng: r.lng,
    lat: r.lat,
    address: r.address || "",
    status: r.status,
    name: r.name || "",
    phone: r.phone || "",
    notes: r.notes || "",
    callbackAt: r.callback_at || "",
    email: r.email || "",
    price: r.price === null || r.price === undefined ? "" : String(r.price),
    service: r.service || "",
    scheduledAt: r.scheduled_at || "",
    customerId: r.customer_id || null,
    jobId: r.job_id || null,
    quoteId: r.quote_id || null,
    history: Array.isArray(r.history) ? r.history : [],
    createdAt: new Date(r.created_at).getTime(),
    updatedAt: new Date(r.updated_at).getTime(),
    createdBy: r.created_by,
  };
}

function toRow(p, companyId, userId) {
  return {
    id: p.id,
    company_id: companyId,
    created_by: p.createdBy || userId,
    lng: p.lng,
    lat: p.lat,
    address: p.address,
    status: p.status,
    name: p.name,
    phone: p.phone,
    notes: p.notes,
    callback_at: p.callbackAt || "",
    email: p.email || "",
    price: p.price === "" || p.price === null || p.price === undefined || isNaN(Number(p.price)) ? null : Number(p.price),
    service: p.service || "",
    scheduled_at: p.scheduledAt || "",
    customer_id: p.customerId || null,
    job_id: p.jobId || null,
    quote_id: p.quoteId || null,
    history: p.history || [],
    created_at: new Date(p.createdAt).toISOString(),
    updated_at: new Date(p.updatedAt).toISOString(),
  };
}

export { fromRow };

// ---- local (this phone only) ----
export function loadLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}
export function saveLocal(pins) {
  try {
    localStorage.setItem(KEY, JSON.stringify(pins));
  } catch {}
}

// ---- cloud (shared) ----
export async function loadCloud() {
  const { data, error } = await supabase.from("pins").select("*").order("created_at");
  if (error) throw error;
  return (data || []).map(fromRow);
}
export async function upsertCloud(pins, companyId, userId) {
  if (!pins.length) return;
  const { error } = await supabase.from("pins").upsert(pins.map((p) => toRow(p, companyId, userId)));
  if (error) throw error;
}
export async function deleteCloud(id) {
  const { error } = await supabase.from("pins").delete().eq("id", id);
  if (error) throw error;
}

// A few sample pins around a point (local mode only) so the map isn't empty.
export function samplePins([lng, lat]) {
  const now = Date.now();
  const offsets = [
    [0.0004, 0.0002, "sold", "Mike R.", 0],
    [-0.0003, 0.0003, "not_interested", "", 1],
    [0.0006, -0.0002, "come_back", "Sarah L.", 2],
    [-0.0005, -0.0004, "not_home", "", 0],
    [0.0002, -0.0006, "client", "The Patels", 5],
    [-0.0008, 0.0001, "dnk", "", 10],
    [0.0009, 0.0005, "not_home", "", 3],
  ];
  return offsets.map(([dx, dy, status, name, daysAgo]) => {
    const t = now - daysAgo * 86400000;
    return {
      id: newId(),
      lng: lng + dx,
      lat: lat + dy,
      address: "Sample house",
      status,
      name,
      phone: "",
      notes: "Sample pin, delete anytime",
      callbackAt: "",
      createdAt: t,
      updatedAt: t,
      history: [{ status, at: t }],
      sample: true,
    };
  });
}
