// Internal costs on a quote: what each line costs YOU (never shown to the client).
// Stored on the quote as costs = { "<line id>": { materials, labour, equipment, subcontractor } } (whole line, not per unit).
import { lineTotal } from "@/lib/quoteMath";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const COST_TYPES = [
  { key: "materials", label: "Materials" },
  { key: "labour", label: "Labour" },
  { key: "equipment", label: "Equipment" },
  { key: "subcontractor", label: "Subcontractor" },
];

export const lineCost = (costs, id) => r2(COST_TYPES.reduce((s, t) => s + (Number(((costs || {})[id] || {})[t.key]) || 0), 0));

// Totals by cost type for the lines that count (optional add-ons only if the client chose them).
export function costSummary(q, chosen = []) {
  const counts = (it) => !it.optional || chosen.includes(it.id);
  const items = (q.items || []).filter(counts);
  const by = Object.fromEntries(COST_TYPES.map((t) => [t.key, 0]));
  for (const it of items) for (const t of COST_TYPES) by[t.key] += Number(((q.costs || {})[it.id] || {})[t.key]) || 0;
  for (const k of Object.keys(by)) by[k] = r2(by[k]);
  const total = r2(Object.values(by).reduce((s, v) => s + v, 0));
  return { by, total, hasCosts: total > 0 };
}

// Gross profit before HST: (subtotal − discount) − internal costs.
export function grossProfit(totals, costTotal) {
  const revenue = r2(totals.subtotal - totals.discount);
  const gross = r2(revenue - costTotal);
  return { revenue, gross, margin: revenue > 0 ? r2((gross / revenue) * 100) : 0 };
}

// Markup: unit price = line cost × (1 + markup%) ÷ qty. Lines without costs keep their price.
export function applyMarkup(items, costs, pct) {
  const m = 1 + (Number(pct) || 0) / 100;
  return items.map((it) => {
    const c = lineCost(costs, it.id);
    const qty = Number(it.qty) || 1;
    return c > 0 ? { ...it, price: r2((c * m) / qty) } : it;
  });
}

// For the job's Profitability tab: the quote's costs as a starting estimate (same cost buckets).
export function estimateFromQuote(q) {
  if (!q || !q.costs) return null;
  const { by, total } = costSummary(q, q.chosen_optional || []);
  if (!total) return null;
  return { materials: by.materials, labour: by.labour, equipment: by.equipment, subcontractors: by.subcontractor, other: 0 };
}

// Copy lines with fresh ids, carrying their costs along.
export function cloneLines(items, costs, newId) {
  const outItems = [];
  const outCosts = {};
  for (const it of items || []) {
    const id = newId();
    outItems.push({ ...it, id });
    if (costs && costs[it.id]) outCosts[id] = { ...costs[it.id] };
  }
  return { items: outItems, costs: outCosts };
}
export { lineTotal };
