// Design Studio types. "sprinkler" is the original layout editor; the others share one drawing studio
// (components/designs/PhotoStudio.jsx): draw areas, lines and items on a photo, then the AI renders 3 options.
// A design's type is kept in design.data.studio (no database update needed); designs without one are sprinkler layouts.

import { whereWords, overlaps } from "@/lib/studioGeo";
export const STUDIO_KEYS = ["sprinkler", "landscape", "fencedeck", "christmas"];
export const studioOf = (d) => {
  const k = (d && (d.kind || (d.data && d.data.studio))) || "sprinkler";
  return STUDIO_KEYS.includes(k) ? k : "sprinkler";
};

// shape kinds: area (tap points around it, filled), line (tap points along it), point (tap to place), pen (freehand)
const opt = (key, label, options, extra = {}) => ({ key, label, options, ...extra });
const COLOURS_PAVER = ["Charcoal", "Grey blend", "Tan / beige", "Red blend"];
const RAILINGS = ["Black aluminium", "Glass", "Wrought iron", "Wood"];
const LIGHT = ["Warm white", "Cool white", "Colour"];

export const STUDIOS = {
  sprinkler: {
    key: "sprinkler", label: "Sprinkler layout", short: "Sprinkler", blurb: "Heads, zones, pipes and coverage on a photo or satellite view",
    defaultName: "Sprinkler layout",
  },
  landscape: {
    key: "landscape", label: "Landscaping design", short: "Landscaping", blurb: "Interlocking, steps, railings, plants and gardens, landscape lighting",
    defaultName: "Landscape design", defaultTime: "day",
    groups: [
      { label: "Interlocking", tools: ["patio", "walkway", "ramp", "border"] },
      { label: "Steps & railings", tools: ["steps", "railing"] },
      { label: "Plants & gardens", tools: ["garden", "mulch", "sod", "edging", "tree"] },
      { label: "Lighting", tools: ["light"] },
      { label: "Walls", tools: ["retwall", "wall"] },
      { label: "More", tools: ["firepit", "pergola", "kitchen", "hottub"] },
    ],
    tools: {
      patio: { label: "Patio / interlock", shape: "area", color: "#a8a29e", unit: "sq ft",
        styles: [opt("paver", "Paver style", ["Classic paver", "Large slab", "Natural stone look", "Cobble"]), opt("colour", "Colour", COLOURS_PAVER), opt("pattern", "Pattern", ["Herringbone", "Running bond", "Random"]), opt("border", "Border", ["Soldier course", "Contrast colour", "None"])] },
      walkway: { label: "Walkway / path", shape: "area", color: "#d6d3d1", unit: "sq ft",
        styles: [opt("paver", "Paver style", ["Classic paver", "Large slab", "Natural stone look", "Stepping stones"]), opt("colour", "Colour", COLOURS_PAVER), opt("pattern", "Pattern", ["Herringbone", "Running bond", "Random"])] },
      ramp: { label: "Wheelchair ramp", shape: "area", color: "#5eead4", unit: "sq ft", ramp: true,
        styles: [opt("paver", "Surface", ["Classic paver", "Large slab", "Natural stone look"]), opt("colour", "Colour", COLOURS_PAVER), opt("slope", "Slope", ["Gentle (1:15)", "Standard (1:12)"]), opt("rails", "Handrails", ["Both sides", "One side", "None"]), opt("landing", "Flat landing at the top", ["Yes", "No"]), opt("edge", "Edges", ["Low curb edge", "Flush with the ground"])] },
      border: { label: "Driveway border", shape: "line", color: "#78716c", unit: "linear ft", width: 10,
        styles: [opt("colour", "Colour", COLOURS_PAVER), opt("rows", "Rows", ["1 row", "2 rows", "3 rows"])] },
      steps: { label: "Steps", shape: "steps", color: "#f59e0b", unit: "steps",
        styles: [opt("count", "Number of steps", ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]), opt("material", "Material", ["Interlock", "Natural stone", "Armour stone"]), opt("lights", "Step lights", ["On", "Off"]), opt("width", "Width", ["Standard", "Narrow", "Wide"])] },
      railing: { label: "Railing", shape: "line", color: "#111827", unit: "linear ft", width: 6,
        styles: [opt("style", "Style", RAILINGS), opt("height", "Height", ["36 in", "42 in"])] },
      garden: { label: "Garden bed", shape: "area", color: "#16a34a", unit: "sq ft",
        styles: [opt("planting", "Planting", ["Low maintenance", "Colourful perennials", "Modern grasses", "Shrubs"]), opt("edging", "Edging", ["None", "Steel", "Stone"]), opt("mulch", "Mulch", ["Black", "Brown", "Red", "None"])] },
      mulch: { label: "Mulch / river rock", shape: "area", color: "#92400e", unit: "sq ft",
        styles: [opt("cover", "Cover", ["Black mulch", "Brown mulch", "Red mulch", "River rock", "White stone"])] },
      sod: { label: "New sod", shape: "area", color: "#4ade80", unit: "sq ft", styles: [], hatch: true },
      edging: { label: "Edging", shape: "line", color: "#57534e", unit: "linear ft", width: 5,
        styles: [opt("type", "Type", ["Steel", "Stone", "Interlock", "Plastic"])] },
      tree: { label: "Tree / shrub", shape: "point", color: "#15803d", unit: "each", icon: "tree",
        styles: [opt("kind", "Kind", ["Tree", "Evergreen", "Shrub", "Ornamental grass"]), opt("size", "Size", ["Small", "Medium", "Large"])] },
      light: { label: "Light", shape: "point", color: "#facc15", unit: "each", icon: "light",
        styles: [opt("fixture", "Fixture", ["Path light", "Step light", "Wall / sconce", "Up-light on tree", "Under-cap light", "String lights"]), opt("colour", "Light", LIGHT)] },
      retwall: { label: "Retaining wall", shape: "line", color: "#57534e", unit: "linear ft", width: 11, retaining: true,
        styles: [opt("height", "Height", ["1 ft", "2 ft", "3 ft", "4 ft", "5 ft", "6 ft"]), opt("block", "Block style", ["Allan Block", "Armour stone", "Natural stone", "Timber", "Poured concrete", "Unilock / Permacon style blocks"]),
          opt("colour", "Colour", ["Grey blend", "Charcoal", "Tan / beige", "Brown blend", "Natural stone colours"]), opt("caps", "Caps", ["On", "Off"]), opt("tiers", "Tiers", ["1 tier", "2 tiers", "3 tiers"]), opt("caplights", "Cap lights", ["Off", "On"])] },
      wall: { label: "Garden wall", shape: "line", color: "#6b7280", unit: "linear ft", width: 9,
        styles: [opt("material", "Material", ["Wall block", "Armour stone", "Natural stone"]), opt("height", "Height", ["1 ft", "2 ft", "3 ft", "4 ft"]), opt("caps", "Cap lights", ["Off", "On"])] },
      firepit: { label: "Fire pit", shape: "point", color: "#ea580c", unit: "each", icon: "fire",
        styles: [opt("shape", "Shape", ["Round", "Square"]), opt("fuel", "Fuel", ["Wood burning", "Gas"])] },
      pergola: { label: "Pergola", shape: "area", color: "#a16207", unit: "each",
        styles: [opt("material", "Material", ["Wood", "Black aluminium", "Louvred"])] },
      kitchen: { label: "Outdoor kitchen", shape: "area", color: "#475569", unit: "each",
        styles: [opt("style", "Style", ["Stone", "Modern", "BBQ island"])] },
      hottub: { label: "Hot tub", shape: "area", color: "#0ea5e9", unit: "each",
        styles: [opt("shape", "Shape", ["Square", "Round", "Rectangle"]), opt("size", "Size", ["Small (2–4 people)", "Medium (5–6 people)", "Large (7+ people)"]), opt("setting", "Setting", ["On the patio", "Sunken / built in", "Raised on the deck"])] },
    },
  },
  fencedeck: {
    key: "fencedeck", label: "Fence & deck", short: "Fence & deck", blurb: "Fences and gates, decks, stairs, railings and skirting",
    defaultName: "Fence & deck", defaultTime: "day",
    groups: [
      { label: "Fence", tools: ["fence", "gate"] },
      { label: "Deck", tools: ["deck", "stairs", "railing", "skirting"] },
      { label: "Extras", tools: ["pergola", "screen", "decklight"] },
    ],
    tools: {
      fence: { label: "Fence", shape: "line", color: "#b45309", unit: "linear ft", width: 8,
        styles: [opt("style", "Style", ["Wood privacy", "Horizontal modern", "Picket", "Black aluminium", "Chain link", "Vinyl"]), opt("height", "Height", ["4 ft", "5 ft", "6 ft", "7 ft"]), opt("finish", "Colour / stain", ["Natural", "Cedar tone", "Grey", "Black", "White"])] },
      gate: { label: "Gate", shape: "point", color: "#78350f", unit: "each", icon: "gate",
        styles: [opt("width", "Width", ["Single (4 ft)", "Double (8 ft+)"])] },
      deck: { label: "Deck", shape: "area", color: "#c2410c", unit: "sq ft",
        styles: [opt("material", "Material", ["Pressure-treated", "Cedar", "Composite"]), opt("colour", "Colour", ["Natural", "Brown", "Grey", "Dark walnut"]), opt("height", "Height", ["Ground level", "Raised (2–4 ft)", "Second storey"]), opt("levels", "Levels", ["1 level", "2 levels"])] },
      stairs: { label: "Stairs", shape: "steps", color: "#9a3412", unit: "steps",
        styles: [opt("count", "Number of steps", ["2", "3", "4", "5", "6", "7", "8", "9", "10"])] },
      railing: { label: "Railing", shape: "line", color: "#111827", unit: "linear ft", width: 6,
        styles: [opt("style", "Style", RAILINGS), opt("height", "Height", ["36 in", "42 in"])] },
      skirting: { label: "Skirting", shape: "line", color: "#57534e", unit: "linear ft", width: 6,
        styles: [opt("style", "Style", ["Lattice", "Horizontal boards", "Vertical boards"])] },
      pergola: { label: "Pergola", shape: "area", color: "#a16207", unit: "each",
        styles: [opt("material", "Material", ["Wood", "Black aluminium", "Louvred"])] },
      screen: { label: "Privacy screen", shape: "line", color: "#78716c", unit: "linear ft", width: 7,
        styles: [opt("style", "Style", ["Horizontal slats", "Lattice", "Frosted panels"])] },
      decklight: { label: "Deck light", shape: "point", color: "#facc15", unit: "each", icon: "light",
        styles: [opt("fixture", "Fixture", ["Post cap light", "Stair riser light", "Recessed deck light", "String lights"])] },
    },
  },
  christmas: {
    key: "christmas", label: "Christmas lights", short: "Christmas", blurb: "Rooflines, windows, wrapped trees, pathways and wreaths",
    defaultName: "Christmas lights", defaultTime: "night",
    groups: [
      { label: "House", tools: ["roofline", "window"] },
      { label: "Yard", tools: ["wrap", "pathway", "shrub", "wreath"] },
    ],
    tools: {
      roofline: { label: "Roofline / eaves", shape: "line", color: "#fde047", unit: "linear ft", width: 6, lights: true,
        styles: [opt("colour", "Colour", ["Warm white", "Cool white", "Multi-colour", "Red & white"]), opt("bulb", "Bulb", ["C9", "C7", "Mini", "Icicle"])] },
      window: { label: "Window / door", shape: "area", color: "#fde047", unit: "linear ft", lights: true, outline: true,
        styles: [opt("colour", "Colour", ["Warm white", "Cool white", "Multi-colour", "Red & white"]), opt("bulb", "Bulb", ["C9", "C7", "Mini"])] },
      wrap: { label: "Wrap tree / bush", shape: "point", color: "#f472b6", unit: "each", icon: "tree", lights: true,
        styles: [opt("colour", "Colour", ["Warm white", "Cool white", "Multi-colour", "Red & white"]), opt("size", "Size", ["Small bush", "Medium tree", "Large tree"])] },
      pathway: { label: "Pathway / stake lights", shape: "line", color: "#a5f3fc", unit: "linear ft", width: 5, lights: true,
        styles: [opt("colour", "Colour", ["Warm white", "Cool white", "Multi-colour", "Red & white"])] },
      shrub: { label: "Mini lights in shrubs", shape: "point", color: "#c4b5fd", unit: "each", icon: "sparkle", lights: true,
        styles: [opt("colour", "Colour", ["Warm white", "Cool white", "Multi-colour"])] },
      wreath: { label: "Wreath / garland", shape: "point", color: "#22c55e", unit: "each", icon: "wreath",
        styles: [opt("kind", "Kind", ["Wreath", "Garland"]), opt("lit", "Lit", ["Lit", "Not lit"])] },
    },
  },
};

