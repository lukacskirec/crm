// Dashboard data: which widgets exist, each person's layout, and the numbers.
import { supabase } from "@/lib/supabase";
import { loadLocal, loadCloud } from "@/lib/store";

// size: "small" = 1x1, "medium" = 2x1, "large" = 2x2, "tall" = 1x2, "wide" = full width x 1
// (in the side column every size is one column wide; heights stay the same)
export const SIZES = [
  { key: "small", label: "Small" },
  { key: "medium", label: "Medium" },
  { key: "large", label: "Large" },
  { key: "tall", label: "Tall" },
  { key: "wide", label: "Wide" },
];
export const SIZE_ORDER = SIZES.map((s) => s.key);
// a widget's sizes in the resize order (Small → Medium → Large → Tall → Wide)
export const sizesFor = (id) => SIZE_ORDER.filter((k) => WIDGETS[id] && WIDGETS[id].sizes.includes(k));

// roles: who is allowed to see the widget (null = everyone).
// Matches the database rules: crew never see prices, reps see quotes but not invoices.
// def: the size it's added at. Older sizes stay allowed so saved layouts keep working.
const ALL = ["small", "medium", "large", "tall", "wide"];
export const WIDGETS = {
  quote: { title: "Daily Quote", sizes: ["medium", "wide", "large"], def: "medium", roles: null },
  profit: { title: "Profit (this year vs last)", sizes: ["medium", "large", "wide"], def: "large", roles: ["owner", "manager"] },
  finance: { title: "Financial Summary", sizes: ["medium", "large", "wide"], def: "large", roles: ["owner", "manager"] },
  weather: { title: "Weather", sizes: ["small", "tall", "medium"], def: "medium", roles: null },
  jobs: { title: "Upcoming Jobs", sizes: ["tall", "large", "wide", "medium"], def: "large", roles: null },
  livemap: { title: "Live Map", sizes: ["tall", "large", "wide", "medium"], def: "large", roles: ["owner", "manager"] },
  revenue_month: { title: "Revenue This Month", sizes: ALL, def: "small", roles: ["owner", "manager"] },
  revenue_year: { title: "Revenue This Year", sizes: ALL, def: "small", roles: ["owner", "manager"] },
  owed: { title: "Money Owed", sizes: ALL, def: "small", roles: ["owner", "manager"] },
  quotes_pending: { title: "Quotes Pending", sizes: ALL, def: "small", roles: ["owner", "manager", "rep"] },
  doors_sold: { title: "Doors Sold This Week", sizes: ALL, def: "small", roles: null },
  map: { title: "Door-to-Door Map", sizes: ALL, def: "medium", roles: null },
  goals: { title: "Goals", sizes: ["small", "medium", "tall", "wide"], def: "medium", roles: ["rep", "crew"] },
  team_goals: { title: "Team Goals", sizes: ["medium", "large", "tall", "wide"], def: "medium", roles: ["owner", "manager"] },
  team_chat: { title: "Team Chat", sizes: ["medium", "large", "tall", "wide"], def: "medium", roles: null },
  inbox: { title: "Inbox", sizes: ["small", "medium", "tall", "wide"], def: "medium", roles: ["owner", "manager", "rep"] },
  followups: { title: "Follow-ups", sizes: ["small", "medium", "wide"], def: "medium", roles: ["owner", "manager"] },
  reviews: { title: "Reviews", sizes: ["small", "medium", "wide"], def: "small", roles: ["owner", "manager"] },
  referrals: { title: "Referrals", sizes: ["small", "medium", "wide"], def: "small", roles: ["owner", "manager"] },
  pipeline: { title: "Pipeline", sizes: ["small", "medium", "wide"], def: "medium", roles: ["owner", "manager", "rep"] },
};

export const DEFAULT_LAYOUT = [
  { id: "quote", size: "medium" },
  { id: "profit", size: "large" },
  { id: "finance", size: "large" },
  { id: "weather", size: "medium" },
  { id: "jobs", size: "large" },
  { id: "livemap", size: "large" },
  { id: "revenue_month", size: "small" },
  { id: "owed", size: "small" },
  { id: "revenue_year", size: "medium" },
  { id: "quotes_pending", size: "small" },
  { id: "doors_sold", size: "small" },
  { id: "map", size: "medium" },
  { id: "goals", size: "medium" },
  { id: "team_goals", size: "medium" },
  { id: "team_chat", size: "medium" },
  { id: "inbox", size: "medium" },
  { id: "followups", size: "medium" },
  { id: "reviews", size: "small" },
  { id: "referrals", size: "small" },
  { id: "pipeline", size: "medium" },
];

