// Job profitability from real records: quote, invoices, expenses split to the job, labour entries,
// recurring overhead (shared out by the company's chosen method) and commission rules.
import { supabase } from "@/lib/supabase";
import { r2, monthOf, monthBounds, allocateOverhead, costBuckets, jobNumbers, hoursFromPunches, BUCKETS } from "@/lib/profitMath";
import { setupMsg } from "@/lib/dbUpdates";

export { BUCKETS };
const needs021 = (e) => (e && /labour_entries|overhead_items|commission_rules|job_profit|employee_rates|finance|schema cache|does not exist/.test(e.message || "")
  ? setupMsg("021") : e ? e.message : null);
export const BILLED = ["sent", "partially_paid", "paid", "overdue"];

// Money before HST. Invoices and quotes store a subtotal; an expense keeps its tax if the receipt showed it.
export const invoiceNet = (i) => Number(i.subtotal) > 0 ? Number(i.subtotal) : Math.max(0, Number(i.total || 0) - Number(i.tax || 0));
export const quoteNet = (q) => Number(q.subtotal) > 0 ? Number(q.subtotal) : Number(q.total || 0);
export function preTaxShare(e, share) {
  const amt = Number(e.amount) || 0;
  const tax = Number(e.tax) || 0;
  return amt > 0 && tax > 0 && tax < amt ? r2(Number(share) * (amt - tax) / amt) : r2(Number(share));
}

export async function loadFinanceSetup(account) {
  const [ov, cr, rt, st] = await Promise.all([
    supabase.from("overhead_items").select("*").order("created_at"),
    supabase.from("commission_rules").select("*").order("created_at"),
    supabase.from("employee_rates").select("*"),
    supabase.from("company_settings").select("finance").eq("company_id", account.company.id).maybeSingle(),
  ]);
  const err = ov.error || cr.error || rt.error;
  return {
    error: err ? needs021(err) : null,
    overhead: ov.data || [], rules: cr.data || [],
    rates: Object.fromEntries((rt.data || []).map((r) => [r.user_id, Number(r.hourly_cost) || 0])),
    method: (st.data && st.data.finance && st.data.finance.method) || "days",
    autoFinalizeDays: Number(st.data && st.data.finance && st.data.finance.autoFinalizeDays) || 0,
    kmRate1: st.data && st.data.finance && st.data.finance.kmRate1 != null ? Number(st.data.finance.kmRate1) : 0.73,
    kmRate2: st.data && st.data.finance && st.data.finance.kmRate2 != null ? Number(st.data.finance.kmRate2) : 0.67,
  };
}

export const ruleFor = (rules, salespersonId, salespersonName) =>
  rules.find((r) => salespersonId && r.salesperson_id === salespersonId) ||
  rules.find((r) => !r.salesperson_id && salespersonName && r.salesperson_name.trim().toLowerCase() === salespersonName.trim().toLowerCase()) || null;

