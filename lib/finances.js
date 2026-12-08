// Company finances from real records, for owners and managers.
// Counting rules (so nothing is counted twice):
//  - revenue      = billed invoices (before HST) dated in the range
//  - expenses     = approved expenses (before HST) spent in the range, EXCEPT ones linked to a recurring overhead item
//  - overhead     = recurring overhead items, prorated by day over the range (never the per-job shares)
//  - labour       = labour entries (hours × cost rate) in the range
//  - commissions  = commissions locked in by finalizing jobs in the range
import { supabase } from "@/lib/supabase";
import { r2, monthOf, overheadBetween } from "@/lib/profitMath";
import { BILLED, invoiceNet, preTaxShare, loadFinanceSetup, loadJobProfit, computeJob, finalizeJob } from "@/lib/profit";
import { estimateFromQuote } from "@/lib/quoteCosts";
import { setupMsg } from "@/lib/dbUpdates";

const invDate = (i) => String(i.sent_at || i.issued_at || i.created_at || "").slice(0, 10);

export async function loadFinances(account, f) {
  const { from, to } = f;
  const [inv, exp, lab, fin, jobs, setup, mil] = await Promise.all([
    supabase.from("invoices").select("id, number, job_id, customer_id, status, subtotal, tax, total, sent_at, issued_at, created_at").in("status", BILLED),
    supabase.from("expenses").select("*, expense_allocations(job_id, customer_id, amount)").eq("status", "approved").gte("spent_on", from).lte("spent_on", to),
    supabase.from("labour_entries").select("job_id, user_id, worker_name, work_date, hours, rate").gte("work_date", from).lte("work_date", to),
    supabase.from("job_profit").select("job_id, finalized_at, snapshot, commission, commission_to").not("finalized_at", "is", null).gte("finalized_at", `${from}T00:00:00`).lte("finalized_at", `${to}T23:59:59`),
    supabase.from("jobs").select("id, customer_id, customer_name, service, scheduled_on, status, crew_ids"),
    loadFinanceSetup(account),
    supabase.from("mileage_entries").select("job_id, user_id, trip_date, km, rate").gte("trip_date", from).lte("trip_date", to), // 024 (empty if not run)
  ]);
  // paid pay periods (039; empty if not run): company-wide, actual payroll replaces time-clock labour for those days
  const pp = await supabase.from("pay_periods").select("period_start, period_end, totals").not("paid_at", "is", null).lte("period_start", to).gte("period_end", from);
  const err = inv.error || exp.error || lab.error || fin.error || jobs.error;
  if (err) return { error: /labour_entries|job_profit|overhead|schema cache|does not exist/.test(err.message) ? setupMsg("020", "021") : err.message };
  return { invoices: (inv.data || []).filter((i) => invDate(i) >= from && invDate(i) <= to), expenses: exp.data || [], labour: lab.data || [], finalized: fin.data || [], jobs: jobs.data || [], setup, mileage: mil.data || [], payPeriods: pp.error ? [] : pp.data || [] };
}

