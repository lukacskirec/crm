// Shared pieces for Clients, Quotes, Jobs and Invoices: statuses, filters, search, counts.
import { supabase } from "@/lib/supabase";
import { todayISO } from "@/lib/dashboard";
import { round2 } from "@/lib/quoteMath";

// ---------- quotes ----------
// Stored statuses stay as they were (draft, sent, accepted, declined). "Awaiting approval"
// is a sent quote the client has opened (viewed_at) but not answered.
export function quoteView(q) {
  if (q.status === "sent") return q.viewed_at ? "awaiting" : "sent";
  if (q.status === "accepted") return "approved";
  return q.status; // draft | declined
}
export const QUOTE_FILTERS = [
  { key: "all", label: "All" },
  { key: "draft", label: "Drafts" },
  { key: "sent", label: "Sent" },
  { key: "awaiting", label: "Awaiting approval" },
  { key: "approved", label: "Approved" },
];
export const QUOTE_VIEW = {
  draft: { label: "Draft", hue: "#94a3b8" },
  sent: { label: "Sent", hue: "#60a5fa" },
  awaiting: { label: "Awaiting approval", hue: "#a78bfa" },
  approved: { label: "Approved", hue: "#22c55e" },
  declined: { label: "Declined", hue: "#ef4444" },
};

// ---------- jobs ----------
// Stored "done" is shown as Completed (the schedule and crew "mark done" already use it).
export const JOB_STATUSES = [
  { key: "approved", label: "Approved", hue: "#22c55e" },
  { key: "unscheduled", label: "Unscheduled", hue: "#94a3b8" },
  { key: "scheduled", label: "Scheduled", hue: "#3b82f6" },
  { key: "in_progress", label: "In progress", hue: "#f59e0b" },
  { key: "done", label: "Completed", hue: "#14b8a6" },
  { key: "on_hold", label: "On hold", hue: "#f472b6" },
];
export const JOB_STATUS_BY_KEY = Object.fromEntries(
  [...JOB_STATUSES, { key: "cancelled", label: "Cancelled", hue: "#64748b" }].map((s) => [s.key, s])
);
export const ACTIVE_JOB = ["approved", "unscheduled", "scheduled", "in_progress", "on_hold"];

// ---------- invoices ----------
export function invoiceBalance(inv) {
  return round2(Math.max(0, (Number(inv.total) || 0) - (Number(inv.amount_paid) || 0)));
}
// Overdue is worked out from the due date, not stored by hand.
export function invoiceView(inv) {
  const s = inv.status;
  if (s === "void" || s === "draft" || s === "paid") return s;
  if (invoiceBalance(inv) <= 0 && (Number(inv.total) || 0) > 0) return "paid";
  if (inv.due_date && inv.due_date < todayISO()) return "overdue";
  if (s === "overdue") return (Number(inv.amount_paid) || 0) > 0 ? "partially_paid" : "sent";
  return s; // sent | partially_paid
}
export const INVOICE_FILTERS = [
  { key: "all", label: "All" },
  { key: "draft", label: "Draft" },
  { key: "sent", label: "Sent" },
  { key: "partially_paid", label: "Partially paid" },
  { key: "paid", label: "Paid" },
  { key: "overdue", label: "Overdue" },
];
export const INVOICE_VIEW = {
  draft: { label: "Draft", hue: "#94a3b8" },
  sent: { label: "Sent", hue: "#60a5fa" },
  partially_paid: { label: "Partially paid", hue: "#f59e0b" },
  paid: { label: "Paid", hue: "#22c55e" },
  overdue: { label: "Overdue", hue: "#ef4444" },
  void: { label: "Void", hue: "#64748b" },
};
export const PAYMENT_METHODS = [
  { key: "etransfer", label: "E-transfer" },
  { key: "cash", label: "Cash" },
  { key: "cheque", label: "Cheque" },
  { key: "card", label: "Card" },
];
export const invoiceNumber = (inv) => (inv.number ? `INV-${String(inv.number).padStart(4, "0")}` : "Invoice");

