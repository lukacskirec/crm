// Every Crewly theme in one place. To add a theme: add one entry here, plus its art
// (an SVG scene in components/ThemeBackdrop.jsx, or a picture at public/themes/<key>.jpg).
//
//   key        stored in user_settings.theme and on the device
//   label/hint shown in Settings
//   backdrop   "sky" (time-of-day sky, the default look), "neon", "storm", or "image"
//   image      for backdrop "image": path under /public, e.g. "/themes/lawn.jpg"
//   thumb      small copy of the picture for the Settings preview
//   Picture themes use photo(...) below: one line plus public/themes/<key>.webp and <key>-thumb.webp
//   vars       colours used everywhere (buttons, links, active tabs, cards, headings)
//
// Pure data, no browser or database code, so the <head> script can use it too.

const BASE = {
  blue: "#3b82f6", // main accent: buttons, toggles, badges, active items
  "accent-rgb": "59,130,246", // same colour as r,g,b for soft glows
  "accent-2": "#93c5fd", // active bottom-bar tab, highlights
  link: "#93c5fd", // links and small accent text
  "grad-a": "#3b82f6", // icon / button gradients
  "grad-b": "#8b5cf6",
  glass: "rgba(11, 18, 32, 0.9)", // sheets and floating panels (map controls, popups)
  "card-tint": "rgba(255, 255, 255, 0)", // extra tint behind cards over a picture or scene
  "card-border": "rgba(255, 255, 255, 0.12)",
  "heading-glow": "none",
  "text-shadow": "none", // extra shadow on text that sits straight on a picture
  "card-blur": "6px", // frosted-glass blur behind cards
};

// Picture themes: one line each. Colours are picked from the picture.
function photo(key, label, hint, [main, rgb, second, link, gradB, glass]) {
  return {
    key, label, hint,
    backdrop: "image",
    image: `/themes/${key}.webp`,
    thumb: `/themes/${key}-thumb.webp`,
    vars: {
      ...BASE,
      blue: main,
      "accent-rgb": rgb,
      "accent-2": second,
      link,
      "grad-a": main,
      "grad-b": gradB,
      glass,
      "card-tint": "rgba(8, 10, 22, 0.5)",
      "card-blur": "16px",
      "text-shadow": "0 1px 2px rgba(0,0,0,.9), 0 0 12px rgba(0,0,0,.55)",
      "card-border": `rgba(${rgb}, 0.35)`,
      "heading-glow": "0 1px 3px rgba(0,0,0,.9), 0 0 16px rgba(0,0,0,.6)",
    },
  };
}

export const THEMES = [
  {
    key: "default",
    label: "Default",
    hint: "Sky that changes with the time of day",
    backdrop: "sky",
    vars: BASE,
  },
  {
    key: "neon",
    label: "Neon Nights",
    hint: "80s sunset, palm trees and a neon grid",
    backdrop: "neon",
    vars: {
      ...BASE,
      blue: "#ff2e88",
      "accent-rgb": "255,46,136",
      "accent-2": "#2de2e6",
      link: "#67e8f9",
      "grad-a": "#ff2e88",
      "grad-b": "#a855f7",
      glass: "rgba(28, 6, 44, 0.88)",
      "card-tint": "rgba(12, 8, 30, 0.62)",
      "card-border": "rgba(45, 226, 230, 0.35)",
      "heading-glow": "0 0 10px rgba(255,46,136,.85), 0 0 26px rgba(255,46,136,.5)",
    },
  },
  {
    key: "storm",
    label: "Storm Drop",
    hint: "Electric storm sky and floating islands",
    backdrop: "storm",
    vars: {
      ...BASE,
      blue: "#7c3aed",
      "accent-rgb": "124,58,237",
      "accent-2": "#fcd34d",
      link: "#fcd34d",
      "grad-a": "#7c3aed",
      "grad-b": "#f59e0b",
      glass: "rgba(30, 11, 75, 0.88)",
      "card-tint": "rgba(12, 8, 30, 0.62)",
      "card-border": "rgba(252, 211, 77, 0.35)",
      "heading-glow": "0 3px 0 rgba(30,11,75,.8), 0 0 18px rgba(252,211,77,.35)",
    },
  },
  photo("cosmos", "Cosmos", "Purple and gold nebula with planets",
    ["#a855f7", "168,85,247", "#fbbf24", "#5eead4", "#14b8a6", "rgba(26, 12, 48, 0.9)"]),
  photo("synthwave", "Synthwave", "Neon grid racing into a striped sun",
    ["#ec4899", "236,72,153", "#22d3ee", "#67e8f9", "#8b5cf6", "rgba(36, 8, 48, 0.9)"]),
  photo("rain-city", "Rain City", "Rainy future city with glowing signs",
    ["#06b6d4", "6,182,212", "#e879f9", "#67e8f9", "#a855f7", "rgba(10, 14, 40, 0.9)"]),
  photo("beach", "Paradise", "Palm trees and a tropical sunset",
    ["#14b8a6", "20,184,166", "#fb923c", "#5eead4", "#f97316", "rgba(12, 32, 40, 0.9)"]),
  photo("haunted", "Haunted", "Full moon, fog and jack-o'-lanterns",
    ["#f97316", "249,115,22", "#fde68a", "#fdba74", "#facc15", "rgba(24, 18, 14, 0.92)"]),
  photo("summit", "Summit", "Snowy peaks at first light",
    ["#3b82f6", "59,130,246", "#c4b5fd", "#bfdbfe", "#a78bfa", "rgba(16, 22, 48, 0.9)"]),
  photo("holiday", "Holiday Lights", "Snowy trees wrapped in warm lights",
    ["#dc2626", "220,38,38", "#fbbf24", "#fcd34d", "#16a34a", "rgba(10, 20, 30, 0.92)"]),
  photo("night-drive", "Night Drive", "Palm-lined hills above the city at night",
    ["#ef4444", "239,68,68", "#e879f9", "#f9a8d4", "#c026d3", "rgba(14, 12, 30, 0.92)"]),
  photo("sky-islands", "Sky Islands", "Floating islands under a storm sky",
    ["#8b5cf6", "139,92,246", "#22d3ee", "#a5f3fc", "#3b82f6", "rgba(24, 14, 56, 0.9)"]),
];

export const THEME_BY_KEY = Object.fromEntries(THEMES.map((t) => [t.key, t]));
export const DEFAULT_THEME = "default";

export function themeOf(key) {
  return THEME_BY_KEY[key] || THEME_BY_KEY[DEFAULT_THEME];
}

// Pages customers see (the quote link) always use the company's default look.
export const PUBLIC_PATH = /^\/(q\/|book\/|card\/|privacy$|terms$|$)/;

// Tiny script for <head>: paints the saved theme before the page shows, so there's
// no flash of the default look. Kept self-contained (runs before React loads).
export function themeBootScript() {
  const map = Object.fromEntries(THEMES.map((t) => [t.key, t.vars]));
  return `(function(){try{var m=${JSON.stringify(map)};var k=localStorage.getItem("last_theme")||"default";if(/^\\/q\\//.test(location.pathname)||!m[k])k="default";var h=document.documentElement;h.classList.add("theme-"+k);if(k!=="default")h.setAttribute("data-themed","");var v=m[k];for(var n in v)h.style.setProperty("--"+n,v[n]);}catch(e){}})();`;
}
