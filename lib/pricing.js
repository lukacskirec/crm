// Price book: each business sets its own prices per service (per pane, per foot, by house size...).
// Used by the online booking page for instant prices. The same math runs in the database
// (price_service in 045_pricing_booking.sql) so a booking's price can't be changed by the browser.
import { supabase } from "@/lib/supabase";
import { SERVICES } from "@/lib/services";

export const uid = () => Math.random().toString(36).slice(2, 9);

export const ITEM_TYPES = [
  { key: "per", label: "Per unit", hint: "Price × how many (panes, feet, sq ft…)" },
  { key: "choice", label: "Pick one", hint: "Sizes or packages, each with a price" },
  { key: "fixed", label: "Flat fee", hint: "Always added (trip charge, setup…)" },
];

const per = (label, unit, price, extra = {}) => ({ id: uid(), type: "per", label, unit, price, ...extra });
const choice = (label, options) => ({ id: uid(), type: "choice", label, options: options.map(([l, p]) => ({ id: uid(), label: l, price: p })) });
const fixed = (label, price) => ({ id: uid(), type: "fixed", label, price });
const addon = (label, price) => ({ id: uid(), label, price });

// Starting prices for each service, so nobody starts from a blank page. Owners change them.
export function starterFor(key) {
  switch (key) {
    case "window_cleaning":
      return { minimum: 150, description: "Streak-free glass, frames and sills wiped.", items: [per("How many windows (panes)?", "panes", 6, { max: 200 }), choice("Inside, outside or both?", [["Outside only", 0], ["Inside + outside", 90]])], addons: [addon("Screen cleaning", 40), addon("Track detailing", 35), addon("Skylights", 25)] };
    case "gutter_cleaning":
      return { minimum: 140, description: "Gutters scooped by hand and downspouts flushed.", items: [choice("How many storeys?", [["1 storey", 140], ["2 storeys", 190], ["3 storeys", 260]]), per("Extra gutter length (feet, past 150)", "ft", 1.25, { max: 1000 })], addons: [addon("Downspout flush", 45), addon("Roof debris blow-off", 60)] };
    case "pressure_washing":
      return { minimum: 180, description: "Surface cleaner, no streaks.", items: [per("Driveway / patio size (sq ft)", "sq ft", 0.3, { max: 10000 }), choice("House siding?", [["No siding", 0], ["Bungalow", 250], ["2 storey", 375]])], addons: [addon("Sealing", 180), addon("Walkway", 60)] };
    case "irrigation":
      return { minimum: 90, description: "Startups, blowouts and repairs.", items: [choice("What do you need?", [["Spring start-up", 90], ["Fall blowout / winterize", 85], ["Repair visit", 110]]), per("How many zones?", "zones", 8, { max: 40 })], addons: [addon("Rain sensor", 75), addon("Backflow test", 95)] };
    case "lawn_mowing":
      return { minimum: 45, description: "Cut, trim and blow.", items: [choice("Lot size", [["Small (under 5,000 sq ft)", 45], ["Medium (5–10,000 sq ft)", 60], ["Large (10,000+ sq ft)", 85]])], addons: [addon("Edging", 15), addon("Bagging clippings", 10)] };
    case "landscaping":
      return { mode: "estimate", estimatePrompt: "Tell us about the project: what you'd like done, rough size, any photos you can text us later.", minimum: 300, description: "Garden beds, mulch and cleanups.", items: [per("Mulch (yards)", "yards", 95, { max: 100 }), choice("Cleanup size", [["None", 0], ["Small yard", 250], ["Large yard", 450]])], addons: [addon("Weed barrier", 120), addon("Edging install", 200)] };
    case "holiday_lighting":
      return { minimum: 450, description: "Install, take down and storage.", items: [per("Roofline (feet)", "ft", 6, { max: 2000 }), per("Trees or bushes wrapped", "trees", 75, { max: 50 })], addons: [addon("Takedown & storage", 250), addon("Timer", 40)] };
    case "snow_removal":
      return { minimum: 50, description: "Per visit, plowed and shovelled.", items: [choice("Driveway size", [["1–2 cars", 50], ["3–4 cars", 70], ["5+ cars", 100]])], addons: [addon("Walkway shovelling", 15), addon("Salt", 12)] };
    default:
      return { mode: "estimate", estimatePrompt: "Tell us what you need done.", minimum: 0, description: "", items: [fixed("Service", 150)], addons: [] };
  }
}

export const DEFAULT_BOOKING = {
  on: false,
  intro: "Pick your services, get your price right now, and choose a day.",
  leadDays: 2,
  days: [1, 2, 3, 4, 5, 6],
  windows: ["Morning (8–12)", "Afternoon (12–5)"],
  perWindow: 1,
  showPrices: true,
};

export function serviceLabel(key, svc) {
  return (svc && svc.label) || (SERVICES.find((s) => s.key === key) || {}).label || key;
}

// Price of one service for the answers given (mirrors price_service in SQL).
export const isEstimate = (svc) => !!svc && svc.mode === "estimate";
export const ESTIMATE_PROMPT = "Tell us about the job: what you'd like done and roughly how big it is.";

export function priceService(svc, answers = {}, addons = []) {
  if (isEstimate(svc)) return { total: 0, raw: 0, minApplied: false, estimate: true };
  let total = 0;
  for (const it of svc.items || []) {
    if (it.type === "fixed") total += Number(it.price) || 0;
    else if (it.type === "per") {
      const max = it.max ? Number(it.max) : 100000;
      const qty = Math.max(0, Math.min(Number(answers[it.id]) || 0, max));
      total += qty * (Number(it.price) || 0);
    } else if (it.type === "choice") {
      const o = (it.options || []).find((x) => x.id === answers[it.id]);
      if (o) total += Number(o.price) || 0;
    }
  }
  for (const a of svc.addons || []) if (addons.includes(a.id)) total += Number(a.price) || 0;
  const min = Number(svc.minimum) || 0;
  return { total: Math.round(Math.max(total, min) * 100) / 100, raw: Math.round(total * 100) / 100, minApplied: min > 0 && total < min };
}

export const money = (n, currency = "CAD") =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency, minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(Number(n) || 0);

export function slugify(s) {
  return (s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

// ---------- load / save ----------
export async function loadPricing(account) {
  const company_id = account.company.id;
  const { data, error } = await supabase.from("company_settings").select("pricing").eq("company_id", company_id).maybeSingle();
  if (error && /pricing/.test(error.message || "")) return { missing: true };
  const pricing = (data && data.pricing) || {};
  return {
    services: pricing.services || {},
    booking: { ...DEFAULT_BOOKING, ...(pricing.booking || {}) },
    slug: account.company.booking_slug || "",
  };
}

export async function savePricing(account, { services, booking, slug }) {
  const company_id = account.company.id;
  const { error } = await supabase.from("company_settings").upsert({ company_id, pricing: { services, booking }, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
  if (error) return error.message;
  if (slug !== undefined && slug !== (account.company.booking_slug || "")) {
    const { error: e2 } = await supabase.from("companies").update({ booking_slug: slug || null }).eq("id", company_id);
    if (e2) return /duplicate|unique/i.test(e2.message) ? "That link is taken by another business. Try a different one." : e2.message;
  }
  return null;
}

// Copy text, with a fallback for browsers/apps that block the clipboard API.
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
