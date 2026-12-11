// Price book → quote lines. Turns a service's answers (the same questions the booking page asks) into normal,
// editable quote lines. The total always equals priceService() for the same answers, so a quote and the booking
// page can never disagree. Estimate-only services (e.g. landscaping) get lines to price by hand instead.
import { priceService, isEstimate, serviceLabel, money } from "@/lib/pricing";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const plural = (unit, qty) => (unit ? unit : qty === 1 ? "unit" : "units");

// key = the service key, svc = that service in the price book.
// -> { lines: [{ service, description, details, qty, unit, price, fromPriceBook }], total, raw, minApplied, minimum, estimate }
export function priceBookLines(key, svc, answers = {}, addons = []) {
  const label = serviceLabel(key, svc);
  const estimate = isEstimate(svc);
  const lines = [];
  const picked = []; // $0 picks ("Outside only"): noted on the first line instead of a $0 line
  const line = (description, details, qty, unit, price) => lines.push({
    service: key, description, details, qty, unit: unit || "each",
    price: estimate && !(Number(price) > 0) ? "" : r2(price), // estimates: blank, never a $0 line
    fromPriceBook: true,
  });
  for (const it of svc.items || []) {
    if (it.type === "fixed") line(it.label || "Service", label, 1, "each", it.price);
    else if (it.type === "per") {
      const max = it.max ? Number(it.max) : 100000;
      const qty = Math.max(0, Math.min(Number(answers[it.id]) || 0, max));
      if (qty > 0) line(it.unit ? `${it.unit[0].toUpperCase()}${it.unit.slice(1)}` : it.label, label, qty, plural(it.unit, qty), it.price);
      else if (estimate) line(it.unit ? `${it.unit[0].toUpperCase()}${it.unit.slice(1)}` : it.label, label, 1, plural(it.unit, 1), it.price);
    } else if (it.type === "choice") {
      const o = (it.options || []).find((x) => x.id === answers[it.id]);
      if (o && Number(o.price) > 0) line(o.label, label, 1, "each", o.price);
      else if (o) picked.push(o.label);
    }
  }
  for (const a of svc.addons || []) if (addons.includes(a.id)) line(`${a.label} (add-on)`, label, 1, "each", a.price);

  const p = priceService(svc, answers, addons);
  const minimum = Number(svc.minimum) || 0;
  if (!estimate && p.minApplied && !lines.length) {
    lines.push({ service: key, description: label, details: `Minimum charge${picked.length ? ` · ${picked.join(", ")}` : ""}`, qty: 1, unit: "each", price: r2(minimum), fromPriceBook: true });
  } else if (!estimate && p.minApplied) {
    lines.push({ service: key, description: "Minimum charge adjustment", details: `${label} minimum is ${money(minimum)}`, qty: 1, unit: "each", price: r2(minimum - p.raw), fromPriceBook: true });
  }
  if (picked.length && lines.length && !/Minimum charge/.test(lines[0].details)) lines[0] = { ...lines[0], details: `${lines[0].details} · ${picked.join(", ")}` };
  return { lines, total: p.total, raw: p.raw, minApplied: !estimate && p.minApplied, minimum, estimate };
}

// Lowest price a service starts at, for "from $X" in pickers (its minimum, or its cheapest pick).
export function fromPrice(svc) {
  if (!svc || isEstimate(svc)) return null;
  const min = Number(svc.minimum) || 0;
  let base = 0;
  for (const it of svc.items || []) {
    if (it.type === "fixed") base += Number(it.price) || 0;
    if (it.type === "choice") { const opts = (it.options || []).map((o) => Number(o.price) || 0); if (opts.length) base += Math.min(...opts); }
  }
  return Math.max(min, base);
}

// Every choice answered? (per-unit questions can be 0, add-ons are optional)
export const missingChoice = (svc, answers = {}) => !isEstimate(svc) && (svc.items || []).some((it) => it.type === "choice" && !answers[it.id]);
