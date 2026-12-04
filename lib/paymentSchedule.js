// Payment schedule on a quote: who pays what, when. Rows:
//   { id, label, kind: "deposit" | "percent" | "amount", value, due }
// "deposit" uses the deposit from Totals; "percent" is a % of the balance after the deposit
// (or of the total when there's no deposit); "amount" is a fixed dollar amount.
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const newRow = (kind = "percent") => ({ id: Math.random().toString(36).slice(2, 10), label: "", kind, value: kind === "percent" ? "" : "", due: "" });

export const EXAMPLE_SCHEDULE = [
  { label: "Deposit", kind: "deposit", value: "", due: "Due upon signing and approval of the job" },
  { label: "Payment 1", kind: "percent", value: 35, due: "Due two weeks before the start date, to purchase materials" },
  { label: "Payment 2", kind: "percent", value: 35, due: "Due at the halfway point of the project" },
  { label: "Payment 3", kind: "percent", value: 30, due: "Due upon completion" },
];

// -> { rows: [{ ...row, amount }], scheduled, remaining, ok }
export function scheduleAmounts(rows, totals) {
  const deposit = r2(totals.deposit || 0);
  const base = deposit > 0 ? r2(totals.total - deposit) : r2(totals.total);
  let out = (rows || []).map((r) => {
    const amount = r.kind === "deposit" ? deposit : r.kind === "amount" ? r2(r.value) : r2((base * (Number(r.value) || 0)) / 100);
    return { ...r, amount };
  });
  // percentages that add up to 100 should land exactly on the total (no stray cents)
  const pct = out.filter((r) => r.kind === "percent");
  const pctSum = pct.reduce((s, r) => s + (Number(r.value) || 0), 0);
  if (pct.length && Math.abs(pctSum - 100) < 0.001) {
    const fixed = out.filter((r) => r.kind !== "percent").reduce((s, r) => s + (r.kind === "deposit" ? 0 : r.amount), 0);
    const last = pct[pct.length - 1];
    const others = pct.slice(0, -1).reduce((s, r) => s + r.amount, 0);
    out = out.map((r) => (r === last ? { ...r, amount: r2(base - fixed - others) } : r));
  }
  const scheduled = r2(out.reduce((s, r) => s + r.amount, 0));
  const remaining = r2(totals.total - scheduled);
  return { rows: out, scheduled, remaining, pctSum, ok: Math.abs(remaining) < 0.01, base, deposit };
}
export const cleanSchedule = (rows) => (rows || [])
  .filter((r) => (r.label || "").trim() || (r.due || "").trim() || Number(r.value) > 0 || r.kind === "deposit")
  .map((r) => ({ id: r.id || Math.random().toString(36).slice(2, 10), label: (r.label || "").trim(), kind: r.kind, value: r.kind === "deposit" ? null : Number(r.value) || 0, due: (r.due || "").trim() }));
