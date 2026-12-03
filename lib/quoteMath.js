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