export async function loadJobProfit(account, jobId) {
  const { data: job, error } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (error || !job) return { error: "Couldn't find that job." };
  const setup = await loadFinanceSetup(account);
  const [quote, inv, alloc, lab, jp, mil] = await Promise.all([
    job.quote_id ? supabase.from("quotes").select("*").eq("id", job.quote_id).maybeSingle() : { data: null },
    supabase.from("invoices").select("id, number, status, subtotal, tax, total, amount_paid, created_at").eq("job_id", jobId),
    supabase.from("expense_allocations").select("id, amount, expense_id, expenses(id, vendor, category, status, spent_on, amount, subtotal, tax, receipt_path, submitted_by_name)").eq("job_id", jobId),
    supabase.from("labour_entries").select("*").eq("job_id", jobId).order("work_date"),
    supabase.from("job_profit").select("*").eq("job_id", jobId).maybeSingle(),
    supabase.from("mileage_entries").select("km, rate, worker_name, trip_date").eq("job_id", jobId), // 024 (empty if not run)
  ]);
  // costs are counted before HST (it's claimed back as input tax credits), the same as revenue
  const allocs = (alloc.data || []).filter((a) => a.expenses).map((a) => ({ ...a.expenses, amount: Number(a.amount), cost: preTaxShare(a.expenses, a.amount), alloc_id: a.id, expense_amount: a.expenses.amount }));
  const labour = lab.data || [];

  // context for sharing overhead
  const jobDays = [...new Set(labour.map((l) => l.work_date))];
  if (!jobDays.length && job.scheduled_on) jobDays.push(job.scheduled_on);
  const jobMonth = monthOf((job.completed_at || job.scheduled_on || job.created_at || new Date().toISOString()).slice(0, 10));
  const ctx = { jobsPerDay: {}, monthHours: {}, monthRevenue: {}, jobHoursByMonth: {} };
  for (const l of labour) ctx.jobHoursByMonth[monthOf(l.work_date)] = (ctx.jobHoursByMonth[monthOf(l.work_date)] || 0) + Number(l.hours);
  if (setup.overhead.length) {
    if (setup.method === "days" && jobDays.length) {
      const [ld, sj] = await Promise.all([
        supabase.from("labour_entries").select("job_id, work_date").in("work_date", jobDays),
        supabase.from("jobs").select("id, scheduled_on").in("scheduled_on", jobDays).neq("status", "cancelled"),
      ]);
      const sets = {};
      for (const x of [...(ld.data || []).map((r) => [r.work_date, r.job_id]), ...(sj.data || []).map((r) => [r.scheduled_on, r.id])]) (sets[x[0]] = sets[x[0]] || new Set()).add(x[1]);
      for (const d of jobDays) ctx.jobsPerDay[d] = Math.max(1, (sets[d] || new Set([jobId])).size);
    }
    if (setup.method === "hours") {
      for (const m of Object.keys(ctx.jobHoursByMonth)) {
        const [a, b] = monthBounds(m);
        const { data } = await supabase.from("labour_entries").select("hours").gte("work_date", a).lte("work_date", b);
        ctx.monthHours[m] = (data || []).reduce((s, r) => s + Number(r.hours), 0);
      }
    }
    if (setup.method === "revenue") {
      const [a, b] = monthBounds(jobMonth);
      const { data: mj } = await supabase.from("jobs").select("id, price").gte("scheduled_on", a).lte("scheduled_on", b).neq("status", "cancelled");
      const ids = (mj || []).map((x) => x.id);
      const { data: mi } = ids.length ? await supabase.from("invoices").select("job_id, subtotal, tax, total, status").in("job_id", ids) : { data: [] };
      const inv = {};
      for (const i of mi || []) if (BILLED.includes(i.status)) inv[i.job_id] = (inv[i.job_id] || 0) + invoiceNet(i);
      ctx.monthRevenue[jobMonth] = (mj || []).reduce((s, x) => s + (inv[x.id] || Number(x.price) || 0), 0);
    }
  }

  return {
    error: setup.error, job, quote: quote.data || null, invoices: inv.data || [], allocs, labour, profit: jp.data || null, mileage: mil.data || [],
    setup, jobDays, jobMonth, ctx,
  };
}

// every number for the profitability tab
export function computeJob(d) {
  const approved = d.allocs.filter((a) => a.status === "approved");
  const pending = d.allocs.filter((a) => a.status === "pending");
  const buckets = costBuckets(approved.map((a) => ({ ...a, amount: a.cost })), d.labour);
  const mileage = r2((d.mileage || []).reduce((s, t) => s + Number(t.km) * Number(t.rate), 0));
  buckets.other = r2(buckets.other + mileage);
  const invoiced = r2(d.invoices.filter((i) => BILLED.includes(i.status)).reduce((s, i) => s + invoiceNet(i), 0));
  const quoted = r2(d.quote ? quoteNet(d.quote) : Number(d.job.price || 0));
  const revenueForShare = invoiced > 0 ? invoiced : quoted;
  const overhead = allocateOverhead({
    method: d.setup.method, items: d.setup.overhead, jobDays: d.jobDays, jobsPerDay: d.ctx.jobsPerDay,
    jobHoursByMonth: d.ctx.jobHoursByMonth, monthHours: d.ctx.monthHours, jobMonth: d.jobMonth, jobRevenue: revenueForShare, monthRevenue: d.ctx.monthRevenue,
  });
  const salesId = d.quote && d.quote.salesperson_id;
  const salesName = d.quote && d.quote.salesperson_name;
  const rule = ruleFor(d.setup.rules, salesId, salesName);
  const n = jobNumbers({ quoted, invoiced, buckets, overhead, rule });
  const est = (d.profit && d.profit.estimate) || {};
  const estTotal = r2(Object.values(est).reduce((s, v) => s + (Number(v) || 0), 0));
  return {
    ...n, buckets, mileage, pending, pendingTotal: r2(pending.reduce((s, a) => s + a.cost, 0)), rule, salesperson: salesName || "",
    hours: r2(d.labour.reduce((s, l) => s + Number(l.hours), 0)), estimate: est, estTotal,
  };
}