// the colour map (image 3 for the AI): each kind of thing a solid, very different colour, with a name for the legend
export const MAP_COLORS = {
  landscape: {
    patio: ["#ff0000", "red"], walkway: ["#ff8c00", "orange"], ramp: ["#00b3b3", "teal"], border: ["#8b0000", "dark red"], steps: ["#ffd400", "yellow"], railing: ["#000000", "black"],
    garden: ["#8a2be2", "purple"], mulch: ["#8b4513", "brown"], sod: ["#00d000", "bright green"], edging: ["#505050", "dark grey"], tree: ["#004d00", "dark green"],
    light: ["#00d5ff", "light blue"], wall: ["#a0a0a0", "grey"], firepit: ["#ff40d0", "pink"], pergola: ["#d2b48c", "tan"], kitchen: ["#1e3aa8", "navy blue"],
    retwall: ["#00ffff", "cyan"], hottub: ["#0000ff", "blue"], item: ["#808000", "olive"],
  },
  fencedeck: {
    fence: ["#8b4513", "brown"], gate: ["#000000", "black"], deck: ["#ff0000", "red"], stairs: ["#ffd400", "yellow"], railing: ["#505050", "dark grey"],
    skirting: ["#a0a0a0", "grey"], pergola: ["#d2b48c", "tan"], screen: ["#8a2be2", "purple"], decklight: ["#00d5ff", "light blue"], item: ["#808000", "olive"],
  },
  christmas: {
    roofline: ["#ffd400", "yellow"], window: ["#ff8c00", "orange"], wrap: ["#ff40d0", "pink"], pathway: ["#00d5ff", "light blue"], shrub: ["#8a2be2", "purple"], wreath: ["#00a000", "green"], item: ["#808000", "olive"],
  },
};
export const mapColor = (kind, tool) => ((MAP_COLORS[kind] || {})[tool] || ["#ff0000", "red"]);
// soft areas never become hard surfaces; hard surfaces go only where drawn
export const SOFT_TOOLS = new Set(["sod", "garden", "mulch"]);
export const HARD_TOOLS = new Set(["patio", "walkway", "ramp", "border", "steps", "wall", "retwall", "kitchen", "firepit", "deck", "stairs", "hottub"]);

