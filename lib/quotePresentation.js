// Past-project galleries (one per service) and quote templates (logo, colours, layout).
import { supabase } from "@/lib/supabase";
import { uploadQuotePhoto, removeQuotePhoto } from "@/lib/quoteBuilder";

const needs018 = (e) => (e && /gallery_photos|quote_templates|does not exist|schema cache/.test(e.message || "")
  ? "Run supabase/018_quote_presentation.sql in Supabase first." : e ? e.message : null);

export const SHOW_OPTIONS = [
  { key: "prices", label: "Line item prices", hint: "Off: only the total shows" },
  { key: "qty", label: "Quantities" },
  { key: "details", label: "Line descriptions" },
  { key: "links", label: "Product links" },
  { key: "photos", label: "Line photos" },
  { key: "deposit", label: "Deposit and balance" },
  { key: "start", label: "Start date" },
  { key: "gallery", label: "Past projects gallery" },
  { key: "terms", label: "Terms and conditions" },
];

export const SECTION_LABELS = {
  description: "Project description", items: "Line items", totals: "Totals", schedule: "Start date, valid until, contact",
  notes: "Customer notes", gallery: "Past projects", terms: "Terms and conditions",
};

// ---------- galleries ----------
export async function loadGallery(service) {
  if (!supabase || !service) return [];
  const { data, error } = await supabase.from("gallery_photos").select("*").eq("service", service).order("sort").order("created_at");
  return error ? [] : data || [];
}

export async function addGalleryPhotos(account, service, files) {
  const existing = await loadGallery(service);
  let sort = existing.length ? Math.max(...existing.map((p) => p.sort)) + 1 : 0;
  for (const f of files) {
    const path = await uploadQuotePhoto(account, f, `gallery/${service.replace(/[^\w-]/g, "_")}`);
    const { error } = await supabase.from("gallery_photos").insert({ company_id: account.company.id, service, path, sort: sort++ });
    if (error) { await removeQuotePhoto(path); return needs018(error); }
  }
  return null;
}

export async function deleteGalleryPhoto(photo) {
  const { error } = await supabase.from("gallery_photos").delete().eq("id", photo.id);
  if (!error) await removeQuotePhoto(photo.path);
  return needs018(error);
}

export async function reorderGallery(photos) {
  await Promise.all(photos.map((p, i) => supabase.from("gallery_photos").update({ sort: i }).eq("id", p.id)));
}

// ---------- templates ----------
export const BLANK_TEMPLATE = {
  name: "My template", logo_path: "", color: "#2563eb", accent: "#0f172a", font: "modern", header: "left",
  sections: ["description", "items", "totals", "schedule", "notes", "gallery", "terms"], is_default: false,
};

export async function loadTemplates() {
  if (!supabase) return [];
  const { data, error } = await supabase.from("quote_templates").select("*").order("created_at");
  return error ? [] : data || [];
}

export async function saveTemplate(account, t) {
  const row = { ...t, company_id: account.company.id };
  delete row.created_at;
  // only one default
  if (row.is_default) await supabase.from("quote_templates").update({ is_default: false }).eq("company_id", account.company.id).neq("id", row.id || "00000000-0000-0000-0000-000000000000");
  const res = row.id
    ? await supabase.from("quote_templates").update(row).eq("id", row.id).select().single()
    : await supabase.from("quote_templates").insert(row).select().single();
  return res.error ? { error: needs018(res.error) } : { template: res.data };
}

export async function deleteTemplate(t) {
  const { error } = await supabase.from("quote_templates").delete().eq("id", t.id);
  if (!error && t.logo_path) await removeQuotePhoto(t.logo_path);
  return needs018(error);
}
