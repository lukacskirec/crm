// Payroll prep, owners/managers: timesheets, approvals, pay rates, the pay period summary and its downloads.
// Database update 039. Crewly hands hours and gross pay to Wagepoint / QuickBooks Payroll; it doesn't do tax.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { toCsv, downloadText } from "@/lib/financeExport";
import { withDefaults, personPay, dayIn, addDays, periodLabel, hoursOf, r2, rateFor } from "@/lib/payrollMath";

const needs039 = (e) => (e && /time_entries|pay_rates|timesheet|pay_periods|payroll|clock_|schema cache|does not exist|PGRST202/i.test(`${e.message || ""} ${e.code || ""}`) ? setupMsg("039") : e ? e.message : null);
export const browserTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Toronto"; } catch { return "America/Toronto"; } };

export async function loadPayrollSettings(account) {
  const { data, error } = await supabase.from("company_settings").select("payroll").eq("company_id", account.company.id).maybeSingle();
  if (error) return { error: needs039(error), settings: withDefaults(null) };
  return { settings: withDefaults(data && data.payroll), saved: !!(data && data.payroll && Object.keys(data.payroll).length) };
}
export async function savePayrollSettings(account, settings) {
  const payroll = { ...withDefaults(settings), tz: settings.tz || browserTz() };
  const { error } = await supabase.from("company_settings").upsert({ company_id: account.company.id, payroll }, { onConflict: "company_id" });
  return needs039(error);
}

export async function loadTeam(account) {
  const { data } = await supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).order("full_name");
  return data || [];
}

// Everything for one pay period. Pulls a week either side so a work week crossing the period edge counts right.
export async function loadPeriod(account, period, settings, { userId = null } = {}) {
  const from = new Date(`${addDays(period.start, -7)}T00:00:00Z`).toISOString();
  const to = new Date(`${addDays(period.end, 2)}T00:00:00Z`).toISOString();
  let q = supabase.from("time_entries").select("*").gte("started_at", from).lt("started_at", to).order("started_at");
  if (userId) q = q.eq("user_id", userId);
  const manager = !userId;
  const [ent, open, rates, appr, paid, edits, jp, aw] = await Promise.all([
    q,
    userId ? supabase.from("time_entries").select("*").eq("user_id", userId).is("ended_at", null).lt("started_at", to) : supabase.from("time_entries").select("*").is("ended_at", null).lt("started_at", to),
    manager ? supabase.from("pay_rates").select("*") : { data: [] },
    manager ? supabase.from("timesheet_approvals").select("*").eq("period_start", period.start) : { data: [] },
    manager ? supabase.from("pay_periods").select("*").eq("period_start", period.start).maybeSingle() : { data: null },
    manager ? supabase.from("timesheet_edits").select("*").gte("edited_at", from).order("edited_at", { ascending: false }).limit(300) : { data: [] },
    manager ? supabase.from("job_profit").select("job_id, finalized_at, commission, commission_to").not("finalized_at", "is", null)
      .gte("finalized_at", `${addDays(period.start, -1)}T00:00:00Z`).lte("finalized_at", `${addDays(period.end, 1)}T23:59:59Z`) : { data: [] },
    // goal bonuses earned in this period (041; empty if not run)
    manager ? supabase.from("goal_awards").select("user_id, goal_name, amount, earned_on").eq("revoked", false).gt("amount", 0).gte("earned_on", period.start).lte("earned_on", period.end) : { data: [] },
  ]);
  const err = ent.error || rates.error || appr.error;
  if (err) return { error: needs039(err) };
  const byId = new Map();
  for (const e of [...(ent.data || []), ...(open.data || [])]) byId.set(e.id, e);
  const entries = [...byId.values()].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  const jobIds = [...new Set(entries.map((e) => e.job_id).filter(Boolean))];
  const jobs = jobIds.length ? (await supabase.from("jobs").select("id, customer_name, service, scheduled_on").in("id", jobIds)).data || [] : [];
  const tz = settings.tz || browserTz();
  return {
    entries, tz,
    jobs: Object.fromEntries(jobs.map((j) => [j.id, j])),
    rates: Object.fromEntries((rates.data || []).map((r) => [r.user_id, r])),
    approvals: Object.fromEntries((appr.data || []).map((a) => [a.user_id, a])),
    paid: paid.data || null,
    edits: edits.data || [],
    bonuses: aw && !aw.error ? aw.data || [] : [],
    commissions: (jp.data || []).filter((p) => { const d = dayIn(p.finalized_at, tz); return d >= period.start && d <= period.end && Number(p.commission) > 0; }),
  };
}