export const TIMES = { day: "Day", golden: "Golden hour", night: "Night (lights on)" };
// the 3 options the AI makes from one plan
export const VARIANTS = [
  { key: "a", label: "As drawn", line: "Follow the plan exactly as drawn, with the styles chosen: straight edges stay straight, curves stay curved." },
  { key: "b", label: "Clean & modern", line: "Same plan and same items, with a clean, crisp, modern take: tidy straight lines, a restrained palette, contemporary finishes." },
  { key: "c", label: "Curved", line: "Same plan and same items, with soft sweeping curves: give the edges of patios, walkways, garden beds, borders, walls and decks smooth flowing curves instead of straight lines and sharp corners, keeping them in the same places and about the same size." },
];

// plural names, for the counts the AI gets ("Garden beds: exactly 2")
const MANY = {
  patio: "Patio / interlock areas", walkway: "Walkways / paths", ramp: "Wheelchair ramps", border: "Driveway borders", steps: "Sets of steps", railing: "Railings",
  garden: "Garden beds", mulch: "Mulch / river rock areas", sod: "New sod areas", edging: "Edging runs", tree: "Trees / shrubs", light: "Lights",
  wall: "Garden walls", retwall: "Retaining walls", hottub: "Hot tubs", firepit: "Fire pits", pergola: "Pergolas", kitchen: "Outdoor kitchens",
  fence: "Fence runs", gate: "Gates", deck: "Decks", stairs: "Sets of stairs", skirting: "Skirting runs", screen: "Privacy screens", decklight: "Deck lights",
  roofline: "Roofline light runs", window: "Windows / doors outlined", wrap: "Wrapped trees / bushes", pathway: "Pathway light runs", shrub: "Shrubs with mini lights", wreath: "Wreaths / garland",
};
export const manyOf = (key, t) => MANY[key] || `${t.label}s`;
const ONE = { steps: "set of steps", stairs: "set of stairs", patio: "patio / interlock area", window: "window / door outlined", roofline: "roofline light run", pathway: "pathway light run", shrub: "shrub with mini lights", wrap: "wrapped tree / bush" };
export const oneOf = (key, t) => ONE[key] || t.label.toLowerCase();