export const EXPENSE_CATEGORIES = [
  { key: "fuel", label: "Fuel" },
  { key: "materials", label: "Materials" },
  { key: "equipment", label: "Equipment" },
  { key: "labour", label: "Labour" },
  { key: "insurance", label: "Insurance" },
  { key: "other", label: "Other" },
];

export function canSee(id, role) {
  const w = WIDGETS[id];
  if (!w) return false;
  if (!w.roles || !role) return true; // local mode has no role: show everything
  return w.roles.includes(role);
}

// Layout-wide options ride along in the saved list as one { id: "_meta" } entry (e.g. the side column).
export function splitMeta(layout) {
  const list = Array.isArray(layout) ? layout : [];
  const m = list.find((i) => i && i.id === "_meta");
  return { items: list.filter((i) => !i || i.id !== "_meta"), meta: { sideOn: !!(m && m.sideOn) } };
}
export const withMeta = (items, meta) => (meta && meta.sideOn ? [...items, { id: "_meta", sideOn: true }] : items);

// Drop unknown widgets, duplicates, bad sizes, and widgets this role can't see. Keeps the "_meta" entry.
export function cleanLayout(layout, role) {
  const { items, meta } = splitMeta(layout);
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item || !WIDGETS[item.id] || seen.has(item.id) || !canSee(item.id, role)) continue;
    seen.add(item.id);
    const sizes = WIDGETS[item.id].sizes;
    const clean = { id: item.id, size: sizes.includes(item.size) ? item.size : WIDGETS[item.id].def || sizes[0] };
    if (item.collapsed === true) clean.collapsed = true;
    if (item.min === true) clean.min = true;     // minimized to a one-line bar
    if (item.side === true) clean.side = true;   // in the right-side column (bigger screens)
    out.push(clean);
  }
  return withMeta(out, meta);
}

export function defaultLayout(role) {
  return cleanLayout(DEFAULT_LAYOUT, role);
}

// ---------------- small device storage helpers ----------------
function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

// ---------------- layout storage ----------------
const layoutKey = (userId) => `dash_layout_v1_${userId || "local"}`;

// People who saved a layout before a widget existed get it added once, in its default
// spot. If they remove it later, it stays removed.
const NEW_WIDGETS = ["profit", "finance", "weather", "jobs", "livemap", "goals", "team_goals", "team_chat", "inbox", "followups", "reviews", "referrals", "pipeline"];

function offerNewWidgets(layout, userId, role) {
  const { items, meta } = splitMeta(layout);
  let next = items;
  for (const id of NEW_WIDGETS) {
    const flag = id === "profit" ? `dash_profit_offered_${userId || "local"}` : `dash_offered_${id}_${userId || "local"}`;
    if (readJSON(flag) || !canSee(id, role)) continue;
    writeJSON(flag, true);
    if (next.some((i) => i.id === id)) continue;
    // put it right after the closest widget that comes before it in the default order
    const order = DEFAULT_LAYOUT.map((i) => i.id);
    let at = 0;
    for (let k = order.indexOf(id) - 1; k >= 0; k--) {
      const found = next.findIndex((i) => i.id === order[k]);
      if (found >= 0) { at = found + 1; break; }
    }
    next = next.slice();
    next.splice(at, 0, { ...DEFAULT_LAYOUT.find((i) => i.id === id) });
  }
  return next === items ? layout : withMeta(next, meta);
}

function markAllOffered(userId) {
  for (const id of NEW_WIDGETS) {
    writeJSON(id === "profit" ? `dash_profit_offered_${userId || "local"}` : `dash_offered_${id}_${userId || "local"}`, true);
  }
}

