// Expenses: receipts, categories, assigning to jobs / clients / overhead, splits, approvals.
// Uses the existing public.expenses table (extended by 020_expenses.sql).
import { supabase } from "@/lib/supabase";
import { aiReady } from "@/lib/ai";

export const EXPENSE_CATS = [
  { key: "materials", label: "Materials", color: "#22c55e" },
  { key: "labour", label: "Labour", color: "#3b82f6" },
  { key: "fuel", label: "Fuel", color: "#f59e0b" },
  { key: "equipment", label: "Equipment", color: "#8b5cf6" },
  { key: "tools", label: "Tools", color: "#06b6d4" },
  { key: "subcontractors", label: "Subcontractors", color: "#ec4899" },
  { key: "vehicle", label: "Vehicle", color: "#f97316" },
  { key: "office", label: "Office", color: "#64748b" },
  { key: "marketing", label: "Marketing", color: "#e11d48" },
  { key: "insurance", label: "Insurance", color: "#0ea5e9" },
  { key: "overhead", label: "General overhead", color: "#a3a3a3" },
  { key: "other", label: "Other", color: "#94a3b8" },
];
export const CAT_BY_KEY = Object.fromEntries(EXPENSE_CATS.map((c) => [c.key, c]));
export const STATUS = {
  pending: { label: "Pending", hue: "#f59e0b" },
  approved: { label: "Approved", hue: "#22c55e" },
  rejected: { label: "Rejected", hue: "#ef4444" },
};
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const needs020 = (e) => (e && /column|vendor|scope|expense_allocations|receipts|schema cache|check constraint/.test(e.message || "")
  ? "Run supabase/020_expenses.sql in Supabase first." : e ? e.message : null);

// ---------- receipts ----------
async function shrinkToJpeg(file, max = 1800) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  const base64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  return { blob, base64 };
}

export async function prepareReceipt(file) {
  if (file.type === "application/pdf") return { blob: file, base64: null, pdf: true };
  return shrinkToJpeg(file);
}

