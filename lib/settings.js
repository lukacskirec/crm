// Per-person settings (theme, pinned bottom-bar tabs, weather city) and the app's pages.
import { supabase } from "@/lib/supabase";

// Every page that can be in the sidebar or pinned to the bottom bar.
export const PAGES = {
  dashboard: { label: "Dashboard", href: "/dashboard" },
  today: { label: "Today", href: "/today" },
  schedule: { label: "Schedule", href: "/schedule" },
  customers: { label: "Clients", href: "/customers" },
  quotes: { label: "Quotes", href: "/quotes" },
  jobs: { label: "Jobs", href: "/jobs" },
  invoices: { label: "Invoices", href: "/invoices" },
  map: { label: "Map", href: "/doors" },
  livemap: { label: "Live map", href: "/live-map" },
  team: { label: "Team", href: "/team" },
  settings: { label: "Settings", href: "/settings" },
};

export const MAX_TABS = 5;
export const DEFAULT_TABS = ["dashboard", "today", "schedule", "customers"];

export const THEMES = [
  { key: "default", label: "Default", hint: "Sky that changes with the time of day" },
  { key: "neon", label: "Neon Nights", hint: "80s sunset, palm trees and a neon grid" },
  { key: "storm", label: "Storm Drop", hint: "Electric storm sky and floating islands" },
];

export const DEFAULT_SETTINGS = { theme: "default", bottomTabs: DEFAULT_TABS, weatherCity: "", celebrationSounds: true };

export function cleanTabs(tabs) {
  const out = [];
  for (const t of Array.isArray(tabs) ? tabs : []) {
    if (PAGES[t] && !out.includes(t)) out.push(t);
    if (out.length === MAX_TABS) break;
  }
  return out.length ? out : DEFAULT_TABS;
}

function clean(s) {
  return {
    theme: THEMES.some((t) => t.key === (s && s.theme)) ? s.theme : "default",
    bottomTabs: cleanTabs(s && s.bottomTabs),
    weatherCity: (s && typeof s.weatherCity === "string" ? s.weatherCity : "").slice(0, 80),
    celebrationSounds: !(s && s.celebrationSounds === false),
  };
}

const localKey = (userId) => `settings_v1_${userId || "local"}`;
function readLocal(userId) {
  try {
    const raw = localStorage.getItem(localKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeLocal(userId, s) {
  try {
    localStorage.setItem(localKey(userId), JSON.stringify(s));
    localStorage.setItem("last_theme", s.theme); // used to paint the theme before login info loads
  } catch {}
}

export function lastTheme() {
  try {
    return localStorage.getItem("last_theme") || "default";
  } catch {
    return "default";
  }
}

export async function loadSettings(userId) {
  if (supabase && userId) {
    const { data, error } = await supabase
      .from("user_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (!error && data) {
      const s = clean({
        theme: data.theme,
        bottomTabs: data.bottom_tabs,
        weatherCity: data.weather_city || "",
        celebrationSounds: data.celebration_sounds !== false,
      });
      writeLocal(userId, s);
      return s;
    }
  }
  return clean(readLocal(userId) || DEFAULT_SETTINGS);
}

export async function saveSettings(userId, settings) {
  const s = clean(settings);
  writeLocal(userId, s);
  if (!supabase || !userId) return { ok: true, settings: s };
  const row = {
    user_id: userId,
    theme: s.theme,
    bottom_tabs: s.bottomTabs,
    weather_city: s.weatherCity,
    celebration_sounds: s.celebrationSounds,
    updated_at: new Date().toISOString(),
  };
  let { error } = await supabase.from("user_settings").upsert(row);
  if (error && /celebration_sounds/.test(error.message || "")) {
    // 011_clients.sql not run yet: save the rest
    delete row.celebration_sounds;
    ({ error } = await supabase.from("user_settings").upsert(row));
  }
  return { ok: !error, error, settings: s };
}

// Put the theme on <html> so every page (and the backdrop) can use it.
export function applyTheme(theme) {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  for (const t of THEMES) el.classList.remove(`theme-${t.key}`);
  el.classList.add(`theme-${theme || "default"}`);
}
