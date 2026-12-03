// Money maths for quotes. All amounts in dollars, rounded to cents.
export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function lineTotal(item) {
  return round2((Number(item.qty) || 0) * (Number(item.price) || 0));
}

export function quoteTotals(items, taxRate, depositPercent) {
  const subtotal = round2((items || []).reduce((s, it) => s + lineTotal(it), 0));
  const tax = round2(subtotal * (Number(taxRate) || 0));
  const total = round2(subtotal + tax);
  const deposit = round2(total * ((Number(depositPercent) || 0) / 100));
  return { subtotal, tax, total, deposit };
}

const fmt = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
export const money = (n) => fmt.format(Number(n) || 0);

export const QUOTE_STATUS = {
  draft: { label: "Draft", hue: "#94a3b8" },
  sent: { label: "Sent", hue: "#60a5fa" },
  accepted: { label: "Approved", hue: "#22c55e" },
  declined: { label: "Declined", hue: "#ef4444" },
};

// ---------- quote builder maths ----------
// Optional add-ons aren't in the total unless the client picks them (chosen = their ids).
// Discount comes off before tax. Deposit is a % of the total or a dollar amount.
export function quoteTotalsFull(q, chosen = []) {
  const items = (q && q.items) || [];
  const inTotal = (it) => !it.optional || chosen.includes(it.id);
  const subtotal = round2(items.filter(inTotal).reduce((s, it) => s + lineTotal(it), 0));
  const optional = round2(items.filter((it) => !inTotal(it)).reduce((s, it) => s + lineTotal(it), 0));
  const dv = Math.max(0, Number(q && q.discount_value) || 0);
  const discount = round2(Math.min(subtotal, q && q.discount_type === "percent" ? subtotal * (Math.min(dv, 100) / 100) : dv));
  const taxable = round2(subtotal - discount);
  const tax = round2(taxable * (Number(q && q.tax_rate) || 0));
  const total = round2(taxable + tax);
  const deposit = q && q.deposit_type === "amount"
    ? round2(Math.min(total, Math.max(0, Number(q.deposit_amount) || 0)))
    : round2(total * ((Number(q && q.deposit_percent) || 0) / 100));
  return { subtotal, optional, discount, taxable, tax, total, deposit, balance: round2(total - deposit) };
}

const fmts = {};
export const moneyIn = (n, currency = "CAD") => {
  const c = currency === "USD" ? "USD" : "CAD";
  if (!fmts[c]) fmts[c] = new Intl.NumberFormat(c === "USD" ? "en-US" : "en-CA", { style: "currency", currency: c, currencyDisplay: c === "USD" ? "symbol" : "narrowSymbol" });
  return fmts[c].format(Number(n) || 0) + (c === "USD" ? " USD" : "");
};
