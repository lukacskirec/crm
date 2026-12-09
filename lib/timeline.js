import { money } from "@/lib/quoteMath";
import { invoiceNumber } from "@/lib/clients";

// One client's story, newest first, built from what's already stored.
// Each item: { key, at (ISO), kind, text, href }
export function buildTimeline({ client, quotes = [], jobs = [], invoices = [], payments = [], notes = [], confirmations = [], followups = [], prices = true, money_ = true }) {
  const out = [];
  const add = (at, kind, text, href) => at && out.push({ key: `${kind}-${out.length}`, at, kind, text, href });

  if (client) add(client.created_at, "client", "Client added", null);

  if (prices) {
    for (const q of quotes) {
      const name = q.title || "Quote";
      const href = `/quotes/${q.id}`;
      const amt = q.total != null ? ` · ${money(q.total)}` : "";
      add(q.sent_at, "quote_sent", `Quote sent: ${name}${amt}`, href);
      add(q.viewed_at, "quote_viewed", `Quote viewed: ${name}`, href);
      add(q.approved_at || (q.status === "accepted" && !q.approved_at ? q.updated_at : null), "quote_approved", `Quote approved: ${name}${amt}`, href);
      add(q.declined_at, "quote_declined", `Quote declined: ${name}`, href);
      if (!q.sent_at && q.status === "draft") add(q.created_at, "quote_draft", `Quote started: ${name}`, href);
    }
  }

  for (const j of jobs) {
    const name = j.service || j.address || "Job";
    const href = `/jobs?open=${j.id}`;
    if (j.scheduled_on) {
      const day = new Date(`${j.scheduled_on}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      add(j.created_at, "job_scheduled", `Job booked: ${name} for ${day}`, href);
    } else {
      add(j.created_at, "job_added", `Job added: ${name}`, href);
    }
    if (j.status === "done") add(j.completed_at || j.updated_at, "job_done", `Job completed: ${name}`, href);
  }

  if (money_) {
    const numberOf = Object.fromEntries(invoices.map((i) => [i.id, invoiceNumber(i)]));
    for (const inv of invoices) {
      add(inv.sent_at, "invoice_sent", `Invoice ${invoiceNumber(inv)} sent · ${money(inv.total)}`, `/invoices/${inv.id}`);
    }
    for (const p of payments) {
      const at = p.created_at || (p.paid_on ? `${p.paid_on}T12:00:00` : null);
      add(at, "payment", `Payment received: ${money(p.amount)}${numberOf[p.invoice_id] ? ` on ${numberOf[p.invoice_id]}` : ""}${p.note ? ` – ${p.note}` : ""}`, `/invoices/${p.invoice_id}`);
    }
  }

  for (const cf of confirmations) {
    const how = cf.channel === "sms" ? "by text" : "by email";
    const body = (cf.body || "").replace(/\s+/g, " ");
    add(cf.created_at, "confirmation", `${cf.kind === "rain" ? "Rain delay message" : "Booking confirmation"} sent ${how}${cf.via === "device" && cf.channel === "sms" ? " (from phone)" : ""}: ${body.length > 70 ? body.slice(0, 70) + "…" : body}`, cf.job_id ? `/jobs/${cf.job_id}` : null);
  }

  // automatic follow-ups that went out
  const FU = { quote: "Quote follow-up", invoice: "Invoice reminder", rebook: "Book-again reminder", appt: "Appointment reminder" };
  for (const f of followups) {
    const body = (f.body || "").replace(/\s+/g, " ");
    add(f.sent_at, "confirmation", `${FU[f.kind] || "Follow-up"} sent${f.channel === "sms" ? " by text" : f.channel === "email" ? " by email" : " from phone"}: ${body.length > 70 ? body.slice(0, 70) + "…" : body}`, null);
  }

  for (const n of notes) {
    const body = (n.body || "").replace(/\s+/g, " ");
    add(n.created_at, "note", `Note: ${body.length > 70 ? body.slice(0, 70) + "…" : body}`, null);
  }

  return out.sort((a, b) => new Date(b.at) - new Date(a.at));
}

export function timelineWhen(iso) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0 && new Date().toDateString() === d.toDateString()) return "Today";
  if (days <= 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

// Clients whose last completed job was 10–14 months ago and who have nothing booked now.
export function rebookList(jobs, activeStatuses) {
  const now = Date.now();
  const by = {};
  for (const j of jobs) {
    if (!j.customer_id) continue;
    const b = (by[j.customer_id] = by[j.customer_id] || { last: null, active: false });
    if (activeStatuses.includes(j.status)) b.active = true;
    if (j.status === "done") {
      const at = j.completed_at || j.updated_at || j.created_at;
      if (at && (!b.last || new Date(at) > new Date(b.last.completed_at || b.last.updated_at || b.last.created_at))) b.last = j;
    }
  }
  const out = [];
  for (const [cid, b] of Object.entries(by)) {
    if (!b.last || b.active) continue;
    const at = new Date(b.last.completed_at || b.last.updated_at || b.last.created_at).getTime();
    const months = (now - at) / (86400000 * 30.44);
    if (months >= 10 && months <= 14) out.push({ customer_id: cid, job: b.last, months: Math.round(months) });
  }
  return out.sort((a, b) => b.months - a.months);
}
