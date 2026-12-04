// Data for the live map: booked jobs (with coordinates) and punched-in crew positions.
import { supabase } from "@/lib/supabase";
import { localList } from "@/lib/localdb";
import { todayISO } from "@/lib/dashboard";
import { punchStatus } from "@/lib/crewLocation";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const GEO_CACHE = "geo_cache_v1";
const MAX_LOOKUPS = 8; // addresses looked up per refresh (each is saved, so this only happens once per job)

export const JOB_COLORS = { scheduled: "#3b82f6", in_progress: "#f59e0b" };
export const STALE_MIN = 10; // crew position older than this looks faded

function readGeo() {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE) || "{}");
  } catch {
    return {};
  }
}
function writeGeo(cache) {
  try {
    localStorage.setItem(GEO_CACHE, JSON.stringify(cache));
  } catch {}
}

// Address → [lng, lat] using Mapbox (same key as the maps). Remembered on this device.
async function geocode(address, near) {
  const key = address.trim().toLowerCase();
  const cache = readGeo();
  if (key in cache) return cache[key];
  if (!TOKEN) return null;
  try {
    const prox = near ? `&proximity=${near[0]},${near[1]}` : "";
    const r = await fetch(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(address)}.json?access_token=${TOKEN}&limit=1&country=ca,us&types=address,postcode,place${prox}`
    );
    const j = await r.json();
    const center = j.features && j.features[0] ? j.features[0].center : null;
    cache[key] = center;
    writeGeo(cache);
    return center;
  } catch {
    return null;
  }
}

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
}

const JOB_FIELDS = "id, customer_name, address, scheduled_on, start_time, crew_ids, status, pin_id";

// range: "today" | "week" | "upcoming". Multi-day jobs that started earlier but run into the range count too.
export async function loadLiveData(account, range = "upcoming") {
  const today = todayISO();
  const until = range === "today" ? today : range === "week" ? todayISO(new Date(Date.now() + 6 * 86400000)) : null;
  const out = { jobs: [], crew: [], locationOff: [], missingSql: false, unplaced: 0 };

  // ----- jobs -----
  let jobs = [];
  if (!account || account.mode === "local") {
    jobs = localList("jobs").filter((j) => j.scheduled_on >= today && (j.status === "scheduled" || j.status === "in_progress"));
  } else {
    let q = supabase.from("jobs").select(`${JOB_FIELDS}, lat, lng, end_on`).in("status", ["scheduled", "in_progress"])
      .or(`scheduled_on.gte.${today},end_on.gte.${today}`).order("scheduled_on").limit(150);
    if (until) q = q.lte("scheduled_on", until);
    let res = await q;
    if (res.error && /end_on/.test(res.error.message || "")) {
      // 026 not run yet: no multi-day jobs
      let q2 = supabase.from("jobs").select(`${JOB_FIELDS}, lat, lng`).in("status", ["scheduled", "in_progress"]).gte("scheduled_on", today).order("scheduled_on").limit(150);
      if (until) q2 = q2.lte("scheduled_on", until);
      res = await q2;
    }
    if (res.error) {
      // 010_live_map.sql not run yet: jobs have no lat/lng columns
      out.missingSql = true;
      res = await supabase
        .from("jobs")
        .select(JOB_FIELDS)
        .in("status", ["scheduled", "in_progress"])
        .gte("scheduled_on", today)
        .order("scheduled_on")
        .limit(150);
    }
    jobs = res.data || [];

    // Linked door-to-door pins already know where the house is.
    const pinIds = jobs.filter((j) => j.lat == null && j.pin_id).map((j) => j.pin_id);
    if (pinIds.length) {
      const { data: pins } = await supabase.from("pins").select("id, lat, lng").in("id", pinIds);
      const byId = Object.fromEntries((pins || []).map((p) => [p.id, p]));
      for (const j of jobs) {
        const p = j.lat == null && j.pin_id ? byId[j.pin_id] : null;
        if (p) {
          j.lat = p.lat;
          j.lng = p.lng;
        }
      }
    }
  }

  // Look up addresses for jobs that still have no spot, and remember them.
  const near = jobs.find((j) => j.lat != null);
  let lookups = 0;
  for (const j of jobs) {
    if (j.lat != null || !j.address || lookups >= MAX_LOOKUPS) continue;
    lookups++;
    const c = await geocode(j.address, near ? [near.lng, near.lat] : null);
    if (c) {
      j.lng = c[0];
      j.lat = c[1];
      if (account && account.mode === "cloud" && !out.missingSql) {
        supabase.from("jobs").update({ lat: c[1], lng: c[0] }).eq("id", j.id).then(() => {});
      }
    }
  }
  out.jobs = jobs.map((j) => ({ ...j, coord: j.lat != null && j.lng != null ? [j.lng, j.lat] : null }));
  out.unplaced = out.jobs.filter((j) => !j.coord).length;

  if (!account || account.mode !== "cloud" || !account.company) return out;

  // ----- crew -----
  const [ppl, pun, locs] = await Promise.all([
    supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id),
    supabase.from("time_punches").select("user_id, kind, at").gte("at", startOfToday()).order("at"),
    supabase.from("crew_locations").select("user_id, lat, lng, accuracy, updated_at"),
  ]);
  if (locs.error) out.missingSql = true;
  const names = Object.fromEntries((ppl.data || []).map((p) => [p.id, p.full_name || "Teammate"]));
  const byUser = {};
  for (const p of pun.data || []) (byUser[p.user_id] = byUser[p.user_id] || []).push(p);
  const locByUser = Object.fromEntries((locs.data || []).map((l) => [l.user_id, l]));

  for (const [uid, list] of Object.entries(byUser)) {
    const status = punchStatus(list);
    if (status !== "working" && status !== "lunch") continue;
    const jobToday = out.jobs.find((j) => j.scheduled_on === today && (j.crew_ids || []).includes(uid));
    const loc = locByUser[uid];
    const person = {
      id: uid,
      name: names[uid] || "Teammate",
      status,
      jobToday: jobToday ? jobToday.customer_name || jobToday.address || "Job" : null,
      loc: loc ? { coord: [loc.lng, loc.lat], at: new Date(loc.updated_at).getTime(), accuracy: loc.accuracy } : null,
    };
    if (person.loc) out.crew.push(person);
    else out.locationOff.push(person);
  }
  return out;
}

// "Today 9:00 AM" / "Fri, Dec 5 · 1:30 PM"
export function jobWhen(j) {
  const today = todayISO();
  const tomorrow = todayISO(new Date(Date.now() + 86400000));
  let day;
  if (j.scheduled_on === today) day = "Today";
  else if (j.scheduled_on === tomorrow) day = "Tomorrow";
  else {
    const [y, m, d] = j.scheduled_on.split("-").map(Number);
    day = new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }
  if (!j.start_time) return day;
  const [h, mi] = j.start_time.split(":").map(Number);
  return `${day} · ${new Date(2000, 0, 1, h, mi).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}
