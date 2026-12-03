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