// how many of each thing the plan has, and how many the designer wants (never fewer than drawn).
// extras: the details of the ones added with + (data.extras[tool] = [style, …]), defaults filled in.
export const defaultsOf = (t) => Object.fromEntries((t.styles || []).map((o) => [o.key, o.options[0]]));
export function studioCounts(design) {
  const kind = studioOf(design);
  const s = STUDIOS[kind];
  const d = design.data || {};
  const want = d.counts || {};
  return s.groups.flatMap((g) => g.tools).map((key) => {
    const t = s.tools[key];
    const items = (d.shapes || []).map((x, i) => [x, i + 1]).filter(([x]) => x.tool === key).map(([, n]) => n);
    const w = Math.max(items.length, Number(want[key]) || 0);
    const ex = ((d.extras || {})[key] || []);
    const extras = Array.from({ length: w - items.length }, (_, i) => ({ ...defaultsOf(t), ...(ex[i] || {}) }));
    return { key, label: manyOf(key, t), drawn: items.length, want: w, items, extras, tool: t };
  });
}
// has anything changed since the designer tapped Done? (counts, extras, every item and its details)
export function checkSig(design) {
  const d = design.data || {};
  return JSON.stringify([studioCounts(design).map((r) => [r.key, r.want, r.extras]), (d.shapes || []).map((x) => [x.id, x.tool, effStyle(x)])]);
}
// the short summary shown after Done: "1 set of steps · 3 steps · Armour stone · step lights on · Wide"
const short = (o, v) => (/^\d+$/.test(v) ? `${v} ${o.label.replace(/^Number of /i, "").toLowerCase()}` : /^(On|Off)$/.test(v) ? `${o.label.toLowerCase()} ${v.toLowerCase()}` : v);
export function checkSummary(design) {
  const d = design.data || {};
  return studioCounts(design).filter((r) => r.want > 0).map((r) => {
    const styles = [...(d.shapes || []).filter((x) => x.tool === r.key).map(effStyle), ...r.extras];
    const all = styles.map((st) => (r.tool.styles || []).map((o) => short(o, st[o.key] || o.options[0])).join(" · "));
    const one = all.every((x) => x === all[0]);
    return `${r.want} ${r.want === 1 ? oneOf(r.key, r.tool) : r.label.toLowerCase()}${all[0] ? (one ? ` · ${all[0]}` : " · details differ") : ""}`;
  });
}
// a thing's details in words, with labels, for the AI: "Number of steps: 3, Material: Armour stone, Step lights: On"
export function detailText(t, style) {
  return (t.styles || []).map((o) => `${o.label}: ${(style && style[o.key]) || o.options[0]}`).join(", ");
}
const nums = (a) => (a.length === 1 ? `item ${a[0]}` : `items ${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

export function blankStudioData(kind) {
  const s = STUDIOS[kind] || STUDIOS.landscape;
  return { studio: kind, zones: [], heads: [], parts: [], pipes: [], shapes: [], notes: "", time: s.defaultTime || "day", renders: {} };
}

export const toolOf = (kind, key) => ((STUDIOS[kind] || {}).tools || {})[key] || null;
export const PEN = { label: "Pen", shape: "pen", color: "#ef4444", unit: "", width: 6, styles: [] };
// "item": something named on a pencil drawing that isn't one of the studio's tools (house, shed, pool, fence…)
export const itemTool = (shape) => ({ label: (shape && shape.name) || "Item", shape: (shape && shape.form) || "area", color: "#64748b", unit: "", width: 6, styles: [], item: true });
export const toolFor = (kind, shape) => (shape.tool === "pen" ? PEN : shape.tool === "item" ? itemTool(shape) : toolOf(kind, shape.tool)) || PEN;

// ---------- steps drawn as lines: each line is one step edge; lines close together make one set ----------
// A set: { tool: "steps", lines: [[a, b], …] (bottom first), pts: its outline (for tapping and the label) }.
// Steps drawn before this (an area with "Number of steps") have no `lines` and behave as an area.
export const isStepSet = (s) => !!(s && Array.isArray(s.lines));
// how a shape behaves: point / line / area / pen, or "steps" for a set of step lines
export function shapeKind(kind, s) {
  if (isStepSet(s)) return "steps";
  const t = toolFor(kind, s);
  return t.shape === "steps" ? "area" : t.shape;
}
const mid = (l) => [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2];
const len = (l) => Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]);
// left end first, then bottom step first (largest y)
export function orderLines(lines) {
  return lines.map((l) => (l[0][0] <= l[1][0] ? l : [l[1], l[0]])).sort((a, b) => mid(b)[1] - mid(a)[1]);
}
export function setPts(lines) {
  if (!lines.length) return [];
  if (lines.length === 1) return [lines[0][0], lines[0][1]];
  const bottom = lines[0], top = lines[lines.length - 1];
  return [bottom[0], bottom[1], top[1], top[0]];
}
export const withLines = (shape, lines) => { const o = orderLines(lines); return { ...shape, lines: o, pts: setPts(o) }; };
// does a new step line belong to this set? Roughly parallel, and close to one of its lines.
export function joinsSet(set, line) {
  const m = mid(line), L = len(line);
  if (L < 1) return false;
  const a1 = Math.atan2(line[1][1] - line[0][1], line[1][0] - line[0][0]);
  return set.lines.some((l) => {
    const a2 = Math.atan2(l[1][1] - l[0][1], l[1][0] - l[0][0]);
    let da = Math.abs(a1 - a2) % Math.PI; da = Math.min(da, Math.PI - da);
    if (da > 0.45) return false; // ~25°
    const ll = len(l) || 1;
    const ux = (l[1][0] - l[0][0]) / ll, uy = (l[1][1] - l[0][1]) / ll;
    const t = ((m[0] - l[0][0]) * ux + (m[1] - l[0][1]) * uy) / ll; // along the line (0..1 = over it)
    const perp = Math.abs((m[0] - l[0][0]) * -uy + (m[1] - l[0][1]) * ux);
    return t > -0.35 && t < 1.35 && perp < Math.max(ll, L) * 0.7;
  });
}
// one more step on top (same spacing as the others), or remove the top one
export function addStepLine(set) {
  const ls = set.lines;
  const top = ls[ls.length - 1];
  let off;
  if (ls.length >= 2) { const a = mid(ls[ls.length - 2]), b = mid(top); off = [b[0] - a[0], b[1] - a[1]]; }
  else { const L = len(top) || 1; const ux = (top[1][0] - top[0][0]) / L, uy = (top[1][1] - top[0][1]) / L; off = [uy * L * 0.15, -ux * L * 0.15]; if (off[1] > 0) off = [-off[0], -off[1]]; }
  return withLines(set, [...ls, [[top[0][0] + off[0], top[0][1] + off[1]], [top[1][0] + off[0], top[1][1] + off[1]]]]);
}
export const removeStepLine = (set) => (set.lines.length > 1 ? withLines(set, set.lines.slice(0, -1)) : set);

// ---------- steps drawn as one box ----------
// A box set: { tool: "steps", box: [b0, b1, t1, t0] (bottom edge b0→b1, top edge t0→t1), lines (made from the box), pts = box }.
// The steps rise from the bottom edge to the top edge. Lines are worked out from the box and the number of steps.
export const isBoxSet = (s) => !!(s && Array.isArray(s.box) && s.box.length === 4);
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
export function boxLines(box, n) {
  const [b0, b1, t1, t0] = box;
  const c = Math.max(1, Math.min(15, Math.round(n) || 1));
  return Array.from({ length: c }, (_, i) => [lerp(b0, t0, i / c), lerp(b1, t1, i / c)]);
}
// any 4 corners (or a dragged rectangle) → a box with the bottom edge nearest the bottom of the picture
export function orientBox(pts) {
  const c = [pts.reduce((a, p) => a + p[0], 0) / 4, pts.reduce((a, p) => a + p[1], 0) / 4];
  const ring = [...pts].sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0])); // clockwise on screen
  let best = 0, bestY = -Infinity;
  for (let i = 0; i < 4; i++) { const m = (ring[i][1] + ring[(i + 1) % 4][1]) / 2; if (m > bestY) { bestY = m; best = i; } }
  const e0 = ring[best], e1 = ring[(best + 1) % 4], e2 = ring[(best + 2) % 4], e3 = ring[(best + 3) % 4];
  // bottom edge left to right; the top edge's matching corners
  return e0[0] <= e1[0] ? [e0, e1, e2, e3] : [e1, e0, e3, e2];
}
export const rectBox = (a, b) => orientBox([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]);
export function withBox(shape, box, count) {
  const n = Math.max(1, Math.min(15, Math.round(count ?? (shape.lines ? shape.lines.length : 3)) || 3));
  return { ...shape, box, lines: boxLines(box, n), pts: box };
}
// the other end is the bottom
export const flipBox = (shape) => withBox(shape, [shape.box[2], shape.box[3], shape.box[0], shape.box[1]], shape.lines.length);
export const setStepCount = (shape, n) => (isBoxSet(shape) ? withBox(shape, shape.box, n) : shape);
// the style the AI sees: a drawn set's step count comes from its lines
export const effStyle = (s) => (isStepSet(s) ? { ...(s.style || {}), count: String(s.lines.length) } : s.style || {});

// a shape in words, for the list, the AI and quotes: "Patio / interlock – Charcoal, Herringbone"
export function shapeText(kind, shape) {
  const t = toolFor(kind, shape);
  const vals = (t.styles || []).map((o) => shape.style && shape.style[o.key]).filter(Boolean);
  const name = t.label;
  return vals.length ? `${name} – ${vals.join(", ")}` : name;
}

// the written plan sent with the drawing
export function studioPrompt(design, variant, { time, map = false } = {}) {
  const kind = studioOf(design);
  const s = STUDIOS[kind];
  const d = design.data || {};
  const when = time || d.time || s.defaultTime || "day";
  const all = d.shapes || [];
  // keep each item's own number (the label on the pictures), even when plain pen marks are left out
  const shapes = all.map((x, i) => ({ x, i })).filter(({ x }) => x.tool !== "pen" || x.note);
  const name = (x) => toolFor(kind, x).label.toLowerCase();
  const lines = shapes.map(({ x, i }) => {
    const t = toolFor(kind, x);
    const sk = shapeKind(kind, x);
    const where = sk === "steps" && isBoxSet(x) ? `the box drawn for the steps: the steps rise from the bottom edge of the box (marked with a thick line and an arrow pointing up the steps) to the top edge`
      : sk === "steps" ? `the ${x.lines.length} drawn step ${x.lines.length === 1 ? "edge" : "edges"} (one line per step, bottom to top)` : sk === "area" ? "the filled area" : sk === "line" ? "the drawn line" : sk === "pen" ? "the red pen marks" : "the marked spot";
    const picked = x.style && Object.keys(x.style).length;
    const det = (t.styles || []).length ? (x.aiPick && !picked ? " (pick a fitting style and colour)" : ` (${sk === "steps" ? `${x.lines.length} ${x.lines.length === 1 ? "step" : "steps"}${isBoxSet(x) ? "" : " along the drawn edges"}, ` : ""}${detailText(sk === "steps" ? { ...t, styles: t.styles.filter((o) => o.key !== "count") } : t, x.style)}${t.retaining && (x.steps || []).length ? `, with ${wallSteps(x).length === 1 ? `a set of ${wallSteps(x)[0].count} steps` : `${wallSteps(x).length} sets of steps (${wallSteps(x).map((w) => w.count).join(", ")} steps)`} built into the wall where the short yellow bars cross it` : ""}${sizeWords(design, x)})`) : sizeWords(design, x) ? ` (${sizeWords(design, x).slice(2)})` : "";
    const pos = design.base ? ` Where: ${whereWords(design, i)}.` : "";
    const keep = t.item && x.keep ? " (already there: keep it as it is)" : "";
    return `${i + 1}. ${t.label}${keep}${det} at ${where} labelled ${i + 1}.${pos}${x.note ? ` Note: ${x.note}.` : ""}`;
  });
  const pens = (d.shapes || []).some((x) => x.tool === "pen" && !x.note);
  const counts = studioCounts(design).map((c) => (c.want === 0 ? `- ${c.label}: none. Do not add any.`
    : c.want === c.drawn ? `- ${c.label}: exactly ${c.want} (${nums(c.items)}).`
      : `- ${c.label}: ${c.drawn ? `${c.want} in total: the ${c.drawn} marked (${nums(c.items)}) plus ${c.want - c.drawn} more` : `exactly ${c.want}, not marked on the plan:`} placed sensibly near the other work${(c.tool.styles || []).length ? `. ${c.drawn ? "The added ones" : "Details"}: ${c.extras.map((e, i) => `${i + 1}) ${detailText(c.tool, e)}`).join("; ")}` : ""}.`));
  // overlaps: the item drawn later wins where two areas overlap
  const over = design.base ? overlaps(design).map((o) => `- Where item ${o.over + 1} (${name(all[o.over])}) and item ${o.under + 1} (${name(all[o.under])}) overlap, item ${o.over + 1} wins: that part is ${name(all[o.over])}, not ${name(all[o.under])}.`) : [];
  const soft = all.map((x, i) => ({ x, i })).filter(({ x }) => SOFT_TOOLS.has(x.tool));
  const hard = all.map((x, i) => ({ x, i })).filter(({ x }) => HARD_TOOLS.has(x.tool));
  const legend = map ? Object.entries(MAP_COLORS[kind] || {}).filter(([k]) => all.some((x) => x.tool === k)).map(([k, [, cname]]) => `${cname} = ${k === "item" ? [...new Set(all.filter((x) => x.tool === "item").map((x) => (x.name || "other item").toLowerCase()))].join(" / ") : toolFor(kind, { tool: k }).label.toLowerCase()}`) : [];
  const job = kind === "christmas" ? "professionally installed Christmas lights"
    : kind === "fencedeck" ? "a professionally built fence and / or deck"
      : "professional landscaping and hardscaping (interlock, steps, gardens and lighting)";
  const sk = d.sketch || null; // started from a pencil drawing
  const yard = sk && sk.yard === "front" ? "front yard" : sk && sk.yard === "back" ? "backyard" : "yard";
  const photo = !!(sk && sk.photo);
  const extras = !!(sk && sk.extras);
  const timeLine = when === "night"
    ? "Show it at night (dusk to dark), with every light drawn on the plan switched on and glowing realistically; the house is dim apart from its own normal lights."
    : when === "golden" ? "Show it at golden hour, warm low sunlight, with any landscape lights softly on." : "Show it in clear daylight.";
  const intro = !sk
    ? `Image 1 is a real photo of a client's property. Image 2 is the same photo with the plan drawn on it in coloured markings and numbered labels.${map ? " Image 3 is a flat colour map of the same plan, the same size and framing, with no photo: each kind of work is one solid colour and the numbers match the plan." : ""} Make a photo-real picture of the property after ${job}, built exactly where the plan shows.`
    : photo
      ? `Image 1 is a real photo of the client's ${yard}. Image 2 is the designer's hand-drawn pencil plan for this ${yard}, with each item coloured in and numbered.${map ? " Image 3 is a flat colour map of the same pencil plan (same framing as image 2): each kind of work is one solid colour and the numbers match." : ""} Make a photo-real picture of the ${yard} in image 1 after ${job}, laid out the way the pencil plan shows: each item in the same spot relative to the house, the fences and the other items, the same shape and about the same size.`
      : `Image 1 is a hand-drawn pencil plan of a client's ${yard}, usually drawn from above. Image 2 is the same drawing with each item coloured in and numbered.${map ? " Image 3 is a flat colour map of the same drawing: each kind of work is one solid colour and the numbers match." : ""} Turn the drawing into one photo-real picture of the finished ${yard} after ${job}, seen from a natural raised angle (about second-storey height, from the edge of the yard looking toward the house) so the whole layout shows. Keep every item in the same spot relative to the others, the same shape and about the same size as drawn.`;
  const sketchRules = !sk ? [] : [
    "- The drawing is a plan, not a picture to copy: no pencil lines, paper, writing, numbers or colours from it may show in the result.",
    ...(photo ? ["- Keep image 1's camera angle, the house, the fences and everything that isn't on the plan exactly as they are."] : ["- Make the house, fences and anything else marked \"keep\" look like a normal, tidy Ontario home and yard. Fill any part of the yard that isn't drawn with plain, healthy lawn."]),
    ...(extras ? ["- You may add tasteful plants, shrubs and finishing touches around the drawn items, but never any new hard surface, wall, step, structure or path."] : []),
  ];
  const walls = all.map((x, i) => [x, i]).filter(([x]) => x.tool === "retwall");
  return [
    intro,
    ...(map && legend.length ? [`Colour map key (image 3): ${legend.join(", ")}. ${d.sketch ? "White = nothing planned there." : "White = leave exactly as in image 1."} Small dots are single items (lights, trees and so on) at the dot. Use image 3 to see exactly where each area starts and stops.`] : []),
    "",
    "The plan:",
    ...(lines.length ? lines : ["(no items listed: follow the markings in image 2)"]),
    ...(pens ? ["Red freehand pen marks are extra notes from the designer: follow them sensibly."] : []),
    ...(d.notes ? [`Designer's notes: ${String(d.notes).slice(0, 600)}`] : []),
    "",
    "How many of each (exact, checked by the designer):",
    ...counts,
    "",
    ...(over.length ? ["Where areas overlap (the later item wins):", ...over, ""] : []),
    "Rules:",
    ...(soft.length ? [`- Soft ground stays soft: ${soft.map(({ x, i }) => `item ${i + 1} (${name(x)})`).join(", ")} must be grass, planting or mulch only. Never put a patio, walkway, path, interlock, pavers, stone, concrete, gravel or any hard surface on ${soft.length === 1 ? "it" : "them"}, not even partly.`] : []),
    ...(all.some((x) => x.tool === "ramp") ? [`- Wheelchair ramps (${all.map((x, i) => [x, i]).filter(([x]) => x.tool === "ramp").map(([, i]) => `item ${i + 1}`).join(", ")}): a smooth, continuous, gently sloped paved surface with NO steps anywhere on it, wide enough for a wheelchair (about 4 ft), at the slope chosen (1:15 is very gentle, 1:12 is the most a ramp can be). The high end meets the door, porch, deck or patio it leads to at the same level; the low end blends into the ground or path. Add sturdy handrails only where chosen, a flat landing at the top only where chosen, and keep it inside its drawn area.`] : []),
    ...(hard.length ? [`- Hard surfaces (${hard.map(({ x, i }) => `item ${i + 1} ${name(x)}`).join(", ")}) go only inside their own drawn areas. Do not make them bigger, do not extend them, and do not join them to anything else (the driveway, the sidewalk, the house, another path) unless the drawn area already touches it. Do not add any new path or walkway to connect things.`] : []),
    ...(walls.length ? [`- Retaining walls (${walls.map(([, i]) => `item ${i + 1}`).join(", ")}): a real retaining wall holding back soil at the height chosen. The ground is higher behind the wall and the wall face shows on the low side, in the block style and colour chosen. With 2 or 3 tiers, each tier steps back from the one below with a planted shelf between. Caps on top only where chosen. Where steps are built in, they cut through the wall as proper steps from the low side up to the high side.`] : []),
    ...(extras ? [] : ["- Add ONLY what is on the plan, in exactly the numbers above. Do not add any garden beds, plants, flowers, shrubs, trees, mulch, steps, walls, lights, patios, paths or anything else that isn't on the plan."]),
    "- Plants inside a marked garden bed are part of that bed. \"Trees / shrubs\" above means separate trees and shrubs outside the beds.",
    ...(sk ? sketchRules : [
      "- Everything that isn't marked stays exactly as it is in image 1: existing lawn stays lawn, bare areas stay bare.",
      "- Keep the house, roof, windows, doors, driveway, cars, neighbours and anything not marked exactly as in image 1, with the same camera angle, framing and size.",
    ]),
    "- Only change the marked areas. Nothing from the markings themselves (colours, outlines, numbers, labels) may show in the result.",
    "- The look of the option below changes the style only, never what is built or how many.",
    "- It must look like a real, high-quality professional install, with believable scale, materials and shadows.",
    `- ${timeLine}`,
    `- ${variant.line}`,
    "- No people, no text, no logos, no watermarks.",
  ].join("\n");
}