const norm = (s) => String(s || "").trim().toLowerCase();

// One row per person who has time (or a salary) in the period, plus totals and warnings.
export function computePeriod(raw, team, period, settings) {
  const s = withDefaults(settings);
  const rows = [];
  for (const p of team) {
    const mine = raw.entries.filter((e) => e.user_id === p.id);
    const rate = raw.rates[p.id] || null;
    const commission = raw.commissions.filter((c) => norm(c.commission_to) && norm(c.commission_to) === norm(p.full_name)).reduce((t, c) => t + Number(c.commission), 0);
    const pay = personPay({ entries: mine, rate, jobs: raw.jobs, settings: s, period, commission, tz: raw.tz });
    const inPeriod = mine.filter((e) => { const d = dayIn(e.started_at, raw.tz); return d >= period.start && d <= period.end; });
    const bonuses = (raw.bonuses || []).filter((b) => b.user_id === p.id);
    const bonus = r2(bonuses.reduce((t, b) => t + Number(b.amount || 0), 0));
    if (!inPeriod.length && !(rate && rate.pay_type === "salary") && !commission && !pay.open && !bonus) continue;
    // goal bonuses: added to gross pay (not to vacation pay)
    rows.push({ person: p, rate, entries: inPeriod, approved: raw.approvals[p.id] || null, ...pay, bonus, bonuses, total: r2(pay.total + bonus) });
  }
  const sum = (k) => r2(rows.reduce((t, x) => t + (Number(x[k]) || 0), 0));
  const totals = { hours: sum("hours"), regular: sum("regular"), overtime_hours: sum("overtime_hours"), wages: sum("wages"), overtime: sum("overtime"), commission: sum("commission"), vacation: sum("vacation"), bonus: sum("bonus"), total: sum("total"), off_job_wages: sum("off_job_wages") };
  const warnings = [];
  const unapproved = rows.filter((x) => !x.approved && x.hours > 0);
  if (unapproved.length) warnings.push(`${unapproved.length} timesheet${unapproved.length === 1 ? " isn't" : "s aren't"} approved yet: ${unapproved.map((x) => x.person.full_name || "No name").join(", ")}.`);
  const noRate = rows.filter((x) => x.noRate);
  if (noRate.length) warnings.push(`No pay rate for ${noRate.map((x) => x.person.full_name || "No name").join(", ")}. Their hours show $0 until you add one on the Team page.`);
  const open = rows.filter((x) => x.open);
  if (open.length) warnings.push(`${open.map((x) => x.person.full_name || "No name").join(", ")} ${open.length === 1 ? "is" : "are"} still clocked in, so that shift isn't counted yet.`);
  return { rows, totals, warnings };
}