// Cloud first; falls back to this device if the table isn't set up yet.
export async function loadLayout(userId, role) {
  let saved = null;
  if (supabase && userId) {
    const { data, error } = await supabase
      .from("dashboard_layouts")
      .select("layout")
      .eq("user_id", userId)
      .maybeSingle();
    if (!error && data && Array.isArray(data.layout) && splitMeta(data.layout).items.length) {
      writeJSON(layoutKey(userId), data.layout);
      saved = data.layout;
    }
  }
  if (!saved) {
    const local = readJSON(layoutKey(userId));
    if (local && splitMeta(local).items.length) saved = local;
  }
  if (!saved) {
    markAllOffered(userId);
    return defaultLayout(role);
  }
  const cleaned = cleanLayout(saved, role);
  const offered = offerNewWidgets(cleaned, userId, role);
  if (offered !== cleaned) await saveLayout(userId, offered); // keep it there next time
  return offered;
}

export async function saveLayout(userId, layout) {
  writeJSON(layoutKey(userId), layout);
  if (!supabase || !userId) return { ok: true };
  const { error } = await supabase
    .from("dashboard_layouts")
    .upsert({ user_id: userId, layout, updated_at: new Date().toISOString() });
  return { ok: !error, error };
}

// ---------------- dates ----------------
function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
// Week starts Monday
export function startOfWeek(d = new Date()) {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (s.getDay() + 6) % 7;
  s.setDate(s.getDate() - dow);
  return s;
}
export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const num = (v) => Number(v) || 0;

// ---------------- doors ----------------
// When was this pin marked sold? Latest "sold" entry in its history.
function soldAt(pin) {
  if (pin.status !== "sold") return null;
  const hits = (pin.history || []).filter((h) => h && h.status === "sold" && h.at);
  if (hits.length) return Math.max(...hits.map((h) => num(h.at)));
  return pin.updatedAt || pin.createdAt || null;
}

function pinStats(pins) {
  const weekStart = startOfWeek().getTime();
  const soldThisWeek = pins.filter((p) => {
    const t = soldAt(p);
    return t && t >= weekStart;
  }).length;
  const knockedThisWeek = pins.filter((p) => (p.updatedAt || 0) >= weekStart).length;
  return { soldThisWeek, knockedThisWeek };
}

// ---------------- profit by year ----------------
// years[2026] = { revenue, expenses, revMonths[12], expMonths[12] }
function yearBucket(years, y) {
  if (!years[y]) years[y] = { revenue: 0, expenses: 0, revMonths: Array(12).fill(0), expMonths: Array(12).fill(0), byCat: {}, catMonths: {} };
  return years[y];
}

// Totals for a year: the saved snapshot if one exists for a finished year, otherwise live data.
export function yearTotals(profit, year) {
  const live = profit.years[year];
  const snap = year < profit.thisYear ? profit.summaries[year] : null;
  if (snap) {
    const revenue = num(snap.revenue);
    const expenses = num(snap.expenses);
    return { revenue, expenses, profit: revenue - expenses, hasData: true, fromSnapshot: true };
  }
  if (live) {
    return { revenue: live.revenue, expenses: live.expenses, profit: live.revenue - live.expenses, hasData: live.revenue > 0 || live.expenses > 0 };
  }
  return { revenue: 0, expenses: 0, profit: 0, hasData: false };
}

// Years worth showing in the year picker, newest first. Always includes this year.
export function profitYears(profit) {
  const ys = new Set([profit.thisYear]);
  for (const y of Object.keys(profit.years)) if (yearTotals(profit, +y).hasData) ys.add(+y);
  for (const y of Object.keys(profit.summaries)) ys.add(+y);
  return [...ys].filter((y) => y <= profit.thisYear).sort((a, b) => b - a);
}

const LOCAL_EXPENSES = "local_expenses_v1";

export async function addExpense(account, { amount, category, spentOn, description }) {
  const row = {
    amount: Math.round(num(amount) * 100) / 100,
    category,
    spent_on: spentOn,
    description: description || "",
  };
  if (!(row.amount > 0)) return { ok: false, error: { message: "Enter an amount above $0" } };
  if (!account || account.mode === "local") {
    const list = readJSON(LOCAL_EXPENSES) || [];
    list.push({ ...row, created_at: new Date().toISOString() });
    writeJSON(LOCAL_EXPENSES, list);
    return { ok: true };
  }
  const { error } = await supabase.from("expenses").insert({
    ...row,
    company_id: account.company.id,
    created_by: account.user.id,
  });
  return { ok: !error, error };
}

