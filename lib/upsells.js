// Add-on suggestions for a quote: your own pairing rules (Settings → Quotes) plus what's worked on
// your past quotes (add-ons you offered for the same service, and how many customers said yes).

// Starting rules, used until the company saves its own. "when" matches the quote's service name or any
// line item name (so "interlock" catches an Interlock service or a "Interlock patio" line).
export const STARTER_UPSELLS = [
  { when: "interlock", suggest: ["Interlock sealing", "Polymeric sand top-up"] },
  { when: "sod", suggest: ["Sprinkler system", "Starter fertilizer"] },
  { when: "lawn mowing", suggest: ["Fertilizer program", "Overseeding", "Weed control spray"] },
  { when: "window", suggest: ["Gutter cleaning", "Pressure washing"] },
  { when: "gutter", suggest: ["Gutter guards", "Window cleaning"] },
  { when: "pressure wash", suggest: ["Sealing", "Window cleaning"] },
  { when: "sprinkler", suggest: ["Spring start-up", "Fall winterization", "Rain sensor"] },
  { when: "irrigation", suggest: ["Spring start-up", "Fall winterization", "Rain sensor"] },
  { when: "garden", suggest: ["Mulch top-up", "Landscape lighting"] },
];

const norm = (s) => String(s || "").toLowerCase().trim();
const has = (text, word) => norm(text).includes(norm(word));

// Past add-on results by service, from quotes: { [service]: { [name lower]: { name, offered, accepted } } }
export function addOnStats(quotes) {
  const out = {};
  for (const q of quotes || []) {
    const svc = q.service || "";
    if (!svc) continue;
    const chosen = Array.isArray(q.chosen_optional) ? q.chosen_optional : [];
    for (const it of Array.isArray(q.items) ? q.items : []) {
      if (!it.optional) continue;
      const name = (it.description || "").trim();
      if (!name) continue;
      const k = name.toLowerCase();
      const s = ((out[svc] = out[svc] || {})[k] = out[svc][k] || { name, offered: 0, accepted: 0, decided: 0 });
      s.offered += 1;
      if (q.status === "accepted") { s.decided += 1; if (chosen.includes(it.id)) s.accepted += 1; }
    }
  }
  return out;
}

// -> [{ name, reason, price, unit, details, service, score }]
export function suggestUpsells({ q, rules, memory, serviceLabel = "", limit = 6 }) {
  const items = q.items || [];
  const onQuote = new Set(items.map((it) => norm(it.description)));
  const haystack = [serviceLabel, ...items.map((it) => it.description)];
  const known = (name) => (memory.items || []).find((m) => norm(m.name) === norm(name)) || null;
  const out = new Map();
  const add = (name, reason, score) => {
    const k = norm(name);
    if (!k || onQuote.has(k)) return;
    const prev = out.get(k);
    if (prev) { prev.score += score; if (!prev.reason.includes(reason)) prev.reason = `${prev.reason} · ${reason}`; return; }
    const m = known(name);
    out.set(k, { name: m ? m.name : name, reason, score, price: m ? m.price : "", unit: m ? m.unit || "each" : "each", details: m ? m.details || "" : "", service: m ? m.service || "" : "", link: m ? m.link || "" : "" });
  };

  // 1. what's worked before on this service
  const stats = (memory.addOns || {})[q.service] || {};
  for (const s of Object.values(stats)) {
    if (s.offered < 1) continue;
    const rate = s.decided ? s.accepted / s.decided : 0;
    const reason = s.decided ? `${s.accepted} of ${s.decided} customers said yes` : `offered on ${s.offered} past quote${s.offered === 1 ? "" : "s"}`;
    add(s.name, reason, 10 + rate * 20 + Math.min(s.offered, 10));
  }
  // 2. the company's pairing rules
  for (const r of rules || []) {
    if (!r.when || !haystack.some((h) => has(h, r.when))) continue;
    for (const name of r.suggest || []) add(name, `goes with ${r.when}`, 5);
  }
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