// ---------- changes ----------
export async function approve(account, userIds, period) {
  const rows = userIds.map((u) => ({ company_id: account.company.id, user_id: u, period_start: period.start, period_end: period.end, approved_by: account.user.id }));
  const { error } = await supabase.from("timesheet_approvals").upsert(rows, { onConflict: "company_id,user_id,period_start", ignoreDuplicates: true });
  return needs039(error);
}
export async function unlock(account, userId, period) {
  const { error } = await supabase.from("timesheet_approvals").delete().eq("company_id", account.company.id).eq("user_id", userId).eq("period_start", period.start);
  return needs039(error);
}
export async function editEntry(id, f) {
  const { error } = await supabase.rpc("edit_time_entry", { p_id: id, p_start: f.start, p_end: f.end || null, p_job: f.job || null, p_kind: f.kind || "work", p_note: f.note || "", p_reason: f.reason || "" });
  return needs039(error);
}
export async function addEntry(userId, f) {
  const { error } = await supabase.rpc("add_time_entry", { p_user: userId, p_start: f.start, p_end: f.end, p_job: f.job || null, p_kind: f.kind || "work", p_note: f.note || "", p_reason: f.reason || "" });
  return needs039(error);
}
export async function deleteEntry(id, reason) {
  const { error } = await supabase.rpc("delete_time_entry", { p_id: id, p_reason: reason || "" });
  return needs039(error);
}
export async function savePayRate(account, userId, r) {
  const { error } = await supabase.from("pay_rates").upsert({
    company_id: account.company.id, user_id: userId, pay_type: r.pay_type, hourly_wage: r2(r.hourly_wage), salary_per_period: r2(r.salary_per_period),
    job_rates: r.job_rates || {}, updated_at: new Date().toISOString(),
  }, { onConflict: "company_id,user_id" });
  return needs039(error);
}
export async function saveCostRate(account, userId, cost) {
  const { error } = await supabase.from("employee_rates").upsert({ company_id: account.company.id, user_id: userId, hourly_cost: r2(cost), updated_at: new Date().toISOString() }, { onConflict: "company_id,user_id" });
  return error ? error.message : null;
}
export async function markPaid(account, period, result, undo = false) {
  const row = undo
    ? { company_id: account.company.id, period_start: period.start, period_end: period.end, paid_at: null, paid_by: null, totals: {} }
    : { company_id: account.company.id, period_start: period.start, period_end: period.end, paid_at: new Date().toISOString(), paid_by: account.user.id,
      totals: { ...result.totals, people: result.rows.map((x) => ({ id: x.person.id, name: x.person.full_name, hours: x.hours, overtime_hours: x.overtime_hours, bonus: x.bonus, total: x.total })) } };
  const { error } = await supabase.from("pay_periods").upsert(row, { onConflict: "company_id,period_start" });
  return needs039(error);
}
export async function pastPeriods() {
  const { data } = await supabase.from("pay_periods").select("*").not("paid_at", "is", null).order("period_start", { ascending: false }).limit(26);
  return data || [];
}

// ---------- downloads ----------
const fileDate = (p) => `${p.start}_to_${p.end}`;
const money = (n) => (Number(n) || 0).toFixed(2);

// Wagepoint's "Hours and incomes" screen: hours, overtime, vacation and commission per person
export function wagepointCsv(result, period, settings) {
  const s = withDefaults(settings);
  downloadText(`crewly-payroll-wagepoint_${fileDate(period)}.csv`, toCsv([
    ["Employee", "Pay type", "Regular hours", "Overtime hours", `Overtime rate (x${s.ot_mult})`, "Regular pay", "Overtime pay", "Commission", `Vacation pay (${s.vacation_pct}%)`, "Bonus", "Bonus for", "Gross pay", "Pay period start", "Pay period end"],
    ...result.rows.map((x) => [x.person.full_name || "", x.salary ? "Salary" : "Hourly", x.regular, x.overtime_hours, s.ot_mult, money(x.wages), money(x.overtime), money(x.commission), money(x.vacation), money(x.bonus), (x.bonuses || []).map((b) => b.goal_name).join("; "), money(x.total), period.start, period.end]),
    ["Total", "", result.totals.regular, result.totals.overtime_hours, "", money(result.totals.wages), money(result.totals.overtime), money(result.totals.commission), money(result.totals.vacation), money(result.totals.bonus), "", money(result.totals.total), "", ""],
  ]));
}