// ---------------- all the numbers ----------------
const EMPTY = {
  revenueMonth: 0, paidMonthCount: 0,
  revenueYear: 0, paidYearCount: 0,
  owed: 0, owedCount: 0, overdueCount: 0,
  quotesPending: 0, quotesPendingTotal: 0,
  soldThisWeek: 0, knockedThisWeek: 0,
  missingTables: false,
  missingProfitTables: false,
  missingAppTables: false,
};

// Real numbers only. Anything that doesn't exist yet comes back as 0.
export async function loadStats(account) {
  const now = new Date();
  const thisYear = now.getFullYear();
  const stats = { ...EMPTY, profit: { thisYear, years: {}, summaries: {} }, jobs: [], crewNames: {} };
  const profit = stats.profit;

  if (!account || account.mode === "local") {
    Object.assign(stats, pinStats(loadLocal()));
    for (const e of readJSON(LOCAL_EXPENSES) || []) addExpenseToYears(profit, e);
    const today = todayISO(now);
    stats.jobs = (readJSON("local_jobs_v1") || [])
      .filter((j) => j.scheduled_on >= today && (j.status === "scheduled" || j.status === "in_progress"))
      .sort((a, b) => (a.scheduled_on + (a.start_time || "")).localeCompare(b.scheduled_on + (b.start_time || "")))
      .slice(0, 5);
    return stats;
  }

  const role = account.profile && account.profile.role;
  const jobs = [];

  jobs.push(
    loadCloud()
      .then((pins) => Object.assign(stats, pinStats(pins)))
      .catch(() => {})
  );

  if (canSee("revenue_month", role)) {
    jobs.push(
      supabase
        .from("invoices")
        .select("status, total, amount_paid, paid_at, due_date")
        .neq("status", "void")
        .then(({ data, error }) => {
          if (error) {
            stats.missingTables = true;
            return;
          }
          const m = startOfMonth(now).getTime();
          for (const inv of data || []) {
            if (inv.status === "paid" && inv.paid_at) {
              const d = new Date(inv.paid_at);
              const total = num(inv.total);
              const b = yearBucket(profit.years, d.getFullYear());
              b.revenue += total;
              b.revMonths[d.getMonth()] += total;
              if (d.getFullYear() === thisYear) { stats.revenueYear += total; stats.paidYearCount++; }
              if (d.getTime() >= m) { stats.revenueMonth += total; stats.paidMonthCount++; }
            } else if (inv.status === "sent" || inv.status === "partially_paid" || inv.status === "overdue") {
              const left = Math.max(0, num(inv.total) - num(inv.amount_paid));
              if (left > 0) {
                stats.owed += left;
                stats.owedCount++;
                // overdue = past the due date and not fully paid
                if (inv.status === "overdue" || (inv.due_date && inv.due_date < todayISO(now))) stats.overdueCount++;
              }
            }
          }
        })
    );
  }

  if (canSee("profit", role)) {
    jobs.push(
      supabase.from("expenses").select("*").then(({ data, error }) => {
        if (error) {
          stats.missingProfitTables = true;
          return;
        }
        // pending (not yet approved) and rejected expenses don't count
        for (const e of data || []) if (!e.status || e.status === "approved") addExpenseToYears(profit, e);
      })
    );
    jobs.push(
      supabase.from("year_summaries").select("year, revenue, expenses, profit").then(({ data, error }) => {
        if (error) {
          stats.missingProfitTables = true;
          return;
        }
        for (const s of data || []) profit.summaries[s.year] = s;
      })
    );
  }

  jobs.push(
    supabase
      .from("jobs")
      .select("id, customer_name, address, scheduled_on, start_time, crew_ids, status")
      .gte("scheduled_on", todayISO(now))
      .in("status", ["scheduled", "in_progress"])
      .order("scheduled_on")
      .order("start_time", { nullsFirst: true })
      .limit(5)
      .then(({ data, error }) => {
        if (error) {
          stats.missingAppTables = true;
          return;
        }
        stats.jobs = data || [];
      })
  );
  if (account.company) {
    jobs.push(
      supabase
        .from("profiles")
        .select("id, full_name")
        .eq("company_id", account.company.id)
        .then(({ data }) => {
          for (const p of data || []) stats.crewNames[p.id] = p.full_name || "Teammate";
        })
    );
  }

  if (canSee("quotes_pending", role)) {
    jobs.push(
      supabase
        .from("quotes")
        .select("total")
        .eq("status", "sent")
        .then(({ data, error }) => {
          if (error) {
            stats.missingTables = true;
            return;
          }
          stats.quotesPending = (data || []).length;
          stats.quotesPendingTotal = (data || []).reduce((s, q) => s + num(q.total), 0);
        })
    );
  }

  await Promise.all(jobs);

  // New year: save last year's final totals once (never deletes anything).
  if (canSee("profit", role) && !stats.missingProfitTables && account.company) {
    await snapshotLastYear(profit, account.company.id);
  }

  return stats;
}