// ---------- search ----------
// Matches name, phone, email, address or company (digits-only match for phone numbers).
export function matches(term, ...records) {
  const t = term.trim().toLowerCase();
  if (!t) return true;
  const digits = t.replace(/\D/g, "");
  for (const r of records) {
    if (!r) continue;
    for (const k of ["name", "client_name", "customer_name", "phone", "email", "address", "company", "title"]) {
      const v = (r[k] || "").toString().toLowerCase();
      if (!v) continue;
      if (v.includes(t)) return true;
      if (k === "phone" && digits.length >= 3 && v.replace(/\D/g, "").includes(digits)) return true;
    }
    for (const x of [...(r.extra_phones || []), ...(r.extra_emails || [])]) {
      const v = ((x && x.value) || "").toLowerCase();
      if (v.includes(t)) return true;
      if (digits.length >= 3 && v.replace(/\D/g, "").includes(digits)) return true;
    }
  }
  return false;
}

// ---------- sidebar badges ----------
export async function loadCounts(account) {
  const role = account.profile ? account.profile.role : null;
  const out = {};
  const head = { count: "exact", head: true };
  const jobs = [
    supabase.from("jobs").select("id", head).in("status", ACTIVE_JOB).then(({ count }) => { out.jobs = count || 0; }),
  ];
  if (role !== "crew") {
    jobs.push(supabase.from("quotes").select("id", head).eq("status", "sent").then(({ count }) => { out.quotes = count || 0; }));
  }
  if (!role || role === "owner" || role === "manager") {
    jobs.push(
      supabase.from("invoices").select("id", head).in("status", ["sent", "partially_paid", "overdue"])
        .then(({ count }) => { out.invoices = count || 0; })
    );
  }
  // online booking requests waiting for a yes (Calendar badge); fails quietly until 047 is run
  if (!role || role === "owner" || role === "manager") {
    jobs.push(supabase.from("jobs").select("id", head).is("scheduled_on", null).eq("booking->>status", "requested").not("status", "in", "(done,cancelled)")
      .then(({ count, error }) => { if (!error) out.calendar = count || 0; }, () => {}));
  }
  // unread team chat messages (Chat badge); fails quietly until 045_team_chat.sql is run
  jobs.push(supabase.rpc("team_chat_unread").then(({ data, error }) => { if (!error) out.chat = data || 0; }, () => {}));
  // unread texts from clients (Inbox badge); fails quietly until 014_texting.sql is run
  jobs.push(
    supabase.from("messages").select("id", head).eq("direction", "in").is("read_at", null)
      .then(({ count, error }) => { if (!error) out.inbox = count || 0; })
  );
  // expenses waiting for approval (owners and managers)
  if (!role || role === "owner" || role === "manager") {
    jobs.push(
      supabase.from("expenses").select("id", head).eq("status", "pending")
        .then(({ count, error }) => { if (!error) out.expenses = count || 0; })
    );
  }
  // unread alerts (quote approved / declined) on Today; fails quietly until 030 is run
  jobs.push(
    supabase.from("app_alerts").select("id", head).is("read_at", null)
      .then(({ count, error }) => { if (!error) out.today = count || 0; })
  );
  await Promise.all(jobs);
  return out;
}

export const canSeePrices = (account) => {
  const role = account && account.profile ? account.profile.role : null;
  return role !== "crew";
};
export const canManageMoney = (account) => {
  const role = account && account.profile ? account.profile.role : null;
  return !role || role === "owner" || role === "manager";
};


// Client status for the client page: Active (work on the go or money owed), Lead (nothing won yet), Past client.
export function clientStatus({ quotes = [], jobs = [], invoices = [] }) {
  const owes = invoices.some((i) => ["sent", "partially_paid", "overdue"].includes(i.status) && invoiceBalance(i) > 0);
  const liveJob = jobs.some((j) => ACTIVE_JOB.includes(j.status));
  const openQuote = quotes.some((q) => q.status === "draft" || q.status === "sent");
  if (liveJob || owes) return { key: "active", label: "Active", hue: "#22c55e" };
  const won = jobs.length > 0 || invoices.length > 0 || quotes.some((q) => q.status === "accepted");
  if (!won) return { key: "lead", label: openQuote ? "Lead · quote out" : "Lead", hue: "#60a5fa" };
  return { key: "past", label: "Past client", hue: "#94a3b8" };
}
