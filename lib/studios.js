// Design Studio types. "sprinkler" is the original layout editor; the others share one drawing studio
// (components/designs/PhotoStudio.jsx): draw areas, lines and items on a photo, then the AI renders 3 options.
// A design's type is kept in design.data.studio (no database update needed); designs without one are sprinkler layouts.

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
      { label: "Interlocking", tools: ["patio", "walkway", "border"] },
      { label: "Steps & railings", tools: ["steps", "railing"] },
      { label: "Plants & gardens", tools: ["garden", "mulch", "sod", "edging", "tree"] },
      { label: "Lighting", tools: ["light"] },
      { label: "More", tools: ["wall", "firepit", "pergola", "kitchen"] },
    ],
    tools: {
      patio: { label: "Patio / interlock", shape: "area", color: "#a8a29e", unit: "sq ft",
        styles: [opt("paver", "Paver style", ["Classic paver", "Large slab", "Natural stone look", "Cobble"]), opt("colour", "Colour", COLOURS_PAVER), opt("pattern", "Pattern", ["Herringbone", "Running bond", "Random"]), opt("border", "Border", ["Soldier course", "Contrast colour", "None"])] },
      walkway: { label: "Walkway / path", shape: "area", color: "#d6d3d1", unit: "sq ft",
        styles: [opt("paver", "Paver style", ["Classic paver", "Large slab", "Natural stone look", "Stepping stones"]), opt("colour", "Colour", COLOURS_PAVER), opt("pattern", "Pattern", ["Herringbone", "Running bond", "Random"])] },
      border: { label: "Driveway border", shape: "line", color: "#78716c", unit: "linear ft", width: 10,
        styles: [opt("colour", "Colour", COLOURS_PAVER), opt("rows", "Rows", ["1 row", "2 rows", "3 rows"])] },
      steps: { label: "Steps", shape: "area", color: "#f59e0b", unit: "steps",
        styles: [opt("count", "Number of steps", ["1", "2", "3", "4", "5", "6"]), opt("material", "Material", ["Interlock", "Natural stone", "Armour stone"]), opt("lights", "Step lights", ["On", "Off"])] },
      railing: { label: "Railing", shape: "line", color: "#111827", unit: "linear ft", width: 6,
        styles: [opt("style", "Style", RAILINGS), opt("height", "Height", ["36 in", "42 in"])] },
      garden: { label: "Garden bed", shape: "area", color: "#16a34a", unit: "sq ft",
        styles: [opt("planting", "Planting", ["Low maintenance", "Colourful perennials", "Modern grasses", "Shrubs"])] },
      mulch: { label: "Mulch / river rock", shape: "area", color: "#92400e", unit: "sq ft",
        styles: [opt("cover", "Cover", ["Black mulch", "Brown mulch", "Red mulch", "River rock", "White stone"])] },
      sod: { label: "New sod", shape: "area", color: "#4ade80", unit: "sq ft", styles: [] },
      edging: { label: "Edging", shape: "line", color: "#57534e", unit: "linear ft", width: 5,
        styles: [opt("type", "Type", ["Steel", "Stone", "Interlock", "Plastic"])] },
      tree: { label: "Tree / shrub", shape: "point", color: "#15803d", unit: "each", icon: "tree",
        styles: [opt("kind", "Kind", ["Tree", "Evergreen", "Shrub", "Ornamental grass"]), opt("size", "Size", ["Small", "Medium", "Large"])] },
      light: { label: "Light", shape: "point", color: "#facc15", unit: "each", icon: "light",
        styles: [opt("fixture", "Fixture", ["Path light", "Step light", "Wall / sconce", "Up-light on tree", "Under-cap light", "String lights"]), opt("colour", "Light", LIGHT)] },
      wall: { label: "Retaining / garden wall", shape: "line", color: "#6b7280", unit: "linear ft", width: 9,
        styles: [opt("material", "Material", ["Wall block", "Armour stone", "Natural stone"]), opt("height", "Height", ["1 ft", "2 ft", "3 ft", "4 ft"]), opt("caps", "Cap lights", ["Off", "On"])] },
      firepit: { label: "Fire pit", shape: "point", color: "#ea580c", unit: "each", icon: "fire",
        styles: [opt("shape", "Shape", ["Round", "Square"]), opt("fuel", "Fuel", ["Wood burning", "Gas"])] },
      pergola: { label: "Pergola", shape: "area", color: "#a16207", unit: "each",
        styles: [opt("material", "Material", ["Wood", "Black aluminium", "Louvred"])] },
      kitchen: { label: "Outdoor kitchen", shape: "area", color: "#475569", unit: "each",
        styles: [opt("style", "Style", ["Stone", "Modern", "BBQ island"])] },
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
      stairs: { label: "Stairs", shape: "area", color: "#9a3412", unit: "steps",
        styles: [opt("count", "Number of steps", ["2", "3", "4", "5", "6", "8", "10"])] },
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

export const TIMES = { day: "Day", golden: "Golden hour", night: "Night (lights on)" };
// the 3 options the AI makes from one plan
export const VARIANTS = [
  { key: "a", label: "As drawn", line: "Follow the plan exactly as drawn, with the styles chosen." },
  { key: "b", label: "Clean & modern", line: "Same plan, with a clean, crisp, modern take: tidy lines, a restrained palette, contemporary finishes." },
  { key: "c", label: "Warm & soft", line: "Same plan, with a warmer, softer take: natural tones, fuller planting and an inviting feel." },
];

export function blankStudioData(kind) {
  const s = STUDIOS[kind] || STUDIOS.landscape;
  return { studio: kind, zones: [], heads: [], parts: [], pipes: [], shapes: [], notes: "", time: s.defaultTime || "day", renders: {} };
}

export const toolOf = (kind, key) => ((STUDIOS[kind] || {}).tools || {})[key] || null;
export const PEN = { label: "Pen", shape: "pen", color: "#ef4444", unit: "", width: 6, styles: [] };
export const toolFor = (kind, shape) => (shape.tool === "pen" ? PEN : toolOf(kind, shape.tool)) || PEN;

// a shape in words, for the list, the AI and quotes: "Patio / interlock – Charcoal, Herringbone"
export function shapeText(kind, shape) {
  const t = toolFor(kind, shape);
  const vals = (t.styles || []).map((o) => shape.style && shape.style[o.key]).filter(Boolean);
  const name = t.label;
  return vals.length ? `${name} – ${vals.join(", ")}` : name;
}

// the written plan sent with the drawing
export function studioPrompt(design, variant, { time } = {}) {
  const kind = studioOf(design);
  const s = STUDIOS[kind];
  const d = design.data || {};
  const when = time || d.time || s.defaultTime || "day";
  const shapes = (d.shapes || []).filter((x) => x.tool !== "pen" || x.note);
  const lines = shapes.map((x, i) => {
    const t = toolFor(kind, x);
    const where = t.shape === "area" ? "the filled area" : t.shape === "line" ? "the drawn line" : t.shape === "pen" ? "the red pen marks" : "the marked spot";
    return `${i + 1}. ${shapeText(kind, x)} at ${where} labelled ${i + 1}${x.note ? ` (note: ${x.note})` : ""}.`;
  });
  const pens = (d.shapes || []).some((x) => x.tool === "pen" && !x.note);
  const job = kind === "christmas" ? "professionally installed Christmas lights"
    : kind === "fencedeck" ? "a professionally built fence and / or deck"
      : "professional landscaping and hardscaping (interlock, steps, gardens and lighting)";
  const timeLine = when === "night"
    ? "Show it at night (dusk to dark), with every light drawn on the plan switched on and glowing realistically; the house is dim apart from its own normal lights."
    : when === "golden" ? "Show it at golden hour, warm low sunlight, with any landscape lights softly on." : "Show it in clear daylight.";
  return [
    `Image 1 is a real photo of a client's property. Image 2 is the same photo with the plan drawn on it in coloured markings and numbered labels. Make a photo-real picture of the property after ${job}, built exactly where the plan shows.`,
    "",
    "The plan:",
    ...(lines.length ? lines : ["(no items listed: follow the markings in image 2)"]),
    ...(pens ? ["Red freehand pen marks are extra notes from the designer: follow them sensibly."] : []),
    ...(d.notes ? [`Designer's notes: ${String(d.notes).slice(0, 600)}`] : []),
    "",
    "Rules:",
    "- Keep the house, roof, windows, doors, driveway, cars, neighbours and anything not marked exactly as in image 1, with the same camera angle, framing and size.",
    "- Only change the marked areas. Nothing from the markings themselves (colours, outlines, numbers, labels) may show in the result.",
    "- It must look like a real, high-quality professional install, with believable scale, materials and shadows.",
    `- ${timeLine}`,
    `- ${variant.line}`,
    "- No people, no text, no logos, no watermarks.",
  ].join("\n");
}
