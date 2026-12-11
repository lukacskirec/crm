// Field tools: before/after photos on jobs and crew checklists.
import { supabase } from "@/lib/supabase";
import { uploadQuotePhoto, removeQuotePhoto } from "@/lib/quoteBuilder";
import { SERVICE_BY_KEY } from "@/lib/services";
import { setupMsg } from "@/lib/dbUpdates";
import { readPack, isNetError } from "@/lib/offline";

const needs025 = (e) => (e && /job_photos|checklist|tick_job_check|on_job|field|schema cache|does not exist/.test(e.message || "") ? setupMsg("025") : e ? e.message : null);

// ---------- photos ----------
export async function loadJobPhotos(jobId) {
  const { data, error } = await supabase.from("job_photos").select("*").eq("job_id", jobId).order("created_at");
  return { rows: data || [], error: needs025(error) };
}
export async function addJobPhotos(account, job, files, kind) {
  const rows = [];
  for (const f of files.slice(0, 12)) {
    const path = await uploadQuotePhoto(account, f, `jobs/${job.id}`);
    rows.push({ company_id: account.company.id, job_id: job.id, path, kind, taken_by: account.user.id, taken_by_name: (account.profile && account.profile.full_name) || "" });
  }
  const { error } = await supabase.from("job_photos").insert(rows);
  return needs025(error);
}
export async function deleteJobPhoto(p) {
  const { error } = await supabase.from("job_photos").delete().eq("id", p.id);
  if (!error) await removeQuotePhoto(p.path).catch(() => {});
  return needs025(error);
}
// Owners/managers: put a job photo in a service's past-projects gallery (same file, no copy).
export async function photoToGallery(account, p, service, caption = "") {
  const { error } = await supabase.from("gallery_photos").insert({ company_id: account.company.id, service, path: p.path, caption, sort: Date.now() % 2000000000 });
  return error ? error.message : null;
}

// ---------- checklists ----------
export const STARTER_CHECKLISTS = [
  { when: "*", items: ["Before photos taken", "After photos taken", "Site cleaned up"] },
  { when: "sprinkler", items: ["Check backflow preventer", "Run every zone", "Adjust heads", "Photo of controller settings"] },
  { when: "irrigation", items: ["Check backflow preventer", "Run every zone", "Adjust heads", "Photo of controller settings"] },
  { when: "interlock", items: ["Locates confirmed (Ontario One Call)", "Base compacted", "Edge restraint installed", "Polymeric sand swept and wetted"] },
  { when: "sod", items: ["Grade checked", "Topsoil raked", "Sod rolled", "Watered in", "Watering instructions given to client"] },
  { when: "mowing", items: ["Gates closed", "Clippings blown off hard surfaces"] },
];
const norm = (s) => String(s || "").toLowerCase();
export function checklistFor(job, rules) {
  const text = [job.service, (SERVICE_BY_KEY[job.service] || {}).label, job.notes, ...(Array.isArray(job.items) ? job.items.map((i) => i.description) : [])].map(norm).join(" ");
  const out = [];
  for (const r of rules || []) {
    if (r.when !== "*" && !text.includes(norm(r.when))) continue;
    for (const it of r.items || []) if (it && !out.includes(it)) out.push(it);
  }
  for (const it of job.checklist_extra || []) if (it && !out.includes(it)) out.push(it);
  return out;
}
export async function loadChecklistRules(account) {
  const { data, error } = await supabase.from("company_settings").select("field").eq("company_id", account.company.id).maybeSingle();
  if (error && isNetError(error)) { const pack = await readPack(account); if (pack && pack.checklists) return pack.checklists; } // no signal: the saved copy
  return data && data.field && Array.isArray(data.field.checklists) ? data.field.checklists : STARTER_CHECKLISTS;
}
export async function saveChecklistRules(account, checklists) {
  const { data } = await supabase.from("company_settings").select("field").eq("company_id", account.company.id).maybeSingle();
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, field: { ...((data && data.field) || {}), checklists }, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  return needs025(error);
}
export async function tickCheck(jobId, item, done) {
  const { data, error } = await supabase.rpc("tick_job_check", { p_job: jobId, p_item: item, p_done: done });
  return { done: data, error: needs025(error) };
}
export async function setExtraChecks(jobId, list) {
  const { error } = await supabase.from("jobs").update({ checklist_extra: list }).eq("id", jobId);
  return needs025(error);
}