// expenses.spent_on is a plain date ("2026-03-14"): read it as-is so time zones can't shift it.
function addExpenseToYears(profit, e) {
  const parts = String(e.spent_on || "").split("-");
  const y = +parts[0];
  const m = +parts[1] - 1;
  if (!y || !(m >= 0 && m < 12)) return;
  const amt = num(e.amount);
  const b = yearBucket(profit.years, y);
  b.expenses += amt;
  b.expMonths[m] += amt;
  const cat = e.category || "other";
  b.byCat[cat] = (b.byCat[cat] || 0) + amt;
  if (!b.catMonths[cat]) b.catMonths[cat] = Array(12).fill(0);
  b.catMonths[cat][m] += amt;
}

async function snapshotLastYear(profit, companyId) {
  const last = profit.thisYear - 1;
  if (profit.summaries[last]) return;
  const live = profit.years[last];
  if (!live || (live.revenue <= 0 && live.expenses <= 0)) return; // nothing happened that year
  const row = {
    company_id: companyId,
    year: last,
    revenue: Math.round(live.revenue * 100) / 100,
    expenses: Math.round(live.expenses * 100) / 100,
    profit: Math.round((live.revenue - live.expenses) * 100) / 100,
  };
  const { error } = await supabase
    .from("year_summaries")
    .upsert(row, { onConflict: "company_id,year", ignoreDuplicates: true });
  if (!error) profit.summaries[last] = row;
}

// ---------------- "since your last visit" ----------------
// Remembers the numbers this person last saw on this device, and reports what went up.
export function checkWins(userId, stats, now = new Date()) {
  const key = `dash_seen_v1_${userId || "local"}`;
  const last = readJSON(key);
  const week = startOfWeek(now).getTime();
  const month = `${now.getFullYear()}-${now.getMonth()}`;
  const wins = {};
  if (last) {
    if (last.week === week && stats.soldThisWeek > num(last.doors)) wins.doors_sold = stats.soldThisWeek - num(last.doors);
    if (last.month === month && stats.revenueMonth > num(last.revenue)) wins.revenue_month = stats.revenueMonth - num(last.revenue);
  }
  writeJSON(key, { week, doors: stats.soldThisWeek, month, revenue: stats.revenueMonth });
  return wins;
}

// ---------------- formatting ----------------
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
export function formatMoney(n) {
  const v = Math.round(num(n));
  return v < 0 ? `-${money.format(-v)}` : money.format(v);
}

// ---------------- greeting ----------------
export function partOfDay(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

const GREETINGS = {
  morning: { text: "Good morning", emoji: "☀️" },
  afternoon: { text: "Good afternoon", emoji: "🌤️" },
  evening: { text: "Good evening", emoji: "🌙" },
};

export function greetingFor(date = new Date()) {
  return GREETINGS[partOfDay(date)].text;
}
export function greetingEmoji(date = new Date()) {
  return GREETINGS[partOfDay(date)].emoji;
}

export function firstName(account) {
  if (!account || account.mode === "local") return "";
  const full =
    (account.profile && account.profile.full_name) ||
    (account.user && account.user.user_metadata && account.user.user_metadata.full_name) ||
    "";
  const first = full.trim().split(/\s+/)[0];
  if (first) return first;
  const email = (account.user && account.user.email) || "";
  const prefix = email.split("@")[0] || "";
  return prefix ? prefix.charAt(0).toUpperCase() + prefix.slice(1) : "";
}
