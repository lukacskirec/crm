// Plans, services and tools: decides what each company sees.
//
// - Developer mode (companies.dev_mode, set only in Supabase) unlocks everything for every service.
//   Developers can preview what a customer on any plan sees (saved on this device).
// - A company's services (picked in onboarding, changeable in Settings) decide service-specific
//   tools, like sprinkler designs for landscaping.
// - A company's tools (also picked in onboarding) hide pages they don't use.
// - The plan decides which tools are unlocked and how many people can be on the team.
import { SERVICES } from "@/lib/services";

export const PLANS = [
  {
    key: "starter",
    label: "Starter",
    seats: 1,
    blurb: "For solo operators",
    perks: ["Clients, quotes and jobs", "Schedule and Today view", "Invoices", "1 person"],
  },
  {
    key: "pro",
    label: "Pro",
    seats: 5,
    blurb: "For a small crew",
    perks: ["Everything in Starter", "Door-to-door map", "Two-way texting", "Sprinkler designs", "Up to 5 people"],
  },
  {
    key: "business",
    label: "Business",
    seats: Infinity,
    blurb: "For multiple crews",
    perks: ["Everything in Pro", "Live crew map", "Unlimited people"],
  },
];
export const PLAN_BY_KEY = Object.fromEntries(PLANS.map((p) => [p.key, p]));
const RANK = { starter: 0, pro: 1, business: 2 };

// Tools a plan unlocks. `plan` = lowest plan that has it.
// `feature` = onboarding tool switch that turns it on/off. `services` = only for these services.
export const TOOLS = {
  map: { label: "Door-to-door map", plan: "pro", feature: "door_to_door" },
  livemap: { label: "Live crew map", plan: "business" },
  doorstats: { label: "Door stats", plan: "pro", feature: "door_to_door" },
  texting: { label: "Two-way texting", plan: "pro" },
  inbox: { label: "Texting inbox", plan: "pro" },
  designs: { label: "Sprinkler designs", plan: "pro", services: ["landscaping", "lawn_mowing"] },
  lights: { label: "Holiday lights", services: ["holiday_lighting"] },
  quotes: { label: "Quotes", feature: "quotes" },
  invoices: { label: "Invoices", feature: "invoicing" },
};

// Tool switches people can flip in Settings (same keys onboarding saves).
export const FEATURE_SWITCHES = [
  { key: "door_to_door", label: "Door-to-door map" },
  { key: "quotes", label: "Quotes" },
  { key: "invoicing", label: "Invoicing" },
];
const ALL_FEATURES = ["door_to_door", "quotes", "scheduling", "invoicing", "recurring", "client_portal"];

const PREVIEW_KEY = "crewly_plan_preview";
export function readPreview() {
  try {
    return localStorage.getItem(PREVIEW_KEY) || "";
  } catch {
    return "";
  }
}
export function writePreview(plan) {
  try {
    if (plan) localStorage.setItem(PREVIEW_KEY, plan);
    else localStorage.removeItem(PREVIEW_KEY);
  } catch {}
}

// What this account can see. `preview` (developers only) = act like a customer on that plan.
export function accessFor(account, preview = "") {
  const company = account && account.company;
  const local = !account || account.mode === "local";
  // dev_mode missing = 016_plans.sql not run yet: keep everything on.
  const devAccount = local || !!(company && (company.dev_mode || company.dev_mode === undefined));
  const previewing = devAccount && PLAN_BY_KEY[preview] ? preview : "";
  const dev = devAccount && !previewing;

  const plan = dev ? "business" : previewing || (company && PLAN_BY_KEY[company.plan] ? company.plan : "starter");
  const chosenServices = (company && company.services) || [];
  const chosenFeatures = company && Array.isArray(company.features) && company.features.length ? company.features : ALL_FEATURES;
  const services = dev || chosenServices.length === 0 ? SERVICES.map((s) => s.key) : chosenServices;
  const features = dev ? ALL_FEATURES : chosenFeatures;

  // "on", "locked" (needs a bigger plan) or "hidden" (not for their services / switched off)
  function state(key) {
    const t = TOOLS[key];
    if (!t || dev) return "on";
    if (t.services && !t.services.some((s) => services.includes(s))) return "hidden";
    if (t.feature && !features.includes(t.feature)) return "hidden";
    if (t.plan && RANK[plan] < RANK[t.plan]) return "locked";
    return "on";
  }

  return {
    dev,
    devAccount,
    previewing,
    plan,
    planInfo: PLAN_BY_KEY[plan],
    seats: dev ? Infinity : PLAN_BY_KEY[plan].seats,
    services,
    chosenServices,
    chosenFeatures,
    state,
    can: (key) => state(key) === "on",
    needs: (key) => (TOOLS[key] && TOOLS[key].plan ? PLAN_BY_KEY[TOOLS[key].plan] : null),
  };
}

// Services to show in pickers (door map pins, quote chips).
export function offeredServices(account) {
  const keys = accessFor(account, readPreview()).services;
  return SERVICES.filter((s) => keys.includes(s.key));
}