export async function uploadReceipt(account, prepared) {
  const ext = prepared.pdf ? "pdf" : "jpg";
  const path = `${account.company.id}/${account.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("receipts").upload(path, prepared.blob, { contentType: prepared.pdf ? "application/pdf" : "image/jpeg" });
  if (error) throw new Error(/bucket|not found/i.test(error.message) ? "Run supabase/020_expenses.sql in Supabase first." : error.message);
  return path;
}

export async function receiptUrls(paths, seconds = 3600) {
  const list = (paths || []).filter(Boolean);
  if (!list.length || !supabase) return {};
  const { data } = await supabase.storage.from("receipts").createSignedUrls(list, seconds);
  const out = {};
  for (const d of data || []) if (d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

// AI reads vendor, date, subtotal, tax, total. Returns null if AI isn't set up or can't read it.
export async function scanReceipt(account, prepared) {
  if (!prepared.base64 || !(await aiReady(account))) return null;
  const { data, error } = await supabase.functions.invoke("ai-write", { body: { action: "receipt", image: prepared.base64, media_type: "image/jpeg" } });
  if (error || !data || !data.receipt) return null;
  return data.receipt;
}

// ---------- reading ----------
export async function loadExpenses({ status, mine, from, to, jobId, limit = 500 } = {}, account) {
  let q = supabase.from("expenses").select("*, expense_allocations(id, job_id, customer_id, amount)").order("spent_on", { ascending: false }).order("created_at", { ascending: false }).limit(limit);
  if (status) q = q.eq("status", status);
  if (mine && account) q = q.eq("submitted_by", account.user.id);
  if (from) q = q.gte("spent_on", from);
  if (to) q = q.lte("spent_on", to);
  const { data, error } = await q;
  if (error) return { error: needs020(error) };
  let rows = data || [];
  if (jobId) rows = rows.filter((e) => (e.expense_allocations || []).some((a) => a.job_id === jobId));
  return { rows };
}

export async function pendingCount() {
  if (!supabase) return 0;
  const { count, error } = await supabase.from("expenses").select("id", { count: "exact", head: true }).eq("status", "pending");
  return error ? 0 : count || 0;
}

// ---------- saving ----------
// form: { id?, vendor, spent_on, subtotal, tax, amount, category, description, scope, customer_id, reimbursable,
//         receipt_path, splits: [{ job_id, customer_id, amount }] }
export async function saveExpense(account, form) {
  const total = r2(form.amount);
  if (!(total > 0)) return "Enter the total (more than $0).";
  const splits = form.scope === "job" ? (form.splits || []).filter((s) => s.job_id) : [];
  if (form.scope === "job") {
    if (!splits.length) return "Pick a job (or choose Client or Overhead).";
    const sum = r2(splits.reduce((s, x) => s + r2(x.amount), 0));
    if (Math.abs(sum - total) > 0.01) return `The job amounts add up to $${sum.toFixed(2)}, but the total is $${total.toFixed(2)}.`;
  }
  if (form.scope === "client" && !form.customer_id) return "Pick a client (or choose Job or Overhead).";
  const manager = account.profile && ["owner", "manager"].includes(account.profile.role);
  const row = {
    vendor: (form.vendor || "").trim(), spent_on: form.spent_on, amount: total,
    subtotal: form.subtotal === "" || form.subtotal == null ? null : r2(form.subtotal),
    tax: form.tax === "" || form.tax == null ? null : r2(form.tax),
    category: form.category, description: (form.description || "").trim(), scope: form.scope,
    customer_id: form.scope === "client" ? form.customer_id : splits.length === 1 ? splits[0].customer_id || null : null,
    reimbursable: !!form.reimbursable, receipt_path: form.receipt_path || "",
    overhead_item_id: form.scope === "overhead" ? form.overhead_item_id || null : null,
    updated_at: new Date().toISOString(),
  };
  let id = form.id;
  if (!id) {
    const ins = {
      ...row, company_id: account.company.id, created_by: account.user.id, submitted_by: account.user.id,
      submitted_by_name: (account.profile && account.profile.full_name) || "", status: manager ? "approved" : "pending",
    };
    let { data, error } = await supabase.from("expenses").insert(ins).select("id").single();
    if (error && /overhead_item_id/.test(error.message || "")) {
      delete ins.overhead_item_id;
      ({ data, error } = await supabase.from("expenses").insert(ins).select("id").single());
    }
    if (error) return needs020(error);
    id = data.id;
  } else {
    let { error } = await supabase.from("expenses").update(row).eq("id", id);
    if (error && /overhead_item_id/.test(error.message || "")) {
      const { overhead_item_id, ...rest } = row;
      ({ error } = await supabase.from("expenses").update(rest).eq("id", id));
    }
    if (error) return needs020(error);
    await supabase.from("expense_allocations").delete().eq("expense_id", id);
  }
  const allocs = form.scope === "job"
    ? splits.map((s) => ({ company_id: account.company.id, expense_id: id, job_id: s.job_id, customer_id: s.customer_id || null, amount: r2(s.amount) }))
    : form.scope === "client" ? [{ company_id: account.company.id, expense_id: id, job_id: null, customer_id: form.customer_id, amount: total }] : [];
  if (allocs.length) {
    const { error } = await supabase.from("expense_allocations").insert(allocs);
    if (error) return needs020(error);
  }
  return null;
}

export async function reviewExpense(id, status, note = "") {
  const { error } = await supabase.from("expenses").update({ status, review_note: note, updated_at: new Date().toISOString() }).eq("id", id);
  return needs020(error);
}
export async function markReimbursed(id, yes = true) {
  const { error } = await supabase.from("expenses").update({ reimbursed_at: yes ? new Date().toISOString() : null }).eq("id", id);
  return needs020(error);
}
export async function deleteExpense(id) {
  const { error } = await supabase.from("expenses").delete().eq("id", id);
  return needs020(error);
}

// Split a total evenly across n jobs, putting leftover cents on the first.
export function splitEvenly(total, n) {
  if (!n) return [];
  const cents = Math.round(r2(total) * 100);
  const each = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (each + (i === 0 ? cents - each * n : 0)) / 100);
}
