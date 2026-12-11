// Crew view: what the owner lets crew do (company_settings.crew, database update 036), and "Preview as crew".
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { readPack, isNetError } from "@/lib/offline";

export const CREW_DEFAULTS = { tomorrow: true, all_jobs: false, contact: true, phone: true, door_map: false };
export const CREW_SWITCHES = [
  { key: "tomorrow", label: "Crew can see tomorrow's jobs", hint: "A read-only peek at tomorrow on their Today screen." },
  { key: "all_jobs", label: "Crew can see the whole team's jobs", hint: "Off: only the jobs they're on." },
  { key: "contact", label: "Crew can call and text clients", hint: "Shows a Call button on their jobs." },
  { key: "phone", label: "Crew can see client phone numbers", hint: "Off: they can still tap Call, but the number stays hidden." },
  { key: "door_map", label: "Crew can use the door-to-door map", hint: "For crews that knock doors between jobs." },
];

// pages crew can open (plus Door-to-door when allowed)
export const CREW_PAGES = ["today", "hours", "goals", "calendar", "chat", "customers", "expenses", "settings"];
// crew get Goals in the bottom bar instead of Clients (they still open a client from a job card), and Team chat
// instead of Expenses (Expenses stays in the menu)
export const CREW_TABS = ["today", "hours", "goals", "calendar", "chat"];

export async function loadCrewPerms(account) {
  if (!supabase || !account || account.mode !== "cloud" || !account.company) return { ...CREW_DEFAULTS };
  const { data, error } = await supabase.from("company_settings").select("crew").eq("company_id", account.company.id).maybeSingle();
  if (error && isNetError(error)) { const pack = await readPack(account); return { ...CREW_DEFAULTS, ...((pack && pack.crewPerms) || {}) }; } // no signal
  if (error) return { ...CREW_DEFAULTS };
  return { ...CREW_DEFAULTS, ...((data && data.crew) || {}) };
}
export async function saveCrewPerms(account, crew) {
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, crew }, { onConflict: "company_id" });
  if (error) return /crew|column/.test(error.message || "") ? setupMsg("036") : error.message;
  return null;
}

// owners/managers: "Preview as crew" (this device only) — { id, name } of the crew member being previewed
const KEY = "crew_preview_v1";
export function readCrewPreview() {
  try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; }
}
export function writeCrewPreview(v) {
  try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
}