// Apply the filters and add everything up. Pure, so it re-runs instantly when a filter changes.
export function summarize(raw, f) {
  const jobById = Object.fromEntries(raw.jobs.map((j) => [j.id, j]));
  const scoped = !!(f.employee || f.client || f.job);
  const jobOk = (id) => {
    const j = jobById[id];
    if (!j) return !scoped;
    if (f.job && j.id !== f.job) return false;
    if (f.client && j.customer_id !== f.client) return false;
    if (f.employee && !(j.crew_ids || []).includes(f.employee)) return false;
    return true;
  };

  // revenue
  const invoices = raw.invoices.filter((i) => (f.client ? i.customer_id === f.client || (i.job_id && jobById[i.job_id] && jobById[i.job_id].customer_id === f.client) : true)
    && (f.job ? i.job_id === f.job : true) && (f.employee ? i.job_id && jobOk(i.job_id) : true));
  const revenue = r2(invoices.reduce((s, i) => s + invoiceNet(i), 0));

  // expenses: the part of each receipt that falls inside the filters
  const expRows = [];
  for (const e of raw.expenses) {
    if (e.overhead_item_id) continue; // already counted as recurring overhead
    if (f.category && e.category !== f.category) continue;
    if (f.employee && e.submitted_by !== f.employee && !(e.expense_allocations || []).some((a) => a.job_id && jobOk(a.job_id))) continue;
    let share = Number(e.amount) || 0;
    if (f.job || f.client) {
      const allocs = e.expense_allocations || [];
      share = allocs.length
        ? allocs.filter((a) => (a.job_id ? jobOk(a.job_id) : f.client && !f.job && a.customer_id === f.client)).reduce((s, a) => s + Number(a.amount), 0)
        : (f.client && !f.job && e.customer_id === f.client ? share : 0);
    }
    if (share <= 0) continue;
    expRows.push({ ...e, share: preTaxShare(e, share) });
  }
  // mileage (personal vehicles) counts as an expense
  const milRows = f.category && f.category !== "mileage" ? [] : (raw.mileage || []).filter((t) => (f.employee ? t.user_id === f.employee : true) && (f.job || f.client ? t.job_id && jobOk(t.job_id) : true));
  const mileage = r2(milRows.reduce((s, t) => s + Number(t.km) * Number(t.rate), 0));
  const expenses = r2((f.category === "mileage" ? 0 : expRows.reduce((s, e) => s + e.share, 0)) + mileage);
  const byCat = {};
  if (f.category !== "mileage") for (const e of expRows) byCat[e.category] = r2((byCat[e.category] || 0) + e.share);
  if (mileage) byCat.mileage = mileage;

  // labour: hours × cost rate; company-wide, days covered by a paid pay period use the real payroll instead
  // (wages + overtime + vacation pay, spread evenly over the period's days; commissions are counted below)
  const paidPeriods = scoped ? [] : raw.payPeriods || [];
  const inPaid = (d) => paidPeriods.some((p) => d >= p.period_start && d <= p.period_end);
  const labRows = raw.labour.filter((l) => (f.employee ? l.user_id === f.employee : true) && (f.job || f.client ? jobOk(l.job_id) : true) && !inPaid(l.work_date));
  const payrollByMonth = {};
  let payroll = 0;
  for (const p of paidPeriods) {
    const t = p.totals || {};
    const gross = (Number(t.wages) || 0) + (Number(t.overtime) || 0) + (Number(t.vacation) || 0) + (Number(t.bonus) || 0);
    const len = Math.round((Date.parse(`${p.period_end}T12:00:00Z`) - Date.parse(`${p.period_start}T12:00:00Z`)) / 86400000) + 1;
    for (let d = p.period_start; d <= p.period_end; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
      if (d < f.from || d > f.to) continue;
      payroll += gross / len;
      payrollByMonth[monthOf(d)] = (payrollByMonth[monthOf(d)] || 0) + gross / len;
    }
  }
  payroll = r2(payroll);
  const labour = r2(labRows.reduce((s, l) => s + Number(l.hours) * Number(l.rate), 0) + payroll);

  // overhead: company-wide only (a client/job/employee view doesn't carry the whole company's rent)
  const overhead = scoped ? 0 : overheadBetween(raw.setup.overhead, f.from, f.to);

  // finalized jobs: ranking and commissions
  const fin = raw.finalized.filter((p) => jobOk(p.job_id) && p.snapshot).map((p) => ({ ...p.snapshot, job: jobById[p.job_id] || { id: p.job_id }, commission: Number(p.commission) || 0, commission_to: p.commission_to }));
  const commissions = r2(fin.reduce((s, x) => s + x.commission, 0));
  const ranked = [...fin].filter((x) => x.revenue > 0).sort((a, b) => b.margin - a.margin);
  const avgMargin = ranked.length ? r2(ranked.reduce((s, x) => s + x.margin, 0) / ranked.length) : null;

  // months
  const months = {};
  const bump = (m, k, v) => { months[m] = months[m] || { revenue: 0, expenses: 0 }; months[m][k] = r2(months[m][k] + v); };
  for (const i of invoices) bump(monthOf(invDate(i)), "revenue", invoiceNet(i));
  for (const e of expRows) bump(monthOf(e.spent_on), "expenses", e.share);
  for (const l of labRows) bump(monthOf(l.work_date), "expenses", Number(l.hours) * Number(l.rate));
  for (const t of milRows) bump(monthOf(t.trip_date), "expenses", Number(t.km) * Number(t.rate));
  for (const [m, v] of Object.entries(payrollByMonth)) bump(m, "expenses", r2(v));
  const monthList = [];
  for (let m = monthOf(f.from); m <= monthOf(f.to); ) {
    monthList.push({ month: m, revenue: (months[m] || {}).revenue || 0, expenses: r2(((months[m] || {}).expenses || 0) + (scoped ? 0 : overheadBetween(raw.setup.overhead, `${m}-01` < f.from ? f.from : `${m}-01`, lastDay(m) > f.to ? f.to : lastDay(m)))) });
    m = monthOf(nextMonth(m));
  }

  const totalCost = r2(expenses + labour + overhead + commissions);

  // HST for the return: collected on invoices vs paid on approved receipts (input tax credits). Company-wide only.
  const hst = scoped || f.category ? null : {
    collected: r2(raw.invoices.reduce((s, i) => s + (Number(i.tax) || 0), 0)),
    paid: r2(raw.expenses.reduce((s, e) => s + (Number(e.tax) || 0), 0)),
    noTax: raw.expenses.filter((e) => e.tax == null).length,
  };
  if (hst) hst.owing = r2(hst.collected - hst.paid);
  return {
    scoped, revenue, expenses, mileage, hst, labour, payroll, overhead, commissions, totalCost, net: r2(revenue - totalCost),
    margin: revenue ? r2(((revenue - totalCost) / revenue) * 100) : 0, avgMargin,
    best: ranked.slice(0, 5), worst: ranked.length > 5 ? ranked.slice(-Math.min(5, ranked.length - 5)).reverse() : [],
    finalizedCount: fin.length, byCat, months: monthList.slice(-12), expRows, invoices, fin,
  };
}
function nextMonth(m) { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`; }
function lastDay(m) { const [y, mo] = m.split("-").map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; }

// ---------- reminders (shown in the app; there's no email or push yet) ----------
export async function loadReminders() {
  const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const [pend, noRec, done, fin] = await Promise.all([
    supabase.from("expenses").select("id, created_at").eq("status", "pending").order("created_at"),
    supabase.from("expenses").select("id", { count: "exact", head: true }).neq("status", "rejected").is("receipt_path", null).is("overhead_item_id", null).gte("spent_on", since),
    supabase.from("jobs").select("id, customer_name, service, completed_at").eq("status", "done").gte("completed_at", `${since}T00:00:00`).order("completed_at", { ascending: false }),
    supabase.from("job_profit").select("job_id").not("finalized_at", "is", null),
  ]);
  if (pend.error) return null;
  const finalized = new Set((fin.data || []).map((x) => x.job_id));
  const unfinal = (done.data || []).filter((j) => !finalized.has(j.id));
  const oldest = pend.data && pend.data[0] ? Math.floor((Date.now() - new Date(pend.data[0].created_at)) / 86400000) : 0;
  return { pending: (pend.data || []).length, oldestDays: oldest, missingReceipts: noRec.count || 0, unfinalized: unfinal, finOk: !fin.error, overBudget: await overBudgetJobs(finalized) };
}

// Open jobs whose costs so far are more than their estimate (saved estimate, or the quote's internal costs).
async function overBudgetJobs(finalized) {
  const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const { data: jobs, error } = await supabase.from("jobs").select("id, customer_name, service, quote_id, status, scheduled_on")
    .neq("status", "cancelled").or(`scheduled_on.gte.${since},scheduled_on.is.null`).limit(300);
  if (error || !jobs || !jobs.length) return [];
  const open = jobs.filter((j) => !finalized.has(j.id));
  if (!open.length) return [];
  const ids = open.map((j) => j.id);
  const qids = open.map((j) => j.quote_id).filter(Boolean);
  const [jp, qs, al, lb] = await Promise.all([
    supabase.from("job_profit").select("job_id, estimate").in("job_id", ids),
    qids.length ? supabase.from("quotes").select("id, items, costs, chosen_optional").in("id", qids) : { data: [] },
    supabase.from("expense_allocations").select("job_id, amount, expenses(status, amount, tax)").in("job_id", ids),
    supabase.from("labour_entries").select("job_id, hours, rate").in("job_id", ids),
  ]);
  if (jp.error) return [];
  const saved = Object.fromEntries((jp.data || []).filter((r) => r.estimate && Object.keys(r.estimate).length).map((r) => [r.job_id, r.estimate]));
  const quotes = Object.fromEntries((qs.data || []).map((q) => [q.id, q]));
  const actual = {};
  for (const a of al.data || []) if (a.expenses && a.expenses.status === "approved") actual[a.job_id] = (actual[a.job_id] || 0) + preTaxShare(a.expenses, a.amount);
  for (const l of lb.data || []) actual[l.job_id] = (actual[l.job_id] || 0) + Number(l.hours) * Number(l.rate);
  const out = [];
  for (const j of open) {
    const est = saved[j.id] || estimateFromQuote(quotes[j.quote_id]);
    const estTotal = est ? Object.values(est).reduce((t, v) => t + (Number(v) || 0), 0) : 0;
    const act = r2(actual[j.id] || 0);
    if (estTotal > 0 && act > estTotal + 0.5) out.push({ ...j, estimate: r2(estTotal), actual: act });
  }
  return out.sort((a, b) => (b.actual - b.estimate) - (a.actual - a.estimate));
}

// Optional (Settings → Finances): finalize a completed job's profit by itself once it's been done for N days
// and has no expenses waiting for approval. Runs when an owner or manager opens the app.
export async function autoFinalize(account) {
  const { data: st } = await supabase.from("company_settings").select("finance").eq("company_id", account.company.id).maybeSingle();
  const days = Number(st && st.finance && st.finance.autoFinalizeDays) || 0;
  if (!days) return 0;
  const before = new Date(Date.now() - days * 86400000).toISOString();
  const [{ data: done }, { data: fin }] = await Promise.all([
    supabase.from("jobs").select("id").eq("status", "done").lte("completed_at", before).order("completed_at", { ascending: false }).limit(40),
    supabase.from("job_profit").select("job_id").not("finalized_at", "is", null),
  ]);
  const finalized = new Set((fin || []).map((x) => x.job_id));
  let count = 0;
  for (const j of (done || []).filter((x) => !finalized.has(x.id)).slice(0, 15)) {
    const d = await loadJobProfit(account, j.id);
    if (!d.job || d.error) continue;
    const n = computeJob(d);
    if (n.pending.length) continue;
    if (!(await finalizeJob(account, j.id, n))) count += 1;
  }
  return count;
}
