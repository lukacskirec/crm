// Exports: expenses CSV (with 7-day receipt links), receipts as a printable PDF, job profitability CSV.
import { CAT_BY_KEY, receiptUrls } from "@/lib/expenses";

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\n");

export function downloadText(name, text, type = "text/csv") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function expensesCsv(rows, { where }) {
  const links = await receiptUrls(rows.map((e) => e.receipt_path), 7 * 86400);
  return toCsv([
    ["Date", "Vendor", "Category", "For", "Subtotal", "Sales tax", "Total", "Status", "Submitted by", "Reimbursable", "Paid back", "Note", "Receipt link (valid 7 days)"],
    ...rows.map((e) => [
      e.spent_on, e.vendor, (CAT_BY_KEY[e.category] || {}).label || e.category, where(e), e.subtotal ?? "", e.tax ?? "", e.amount,
      e.status, e.submitted_by_name || "", e.reimbursable ? "yes" : "", e.reimbursed_at ? e.reimbursed_at.slice(0, 10) : "", e.description || "",
      links[e.receipt_path] || "",
    ]),
  ]);
}

// One receipt per page, ready for "Save as PDF".
export async function receiptsPrintable(rows, { where }) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write("<p style='font-family:system-ui;padding:20px'>Getting receipts…</p>");
  const links = await receiptUrls(rows.map((e) => e.receipt_path), 3600);
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const pages = rows.map((e) => {
    const url = links[e.receipt_path];
    const body = !url ? "<p>(receipt missing)</p>" : e.receipt_path.endsWith(".pdf")
      ? `<p><a href="${url}">Open PDF receipt</a></p>` : `<img src="${url}" alt="">`;
    return `<section><h2>${esc(e.vendor || "Receipt")} · $${Number(e.amount).toFixed(2)}</h2>
      <p>${esc(e.spent_on)} · ${esc((CAT_BY_KEY[e.category] || {}).label || e.category)} · ${esc(where(e))}${e.submitted_by_name ? ` · ${esc(e.submitted_by_name)}` : ""}</p>${body}</section>`;
  }).join("");
  w.document.open();
  w.document.write(`<!doctype html><html><head><title>Receipts</title><style>
    body{font-family:system-ui,sans-serif;margin:0;color:#0f172a} section{page-break-after:always;padding:16px}
    h2{margin:0 0 4px;font-size:18px} p{margin:0 0 10px;color:#475569;font-size:13px} img{max-width:100%;max-height:85vh;display:block}
  </style></head><body>${pages}<script>Promise.all([...document.images].map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r}))).then(()=>setTimeout(()=>print(),300))</script></body></html>`);
  w.document.close();
}