// ---------- sizes: measured on a satellite plan (base.ftPerPx), or typed in / read off a drawing (shape.size) ----------
const polyArea = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a) / 2; };
const polyLen = (pts, closed = false) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (closed && pts.length > 2) L += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]); return L; };
export const ftNum = (v) => { const m = String(v || "").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
// { ft, sqft, measured }: ft = length of a line (or around an area), sqft = an area's size
export function shapeSize(design, shape) {
  const kind = studioOf(design);
  const f = design.base && design.base.ftPerPx;
  const sk = shapeKind(kind, shape);
  const own = shape.size || {};
  let ft = num(own.ft), sqft = num(own.sqft), measured = false;
  if (f && (shape.pts || []).length >= 2) {
    if (ft == null && (sk === "line" || sk === "pen")) { ft = Math.round(polyLen(shape.pts) * f); measured = true; }
    if (sqft == null && sk === "area" && shape.pts.length >= 3) { sqft = Math.round(polyArea(shape.pts) * f * f); measured = true; }
  }
  return { ft, sqft, measured };
}
// steps built into a retaining wall: { t (0..1 along the wall), count }. Older ones were just t.
export const wallSteps = (x) => ((x && x.steps) || []).map((v) => (typeof v === "number" ? { t: v, count: 3 } : { t: Number(v.t) || 0, count: Math.max(1, Math.min(15, Number(v.count) || 3)) }));
// a retaining wall's face: length × height (all tiers together)
export function wallFace(design, shape) {
  const { ft } = shapeSize(design, shape);
  const h = ftNum((shape.style || {}).height || "1 ft") || 1;
  return ft ? Math.round(ft * h) : null;
}
const tiersOf = (shape) => ftNum((shape.style || {}).tiers || "1") || 1;
function sizeWords(design, x) {
  const { ft, sqft } = shapeSize(design, x);
  const bits = [];
  const wd = stepWidth(design, x);
  if (wd) bits.push(`about ${wd} ft wide`);
  if (sqft) bits.push(`about ${sqft} sq ft`);
  if (ft) bits.push(`about ${ft} ft long`);
  return bits.length ? `, ${bits.join(", ")}` : "";
}
// how wide a set of steps is (on a satellite plan): the bottom step's length
export function stepWidth(design, x) {
  const f = design.base && design.base.ftPerPx;
  if (!f || !isStepSet(x) || !x.lines.length) return null;
  const l = x.lines[0];
  return Math.round(Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]) * f);
}
// a point along a line: t from 0 (start) to 1 (end), and the direction there
export function pointAlong(pts, t) {
  const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let at = Math.max(0, Math.min(1, t)) * segs.reduce((a, b) => a + b, 0);
  for (let i = 0; i < segs.length; i++) {
    if (at <= segs[i] || i === segs.length - 1) {
      const k = segs[i] ? Math.min(1, at / segs[i]) : 0, a = pts[i], b = pts[i + 1];
      return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], dir: [(b[0] - a[0]) / (segs[i] || 1), (b[1] - a[1]) / (segs[i] || 1)] };
    }
    at -= segs[i];
  }
  return { p: pts[0], dir: [1, 0] };
}
// the closest point on a line to p, as t (0..1) and the distance
export function nearestAlong(pts, p) {
  const segs = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  const total = segs.reduce((a, b) => a + b, 0) || 1;
  let best = { t: 0, d: Infinity }, run = 0;
  for (let i = 0; i < segs.length; i++) {
    const a = pts[i], b = pts[i + 1], L = segs[i] || 1;
    const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L)));
    const q = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { t: (run + k * segs[i]) / total, d };
    run += segs[i];
  }
  return best;
}

