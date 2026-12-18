// Per-person settings (theme, pinned bottom-bar tabs, weather city) and the app's pages.
import { supabase } from "@/lib/supabase";
import { THEMES, themeOf, PUBLIC_PATH } from "@/lib/themes";

// Every page that can be in the sidebar or pinned to the bottom bar.
export const PAGES = {
  dashboard: { label: "Dashboard", href: "/dashboard" },
  today: { label: "Today", href: "/today" },
  hours: { label: "My hours", href: "/hours" },
  goals: { label: "Goals", href: "/goals" },
  calendar: { label: "Calendar", href: "/calendar" },
  schedule: { label: "Schedule", href: "/schedule" },
  customers: { label: "Clients", href: "/customers" },
  inbox: { label: "Inbox", href: "/inbox" },
  quotes: { label: "Quotes", href: "/quotes" },
  jobs: { label: "Jobs", href: "/jobs" },
  maintenance: { label: "Plans", href: "/plans" },
  invoices: { label: "Invoices", href: "/invoices" },
  pipeline: { label: "Pipeline", href: "/pipeline" },
  map: { label: "Map", href: "/doors" },
  doorstats: { label: "Door stats", href: "/door-stats" },
  flyers: { label: "QR & flyers", href: "/flyers" },
  pricing: { label: "Pricing & booking", href: "/pricing" },
  designs: { label: "Design Studio", href: "/designs" },
  lights: { label: "Holiday lights", href: "/lights" },
  livemap: { label: "Live map", href: "/live-map" },
  team: { label: "Team", href: "/team" },
  chat: { label: "Chat", href: "/chat" },
  expenses: { label: "Expenses", href: "/expenses" },
  finances: { label: "Finances", href: "/finances" },
  settings: { label: "Settings", href: "/settings" },
};

export const MAX_TABS = 5;
export const DEFAULT_TABS = ["dashboard", "today", "schedule", "customers"];

export { THEMES };

export const DEFAULT_SETTINGS = { theme: "default", bottomTabs: DEFAULT_TABS, weatherCity: "", celebrationSounds: true, pullWho: true, designKeepInside: true, designAiLook: "whole", designAutoAi: true, designPropertyLook: "crop", designEqAsk: true };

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
    pullWho: !(s && s.pullWho === false), // this device only (pull down for Who's working)
    designKeepInside: !(s && s.designKeepInside === false), // (older setting, replaced by designAiLook)
    designAiLook: s && s.designAiLook === "inside" ? "inside" : "whole", // this device only: AI render look
    designAutoAi: !(s && s.designAutoAi === false), // this device only: start the AI render when AI render opens
    designPropertyLook: s && ["fade", "blank"].includes(s.designPropertyLook) ? s.designPropertyLook : "crop", // outside the property
    designEqAsk: !(s && s.designEqAsk === false), // this device: ask which equipment as things are placed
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
        pullWho: (readLocal(userId) || {}).pullWho !== false,
        designKeepInside: (readLocal(userId) || {}).designKeepInside !== false,
        designAiLook: (readLocal(userId) || {}).designAiLook === "inside" ? "inside" : "whole",
        designAutoAi: (readLocal(userId) || {}).designAutoAi !== false,
        designPropertyLook: ["fade", "blank"].includes((readLocal(userId) || {}).designPropertyLook) ? readLocal(userId).designPropertyLook : "crop",
        designEqAsk: (readLocal(userId) || {}).designEqAsk !== false,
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

export const THEME_EVENT = "crewly:theme";

// Put the theme on <html> (class, data-themed and CSS variables) so every screen uses it,
// remember it on this device, and tell anything listening (the backdrop) to redraw.
export function applyTheme(key, { remember = true } = {}) {
  if (typeof document === "undefined") return;
  const t = themeOf(key);
  const shown = PUBLIC_PATH.test(window.location.pathname) ? themeOf("default") : t;
  const el = document.documentElement;
  for (const x of THEMES) el.classList.remove(`theme-${x.key}`);
  el.classList.add(`theme-${shown.key}`);
  if (shown.key === "default") el.removeAttribute("data-themed");
  else el.setAttribute("data-themed", "");
  for (const [name, value] of Object.entries(shown.vars)) el.style.setProperty(`--${name}`, value);
  if (remember) {
    try {
      localStorage.setItem("last_theme", t.key);
    } catch {}
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { theme: shown.key } }));
}
