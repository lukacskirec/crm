// Data for the quote builder: company quote settings, service types, salespeople,
// remembered line items and descriptions, and line item photos.
import { addOnStats } from "@/lib/upsells";
import { supabase } from "@/lib/supabase";
import { offeredServices } from "@/lib/plans";

export const QUOTE_DEFAULTS = { validDays: 30, approveDays: 7, currency: "CAD", hst: 0.13, depositPercent: 0, salespeople: [] };
export const UNITS = ["each", "hour", "sq ft", "linear ft", "yard", "zone", "head", "visit", "bag", "ton", "day"];
const MEDIA = "quote-media";
const COLS_KEY = "crewly_quote_columns";

export async function loadQuoteSettings(account) {
  if (!account || account.mode !== "cloud") return { ...QUOTE_DEFAULTS };
  const { data, error } = await supabase.from("company_settings").select("quote").eq("company_id", account.company.id).maybeSingle();
  if (error || !data) return { ...QUOTE_DEFAULTS };
  return { ...QUOTE_DEFAULTS, ...(data.quote || {}) };
}

export async function saveQuoteSettings(account, patch) {
  const current = await loadQuoteSettings(account);
  const quote = { ...current, ...patch };
  const { error } = await supabase.from("company_settings")
    .upsert({ company_id: account.company.id, quote, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  if (error) return /company_settings|does not exist|schema cache/.test(error.message) ? "Run supabase/017_quote_builder.sql in Supabase first." : error.message;
  return null;
}

// Built-in services the company offers + ones they added ("custom:<id>").
export async function loadServices(account) {
  const base = offeredServices(account).map((s) => ({ key: s.key, label: s.label }));
  if (!account || account.mode !== "cloud") return base;
  const { data, error } = await supabase.from("company_services").select("id, label").order("created_at");
  if (error) return base;
  return [...base, ...(data || []).map((s) => ({ key: `custom:${s.id}`, label: s.label, custom: true, id: s.id }))];
}

export async function addService(account, label) {
  if (!supabase || !account || account.mode !== "cloud") return { error: "Sign in to add service types." };
  const { data, error } = await supabase.from("company_services")
    .insert({ company_id: account.company.id, label: label.trim() }).select("id, label").single();
  if (error) {
    if (/duplicate|unique/.test(error.message)) return { error: `"${label.trim()}" is already on your list.` };
    return { error: /company_services|does not exist|schema cache/.test(error.message) ? "Run supabase/017_quote_builder.sql in Supabase first." : error.message };
  }
  return { service: { key: `custom:${data.id}`, label: data.label, custom: true, id: data.id } };
}

export async function removeService(id) {
  const { error } = await supabase.from("company_services").delete().eq("id", id);
  return error ? error.message : null;
}

// Team members + names added by hand (Settings → salespeople).
export async function loadSalespeople(account, settings, past = []) {
  const out = [];
  if (account && account.mode === "cloud") {
    const { data } = await supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).order("full_name");
    for (const p of data || []) out.push({ id: p.id, name: p.full_name || "Teammate", team: true });
  }
  for (const n of [...((settings && settings.salespeople) || []), ...past]) if (n && !out.some((x) => x.name === n)) out.push({ id: null, name: n, team: false });
  return out;
}

// What you've quoted before: line items (most used first) and the last description per service.
export async function loadQuoteMemory(account) {
  if (!account || account.mode !== "cloud") return { items: [], descriptions: {}, salespeople: [], addOns: {} };
  let { data, error } = await supabase.from("quotes").select("service, description, salesperson_name, items, status, chosen_optional, created_at").order("created_at", { ascending: false }).limit(250);
  if (error) ({ data, error } = await supabase.from("quotes").select("service, description, salesperson_name, items, created_at").order("created_at", { ascending: false }).limit(250));
  if (error) ({ data } = await supabase.from("quotes").select("items, created_at").order("created_at", { ascending: false }).limit(250));
  const byName = {};
  const descriptions = {};
  const salespeople = [];
  for (const q of data || []) {
    if (q.salesperson_name && !salespeople.includes(q.salesperson_name)) salespeople.push(q.salesperson_name);
    if (q.service && q.description && !descriptions[q.service]) descriptions[q.service] = q.description;
    for (const it of Array.isArray(q.items) ? q.items : []) {
      const name = (it.description || "").trim();
      if (!name) continue;
      const k = name.toLowerCase();
      if (!byName[k]) byName[k] = { name, details: it.details || "", unit: it.unit || "", price: it.price, service: it.service || q.service || "", count: 0, link: it.link || "" };
      byName[k].count += 1;
    }
  }
  return { items: Object.values(byName).sort((a, b) => b.count - a.count), descriptions, salespeople, addOns: addOnStats(data) };
}

export function suggestItems(memory, term, service, limit = 6) {
  const t = (term || "").trim().toLowerCase();
  const list = memory.items.filter((it) => !t || it.name.toLowerCase().includes(t));
  return list
    .sort((a, b) => (b.service === service) - (a.service === service) || (t ? (b.name.toLowerCase().startsWith(t)) - (a.name.toLowerCase().startsWith(t)) : 0) || b.count - a.count)
    .slice(0, limit);
}

export function readColumns() {
  try { return { details: true, qty: true, unit: true, ...(JSON.parse(localStorage.getItem(COLS_KEY) || "{}")) }; } catch { return { details: true, qty: true, unit: true }; }
}
export function writeColumns(cols) {
  try { localStorage.setItem(COLS_KEY, JSON.stringify(cols)); } catch {}
}

// Line item photos (public bucket so the client's quote page can show them).
async function shrink(file, max = 1600) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.84));
}
export async function uploadQuotePhoto(account, file, folder = "lines") {
  if (!supabase || !account || account.mode !== "cloud") throw new Error("Sign in to add photos.");
  const blob = await shrink(file);
  const path = `${account.company.id}/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
  const { error } = await supabase.storage.from(MEDIA).upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(/bucket|not found/i.test(error.message) ? "Run supabase/017_quote_builder.sql in Supabase to add photos." : error.message);
  return path;
}
export const mediaUrl = (path) => (path && supabase ? supabase.storage.from(MEDIA).getPublicUrl(path).data.publicUrl : "");
export async function removeQuotePhoto(path) {
  await supabase.storage.from(MEDIA).remove([path]);
}

export const addDays = (days, from = new Date()) => {
  const d = new Date(from);
  d.setDate(d.getDate() + (Number(days) || 0));
  return d.toISOString().slice(0, 10);
};
