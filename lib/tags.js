import { supabase } from "@/lib/supabase";

// Starter tags every company gets. Companies add their own in Settings (company_tags table).
export const DO_NOT_SERVICE = "Do not service";
export const STARTER_TAGS = [
  { name: "VIP", color: "#f59e0b" },
  { name: "Commercial", color: "#8b5cf6" },
  { name: "Residential", color: "#22c55e" },
  { name: "Spring opening", color: "#10b981" },
  { name: "Fall closing", color: "#f97316" },
  { name: "Maintenance plan", color: "#06b6d4" },
  { name: DO_NOT_SERVICE, color: "#ef4444" },
];
export const TAG_COLORS = ["#60a5fa", "#22c55e", "#f59e0b", "#f97316", "#ef4444", "#ec4899", "#8b5cf6", "#06b6d4", "#94a3b8"];

let cache = null;
// Starter tags + the company's own. Cached for the session; pass fresh=true after editing in Settings.
export async function loadTags(account, fresh = false) {
  if (!account || account.mode !== "cloud") return STARTER_TAGS;
  if (cache && !fresh) return cache;
  const { data, error } = await supabase.from("company_tags").select("id, name, color").order("created_at");
  const own = error ? [] : (data || []).filter((t) => !STARTER_TAGS.some((s) => s.name.toLowerCase() === t.name.toLowerCase()));
  cache = [...STARTER_TAGS, ...own.map((t) => ({ ...t, custom: true }))];
  return cache;
}

export function tagColor(name, list = STARTER_TAGS) {
  const t = list.find((x) => x.name.toLowerCase() === (name || "").toLowerCase());
  return t ? t.color : "#94a3b8";
}

export const isDoNotService = (c) => !!(c && Array.isArray(c.tags) && c.tags.includes(DO_NOT_SERVICE));