// quote lines from a drawing-studio design (Add to quote → with the parts). price(description) → a price or "".
export function studioQuoteItems(design, price = () => "", uid = () => Math.random().toString(36).slice(2, 10)) {
  const kind = studioOf(design);
  if (kind === "sprinkler") return [];
  const service = kind === "christmas" ? "holiday_lighting" : "landscaping";
  const out = [];
  const add = (description, qty, unit, details = "") => {
    if (!(qty > 0)) return;
    const same = out.find((x) => x.description === description && x.unit === unit && x.details === details);
    if (same) { same.qty = Math.round((same.qty + qty) * 100) / 100; return; }
    out.push({ id: uid(), service, description, details, qty, unit, price: price(description) });
  };
  const notSized = (what) => `Size not measured on this picture: set the ${what}`;
  for (const x of (design.data && design.data.shapes) || []) {
    if (x.tool === "pen" || x.tool === "item") continue;
    const t = toolFor(kind, x);
    const name = shapeText(kind, x);
    const { ft, sqft } = shapeSize(design, x);
    if (t.retaining) {
      const st = x.style || {};
      const tiers = tiersOf(x);
      const h = st.height || "1 ft";
      add(name, ft || 1, ft ? "ft" : "each", ft ? `${h} high${tiers > 1 ? ` · ${tiers} tiers` : ""}` : notSized("length"));
      const face = wallFace(design, x);
      if (face) add("Retaining wall face", face, "sq ft", `${ft} ft × ${h} high`);
      if ((st.caps || "On") === "On") add("Wall caps", ft ? ft * tiers : 1, ft ? "ft" : "each", ft ? (tiers > 1 ? `${tiers} tiers` : "") : notSized("length"));
      for (const w of wallSteps(x)) add("Steps built into the retaining wall", 1, "each", `${w.count} ${w.count === 1 ? "step" : "steps"}`);
      if (st.caplights === "On") add("Wall cap lights", 1, "each", "Set how many");
      continue;
    }
    if (t.unit === "sq ft") add(name, sqft || 1, sqft ? "sq ft" : "each", sqft ? "" : notSized("sq ft"));
    else if (t.unit === "linear ft") add(name, ft || 1, ft ? "ft" : "each", ft ? "" : notSized("length"));
    else if (t.unit === "steps") { const wd = stepWidth(design, x); add(name, Number(effStyle(x).count) || 1, "steps", wd ? `about ${wd} ft wide` : ""); }
    else add(name, 1, "each", "");
  }
  // ones added with + on the check (not drawn): one line each, size to fill in
  for (const r of studioCounts(design)) for (const e of r.extras) add(shapeText(kind, { tool: r.key, style: e }), 1, "each", "Not drawn: placed by the AI");
  return out;
}
