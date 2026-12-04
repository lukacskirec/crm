// Profit maths, no database code (so it can be tested on its own).
export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const iso = (d) => d.toISOString().slice(0, 10);
const parse = (s) => new Date(`${String(s).slice(0, 10)}T12:00:00Z`);
export const monthOf = (s) => String(s).slice(0, 7);

// ---------- overhead ----------
export function dailyRate(item) {
  const a = Number(item.amount) || 0;
  return item.frequency === "weekly" ? a / 7 : item.frequency === "yearly" ? a / 365 : (a * 12) / 365;
}
export function dailyOverheadAt(items, day) {
  return (items || []).reduce((s, it) => {
    if (it.starts_on && day < it.starts_on) return s;
    if (it.ends_on && day > it.ends_on) return s;
    return s + dailyRate(it);
  }, 0);
}
// total recurring overhead between two dates (inclusive)
export function overheadBetween(items, from, to) {
  let sum = 0;
  for (let d = parse(from); iso(d) <= to; d.setUTCDate(d.getUTCDate() + 1)) sum += dailyOverheadAt(items, iso(d));
  return r2(sum);
}
export function monthBounds(month) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, "0")}`];
}

// ---------- labour from the time clock ----------
// punches for one person on one day (sorted) -> hours worked (lunch not counted)
export function hoursFromPunches(punches) {
  let mins = 0;
  let start = null;
  for (const p of punches) {
    const t = new Date(p.at).getTime();
    if (p.kind === "in" || p.kind === "lunch_end") start = t;
    else if ((p.kind === "lunch_start" || p.kind === "out") && start != null) { mins += (t - start) / 60000; start = null; }
  }
  return r2(mins / 60);
}

// ---------- sharing overhead out to a job ----------
// method "days": each day the job had work gets that day's overhead ÷ number of jobs worked that day.
// method "hours": each month's overhead × this job's labour hours ÷ all labour hours that month.
// method "revenue": the job's month overhead × this job's revenue ÷ all job revenue that month.
export function allocateOverhead({ method = "days", items, jobDays = [], jobsPerDay = {}, jobHoursByMonth = {}, monthHours = {}, jobMonth, jobRevenue = 0, monthRevenue = {} }) {
  if (!(items || []).length) return 0;
  if (method === "hours") {
    let sum = 0;
    for (const [m, h] of Object.entries(jobHoursByMonth)) {
      const total = monthHours[m] || 0;
      if (!total || !h) continue;
      const [a, b] = monthBounds(m);
      sum += overheadBetween(items, a, b) * (h / total);
    }
    return r2(sum);
  }
  if (method === "revenue") {
    if (!jobMonth || !jobRevenue || !monthRevenue[jobMonth]) return 0;
    const [a, b] = monthBounds(jobMonth);
    return r2(overheadBetween(items, a, b) * (jobRevenue / monthRevenue[jobMonth]));
  }
  return r2(jobDays.reduce((s, d) => s + dailyOverheadAt(items, d) / Math.max(1, jobsPerDay[d] || 1), 0));
}

// ---------- costs by bucket ----------
export const BUCKET_OF = {
  materials: "materials", labour: "labour", subcontractors: "subcontractors", equipment: "equipment", tools: "equipment",
  fuel: "other", vehicle: "other", office: "other", marketing: "other", insurance: "other", overhead: "other", other: "other",
};
export const BUCKETS = [
  { key: "materials", label: "Materials" },
  { key: "labour", label: "Employee labour" },
  { key: "subcontractors", label: "Subcontractors" },
  { key: "equipment", label: "Equipment & tools" },
  { key: "other", label: "Other job costs" },
];
export function costBuckets(allocs, labour) {
  const b = { materials: 0, labour: 0, subcontractors: 0, equipment: 0, other: 0 };
  for (const a of allocs) b[BUCKET_OF[a.category] || "other"] += Number(a.amount) || 0;
  for (const l of labour) b.labour += (Number(l.hours) || 0) * (Number(l.rate) || 0);
  for (const k of Object.keys(b)) b[k] = r2(b[k]);
  return b;
}

// ---------- commission ----------
export function commissionFor(rule, { revenue, gross, beforeCommission }) {
  if (!rule) return 0;
  const base = rule.basis === "gross_profit" ? gross : rule.basis === "profit_before_commission" ? beforeCommission : revenue;
  return r2(Math.max(0, base) * (Number(rule.percent) || 0) / 100);
}

// ---------- the job ----------
export function jobNumbers({ quoted = 0, invoiced = 0, buckets, overhead = 0, rule = null }) {
  const revenue = r2(invoiced > 0 ? invoiced : quoted);
  const direct = r2(Object.values(buckets).reduce((s, v) => s + v, 0));
  const gross = r2(revenue - direct);
  const beforeCommission = r2(gross - overhead);
  const commission = commissionFor(rule, { revenue, gross, beforeCommission });
  const totalCost = r2(direct + overhead + commission);
  const net = r2(revenue - totalCost);
  return { quoted: r2(quoted), invoiced: r2(invoiced), revenue, direct, gross, overhead: r2(overhead), commission, totalCost, net,
    grossMargin: revenue ? r2((gross / revenue) * 100) : 0, margin: revenue ? r2((net / revenue) * 100) : 0 };
}
