// Dashboard data: which widgets exist, each person's layout, and the numbers.
import { supabase } from "@/lib/supabase";
import { loadLocal, loadCloud } from "@/lib/store";

// size: "small" = 1x1, "medium" = 2x1, "large" = 2x2
export const SIZES = [
  { key: "small", label: "Small" },
  { key: "medium", label: "Medium" },
  { key: "large", label: "Large" },
];

// roles: who is allowed to see the widget (null = everyone).
// Matches the database rules: crew never see prices, reps see quotes but not invoices.
export const WIDGETS = {
  quote: { title: "Daily Quote", sizes: ["medium", "large"], roles: null },
  revenue_month: { title: "Revenue This Month", sizes: ["small", "medium", "large"], roles: ["owner", "manager"] },
  revenue_year: { title: "Revenue This Year", sizes: ["small", "medium", "large"], roles: ["owner", "manager"] },
  owed: { title: "Money Owed", sizes: ["small", "medium", "large"], roles: ["owner", "manager"] },
  quotes_pending: { title: "Quotes Pending", sizes: ["small", "medium", "large"], roles: ["owner", "manager", "rep"] },
  doors_sold: { title: "Doors Sold This Week", sizes: ["small", "medium", "large"], roles: null },
  map: { title: "Door-to-Door Map", sizes: ["small", "medium", "large"], roles: null },
};

export const DEFAULT_LAYOUT = [
  { id: "quote", size: "medium" },
  { id: "revenue_month", size: "small" },
  { id: "owed", size: "small" },
  { id: "revenue_year", size: "medium" },
  { id: "quotes_pending", size: "small" },
  { id: "doors_sold", size: "small" },
  { id: "map", size: "medium" },
];

export function canSee(id, role) {
  const w = WIDGETS[id];
  if (!w) return false;
  if (!w.roles || !role) return true; // local mode has no role: show everything
  return w.roles.includes(role);
}

// Drop unknown widgets, duplicates, bad sizes, and widgets this role can't see.
export function cleanLayout(layout, role) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(layout) ? layout : []) {
    if (!item || !WIDGETS[item.id] || seen.has(item.id) || !canSee(item.id, role)) continue;
    seen.add(item.id);
    const sizes = WIDGETS[item.id].sizes;
    out.push({ id: item.id, size: sizes.includes(item.size) ? item.size : sizes[0] });
  }
  return out;
}

export function defaultLayout(role) {
  return cleanLayout(DEFAULT_LAYOUT, role);
}

// ---------------- layout storage ----------------
const localKey = (userId) => `dash_layout_v1_${userId || "local"}`;

function readLocal(userId) {
  try {
    const raw = localStorage.getItem(localKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeLocal(userId, layout) {
  try {
    localStorage.setItem(localKey(userId), JSON.stringify(layout));
  } catch {}
}

// Cloud first; falls back to this device if the table isn't set up yet.
export async function loadLayout(userId, role) {
  if (supabase && userId) {
    const { data, error } = await supabase
      .from("dashboard_layouts")
      .select("layout")
      .eq("user_id", userId)
      .maybeSingle();
    if (!error && data && Array.isArray(data.layout) && data.layout.length) {
      writeLocal(userId, data.layout);
      return cleanLayout(data.layout, role);
    }
  }
  const local = readLocal(userId);
  return local && local.length ? cleanLayout(local, role) : defaultLayout(role);
}

export async function saveLayout(userId, layout) {
  writeLocal(userId, layout);
  if (!supabase || !userId) return { ok: true };
  const { error } = await supabase
    .from("dashboard_layouts")
    .upsert({ user_id: userId, layout, updated_at: new Date().toISOString() });
  return { ok: !error, error };
}

// ---------------- numbers ----------------
function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function startOfYear(d = new Date()) {
  return new Date(d.getFullYear(), 0, 1);
}
// Week starts Monday
export function startOfWeek(d = new Date()) {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (s.getDay() + 6) % 7;
  s.setDate(s.getDate() - dow);
  return s;
}

const num = (v) => Number(v) || 0;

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

const EMPTY = {
  revenueMonth: 0, paidMonthCount: 0,
  revenueYear: 0, paidYearCount: 0,
  owed: 0, owedCount: 0, overdueCount: 0,
  quotesPending: 0, quotesPendingTotal: 0,
  soldThisWeek: 0, knockedThisWeek: 0,
  missingTables: false,
};

// Real numbers only. Anything that doesn't exist yet comes back as 0.
export async function loadStats(account) {
  const stats = { ...EMPTY };

  if (!account || account.mode === "local") {
    Object.assign(stats, pinStats(loadLocal()));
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
        .select("status, total, amount_paid, paid_at")
        .neq("status", "void")
        .then(({ data, error }) => {
          if (error) {
            stats.missingTables = true;
            return;
          }
          const m = startOfMonth().getTime();
          const y = startOfYear().getTime();
          for (const inv of data || []) {
            if (inv.status === "paid" && inv.paid_at) {
              const t = new Date(inv.paid_at).getTime();
              if (t >= y) { stats.revenueYear += num(inv.total); stats.paidYearCount++; }
              if (t >= m) { stats.revenueMonth += num(inv.total); stats.paidMonthCount++; }
            } else if (inv.status === "sent" || inv.status === "overdue") {
              const left = Math.max(0, num(inv.total) - num(inv.amount_paid));
              if (left > 0) {
                stats.owed += left;
                stats.owedCount++;
                if (inv.status === "overdue") stats.overdueCount++;
              }
            }
          }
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
  return stats;
}

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
export function formatMoney(n) {
  return money.format(Math.round(num(n)));
}

// ---------------- greeting ----------------
export function greetingFor(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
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