// ---------- saving ----------
export async function saveEstimate(account, jobId, estimate) {
  const { error } = await supabase.from("job_profit").upsert({ job_id: jobId, company_id: account.company.id, estimate, updated_at: new Date().toISOString() }, { onConflict: "job_id" });
  return needs021(error);
}

export async function finalizeJob(account, jobId, numbers, undo = false) {
  const row = undo
    ? { job_id: jobId, company_id: account.company.id, finalized_at: null, finalized_by: null, snapshot: null, commission: null, commission_to: "", updated_at: new Date().toISOString() }
    : {
        job_id: jobId, company_id: account.company.id, finalized_at: new Date().toISOString(), finalized_by: account.user.id,
        snapshot: { ...numbers, rule: undefined, pending: undefined, at: new Date().toISOString() },
        commission: numbers.commission, commission_to: numbers.salesperson || "", updated_at: new Date().toISOString(),
      };
  const { error } = await supabase.from("job_profit").upsert(row, { onConflict: "job_id" });
  return needs021(error);
}

export async function addLabour(account, jobId, entry) {
  const { error } = await supabase.from("labour_entries").insert({
    company_id: account.company.id, job_id: jobId, created_by: account.user.id, source: "manual",
    user_id: entry.user_id || null, worker_name: entry.worker_name || "", work_date: entry.work_date,
    hours: r2(entry.hours), rate: r2(entry.rate), note: entry.note || "",
  });
  return needs021(error);
}
export async function updateLabour(id, patch) {
  const { error } = await supabase.from("labour_entries").update(patch).eq("id", id);
  return needs021(error);
}
export async function deleteLabour(id) {
  const { error } = await supabase.from("labour_entries").delete().eq("id", id);
  return needs021(error);
}

// Hours from the time clock: each crew member's worked hours on the job's day, shared equally between
// the jobs they were on that day. Skips anyone already added from the time clock for that day.
export async function importTimeclock(account, job, labour, rates, team) {
  const day = job.scheduled_on;
  if (!day) return { error: "This job has no date, so there's no time clock to read. Add hours by hand." };
  const crew = job.crew_ids || [];
  if (!crew.length) return { error: "No crew is assigned to this job." };
  const start = new Date(`${day}T00:00:00`);
  const end = new Date(start.getTime() + 86400000);
  const [pu, sameDay] = await Promise.all([
    supabase.from("time_punches").select("user_id, kind, at").in("user_id", crew).gte("at", start.toISOString()).lt("at", end.toISOString()).order("at"),
    supabase.from("jobs").select("id, crew_ids").eq("scheduled_on", day).neq("status", "cancelled"),
  ]);
  const rows = [];
  for (const uid of crew) {
    if (labour.some((l) => l.source === "timeclock" && l.user_id === uid && l.work_date === day)) continue;
    const hours = hoursFromPunches((pu.data || []).filter((p) => p.user_id === uid));
    if (!hours) continue;
    const jobsThatDay = Math.max(1, (sameDay.data || []).filter((j) => (j.crew_ids || []).includes(uid)).length);
    const p = team.find((t) => t.id === uid);
    rows.push({
      company_id: account.company.id, job_id: job.id, created_by: account.user.id, source: "timeclock", user_id: uid,
      worker_name: (p && p.full_name) || "", work_date: day, hours: r2(hours / jobsThatDay), rate: rates[uid] || 0,
      note: jobsThatDay > 1 ? `${hours} h that day, shared across ${jobsThatDay} jobs` : "",
    });
  }
  if (!rows.length) return { error: "No new time clock hours found for this job's crew on that day." };
  const { error } = await supabase.from("labour_entries").insert(rows);
  return error ? { error: needs021(error) } : { added: rows.length, missingRates: rows.filter((r) => !r.rate).length };
}
