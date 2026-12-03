// Turn a sold door into a customer and a scheduled job (and keep them in sync).
import { supabase } from "@/lib/supabase";
import { SERVICE_BY_KEY } from "@/lib/services";

export function splitDateTime(value) {
  if (!value) return { date: null, time: null };
  const [d, t] = value.split("T");
  return { date: d || null, time: t ? t.slice(0, 5) : null };
}

export async function bookSoldPin(pin, account) {
  const company_id = account.company.id;
  const me = account.user.id;
  const name = (pin.name || "").trim() || (pin.address || "").split(",")[0] || "New customer";
  const customer = {
    name,
    phone: pin.phone || "",
    email: pin.email || "",
    address: pin.address || "",
    notes: pin.notes || "",
    updated_at: new Date().toISOString(),
  };

  let customerId = pin.customerId || null;
  if (customerId) {
    const { error } = await supabase.from("customers").update(customer).eq("id", customerId);
    if (error) customerId = null; // deleted since: make a new one
  }
  if (!customerId) {
    const { data, error } = await supabase
      .from("customers")
      .insert({ ...customer, company_id, created_by: me })
      .select("id")
      .single();
    if (error) throw error;
    customerId = data.id;
  }

  let jobId = pin.jobId || null;
  const { date, time } = splitDateTime(pin.scheduledAt);
  if (date) {
    const svc = SERVICE_BY_KEY[pin.service];
    const price = pin.price === "" || pin.price === null || pin.price === undefined ? null : Number(pin.price);
    const job = {
      customer_id: customerId,
      customer_name: name,
      address: pin.address || "",
      scheduled_on: date,
      start_time: time,
      service: pin.service || "",
      price,
      notes: [svc ? svc.label : null, price ? `$${price}` : null, pin.notes || null].filter(Boolean).join(" · "),
      updated_at: new Date().toISOString(),
    };
    if (jobId) {
      const { error } = await supabase.from("jobs").update(job).eq("id", jobId);
      if (error) jobId = null;
    }
    if (!jobId) {
      const { data, error } = await supabase
        .from("jobs")
        .insert({ ...job, company_id, created_by: me, pin_id: pin.id, crew_ids: [] })
        .select("id")
        .single();
      if (error) throw error;
      jobId = data.id;
    }
  }
  return { customerId, jobId };
}

// ---------------------------------------------------------------------------
// Keep a door-to-door pin linked to its customer, job and quote automatically.
//  - Sold / Client pins become (or update) a customer.
//  - Sold / Client pins with a scheduled date get a job on the schedule.
//  - Any pin with a price gets a quote: "agreed at the door" when sold,
//    a draft otherwise. Quotes someone edited by hand are left alone.
// Returns the ids to store on the pin.
// ---------------------------------------------------------------------------
const WON = ["sold", "client"];

function pinPrice(pin) {
  const n = Number(pin.price);
  return pin.price === "" || pin.price === null || pin.price === undefined || isNaN(n) ? 0 : n;
}

export async function syncPin(pin, account) {
  const company_id = account.company.id;
  const me = account.user.id;
  const ids = { customerId: pin.customerId || null, jobId: pin.jobId || null, quoteId: pin.quoteId || null };
  const won = WON.includes(pin.status);
  const price = pinPrice(pin);

  if (won) {
    const r = await bookSoldPin(pin, account); // customer + job (if dated)
    ids.customerId = r.customerId;
    ids.jobId = r.jobId;
  }

  if (price > 0) {
    const svc = SERVICE_BY_KEY[pin.service];
    const name = (pin.name || "").trim() || (pin.address || "").split(",")[0] || "Door-to-door lead";
    const items = [{ id: "door", service: pin.service || "", description: svc ? svc.label : "Service", qty: 1, price }];
    const taxRate = 0.13;
    const subtotal = Math.round(price * 100) / 100;
    const tax = Math.round(subtotal * taxRate * 100) / 100;
    const row = {
      client_name: name,
      phone: pin.phone || "",
      email: pin.email || "",
      address: pin.address || "",
      title: svc ? svc.label : "Door-to-door quote",
      customer_id: ids.customerId,
      updated_at: new Date().toISOString(),
    };
    const doorFields = {
      items, subtotal, tax, tax_rate: taxRate, total: Math.round((subtotal + tax) * 100) / 100,
      ...(won
        ? { status: "accepted", signed_name: "Agreed at the door", approved_at: new Date().toISOString() }
        : {}),
    };

    let existing = null;
    if (ids.quoteId) {
      const { data } = await supabase.from("quotes").select("id, status, source").eq("id", ids.quoteId).maybeSingle();
      existing = data;
    }
    if (existing) {
      // only rewrite prices on quotes that still come straight from the door
      const auto = existing.source === "door" && (existing.status === "draft" || (existing.status === "accepted" && won));
      await supabase.from("quotes").update({ ...row, ...(auto ? doorFields : {}) }).eq("id", existing.id);
    } else {
      const { data, error } = await supabase
        .from("quotes")
        .insert({ ...row, ...doorFields, status: won ? "accepted" : "draft", source: "door", company_id, created_by: me, pin_id: pin.id })
        .select("id")
        .single();
      if (!error) ids.quoteId = data.id;
    }
  }
  return ids;
}