// QuickBooks: one line per day per person per job (the "time activity" layout QuickBooks import tools read), then the totals
export function quickbooksCsv(result, period, raw) {
  const lines = [];
  for (const x of result.rows) {
    const byKey = {};
    for (const e of x.entries.filter((e) => e.kind === "work" && e.ended_at)) {
      const day = dayIn(e.started_at, raw.tz);
      const j = raw.jobs[e.job_id] || null;
      const k = `${day}|${e.job_id || ""}`;
      byKey[k] = byKey[k] || { day, job: j, hours: 0 };
      byKey[k].hours += hoursOf(e);
    }
    for (const v of Object.values(byKey).sort((a, b) => a.day.localeCompare(b.day))) {
      const m = Math.round(v.hours * 60);
      lines.push([v.day, x.person.full_name || "", v.job ? v.job.customer_name || "" : "", v.job ? v.job.service || "" : "Not on a job", `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`, r2(v.hours), money(r2(v.hours) * rateFor(x.rate, v.job)), "Yes"]);
    }
  }
  const summary = result.rows.map((x) => ["", x.person.full_name || "", "", "PERIOD TOTAL", "", x.hours, money(x.total), `Regular ${x.regular} h, overtime ${x.overtime_hours} h, vacation ${money(x.vacation)}, commission ${money(x.commission)}${x.bonus ? `, bonus ${money(x.bonus)} (${(x.bonuses || []).map((b) => b.goal_name).join("; ")})` : ""}`]);
  downloadText(`crewly-payroll-quickbooks_${fileDate(period)}.csv`, toCsv([
    ["Activity Date", "Employee", "Customer", "Service", "Duration (hh:mm)", "Hours", "Pay", "Billable"],
    ...lines, [], ["", "", "", "Summary", "", "", "", ""], ...summary,
  ]));
}

export function payrollPrintable(result, period, settings, company) {
  const s = withDefaults(settings);
  const w = window.open("", "_blank");
  if (!w) return false;
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const $ = (n) => `$${(Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const rows = result.rows.map((x) => `<tr><td>${esc(x.person.full_name || "No name")}${x.salary ? " <small>(salary)</small>" : ""}</td><td>${x.regular}</td><td>${x.overtime_hours}</td><td>${$(x.wages)}</td><td>${$(x.overtime)}</td><td>${$(x.commission)}</td><td>${$(x.vacation)}</td><td>${$(x.bonus)}</td><td><b>${$(x.total)}</b></td><td>${x.approved ? "✓" : "—"}</td></tr>`).join("");
  const t = result.totals;
  w.document.write(`<!doctype html><html><head><title>Payroll ${esc(periodLabel(period))}</title><style>
    body{font-family:system-ui,-apple-system,sans-serif;color:#111;margin:32px} h1{font-size:22px;margin:0} p{color:#555;margin:4px 0 18px}
    table{width:100%;border-collapse:collapse;font-size:13px} th,td{padding:8px 6px;border-bottom:1px solid #ddd;text-align:right} th:first-child,td:first-child{text-align:left}
    th{font-size:11px;text-transform:uppercase;color:#666} tfoot td{font-weight:700;border-top:2px solid #111} .warn{background:#fff6e0;padding:8px 10px;border-radius:6px;font-size:12px;margin:4px 0}
    .foot{margin-top:22px;font-size:11px;color:#777}</style></head><body>
    <h1>${esc(company || "")} payroll summary</h1><p>Pay period ${esc(periodLabel(period))} · overtime after ${s.ot_after} h a week at ×${s.ot_mult} · vacation pay ${s.vacation_pct}%</p>
    ${result.warnings.map((x) => `<div class="warn">${esc(x)}</div>`).join("")}
    <table><thead><tr><th>Employee</th><th>Reg. hours</th><th>OT hours</th><th>Regular pay</th><th>OT pay</th><th>Commission</th><th>Vacation</th><th>Bonus</th><th>Gross</th><th>Approved</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td>Total</td><td>${t.regular}</td><td>${t.overtime_hours}</td><td>${$(t.wages)}</td><td>${$(t.overtime)}</td><td>${$(t.commission)}</td><td>${$(t.vacation)}</td><td>${$(t.bonus)}</td><td>${$(t.total)}</td><td></td></tr></tfoot></table>
    <p class="foot">Gross pay before deductions. CPP, EI, income tax and remittances are calculated by your payroll service. Made with Crewly.</p>
    <script>setTimeout(function(){window.print()},300)</script></body></html>`);
  w.document.close();
  return true;
}
