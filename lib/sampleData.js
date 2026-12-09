// "Try it with sample data": fills a new account with a few fake clients, door pins, quotes,
// jobs and invoices (all marked is_sample) so people can play around, then clears them in one tap.
import { supabase } from "@/lib/supabase";
import { offeredServices } from "@/lib/plans";

const TABLES = ["invoices", "jobs", "quotes", "pins", "customers"];
const PEOPLE = [
  ["Mike Thompson", "Maple Crescent"], ["Sarah Patel", "Ridgewood Drive"], ["Dave Wilson", "Ashford Court"],
  ["Jen MacDonald", "Millbrook Lane"], ["Chris Singh", "Sunset Trail"], ["Laura Chen", "Hawthorn Avenue"],
];
const PRICES = { window_cleaning: 285, gutter_cleaning: 190, pressure_washing: 340, lawn_mowing: 55, landscaping: 1200, holiday_lighting: 780, snow_removal: 450, other: 250 };

const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const round2 = (n) => Math.round(n * 100) / 100;

// Where to put the pins: the phone's location if it gives it quickly, else downtown Toronto.
function here() {
  return new Promise((resolve) => {
    const fallback = { lat: 43.6532, lng: -79.3832 };
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(fallback);
    const t = setTimeout(() => resolve(fallback), 4000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(t); resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => { clearTimeout(t); resolve(fallback); },
      { timeout: 3500, maximumAge: 600000 }
    );
  });
}

export async function hasSampleData() {
  const { count, error } = await supabase.from("customers").select("id", { count: "exact", head: true }).eq("is_sample", true);
  if (error) return false;
  return (count || 0) > 0;
}

export async function loadSampleData(account) {
  const company_id = account.company.id;
  const me = account.user.id;
  const base = { company_id, created_by: me, is_sample: true };
  const services = offeredServices(account);
  const svc = (i) => services[i % services.length] || { key: "other", label: "Service" };
  const { lat, lng } = await here();

  // Clients
  const { data: clients, error: cErr } = await supabase
    .from("customers")
    .insert(PEOPLE.map(([name, street], i) => ({
      ...base,
      name,
      phone: `555-01${String(10 + i).padStart(2, "0")}`,
      email: `${name.split(" ")[0].toLowerCase()}@example.com`,
      address: `${12 + i * 8} ${street}`,
      tags: i === 0 ? ["VIP"] : i === 2 ? ["Repeat"] : [],
      notes: "Sample client: clear sample data to remove",
    })))
    .select("id, name, phone, email, address");
  if (cErr) throw cErr;

  // Door pins on the streets around them
  const statuses = ["sold", "not_home", "come_back", "not_home", "not_interested", "sold", "not_home", "come_back", "not_home", "client", "not_home", "dnk", "come_back", "not_home"];
  const pins = statuses.map((status, i) => ({
    ...base,
    lat: lat + Math.floor(i / 5) * 0.0007 + (Math.random() - 0.5) * 0.0002,
    lng: lng + (i % 5) * 0.0005 + (Math.random() - 0.5) * 0.0002,
    address: `${10 + i * 2} Sample Street`,
    status,
    service: status === "sold" || status === "come_back" ? svc(i).key : "",
    notes: status === "come_back" ? "Said come back Saturday" : "",
    history: [{ status, at: Date.now() - i * 3600000 }],
  }));
  const { error: pErr } = await supabase.from("pins").insert(pins);
  if (pErr) throw pErr;

  // Quotes: one signed, two sent, one draft
  const qStatus = ["accepted", "sent", "sent", "draft"];
  const quotes = clients.slice(0, 4).map((c, i) => {
    const s = svc(i);
    const price = PRICES[s.key] || 250;
    const items = [{ id: `s${i}`, service: s.key, description: s.label, qty: 1, price }];
    const tax = round2(price * 0.13);
    return {
      ...base,
      customer_id: c.id, client_name: c.name, phone: c.phone, email: c.email, address: c.address,
      title: s.label, status: qStatus[i], items, subtotal: price, tax_rate: 0.13, tax, total: round2(price + tax),
      sent_at: qStatus[i] === "draft" ? null : new Date(Date.now() - (i + 1) * 86400000).toISOString(),
      ...(qStatus[i] === "accepted" ? { signed_name: c.name, approved_at: new Date().toISOString() } : {}),
    };
  });
  const { error: qErr } = await supabase.from("quotes").insert(quotes);
  if (qErr) throw qErr;

  // Jobs: two done last week, one today, three coming up
  const plan = [[-6, "done"], [-3, "done"], [0, "scheduled"], [1, "scheduled"], [3, "scheduled"], [6, "scheduled"]];
  const times = ["09:00", "11:30", "10:00", "08:30", "13:00", "09:30"];
  const { data: jobs, error: jErr } = await supabase
    .from("jobs")
    .insert(plan.map(([n, status], i) => {
      const c = clients[i % clients.length];
      const s = svc(i);
      return {
        ...base, customer_id: c.id, customer_name: c.name, address: c.address,
        scheduled_on: day(n), start_time: times[i], status, service: s.label, price: PRICES[s.key] || 250, crew_ids: [me],
      };
    }))
    .select("id, customer_id, customer_name, service, price, status, scheduled_on");
  if (jErr) throw jErr;

  // Invoices for the finished jobs: one paid, one owing
  const done = jobs.filter((j) => j.status === "done");
  const invoices = done.map((j, i) => {
    const c = clients.find((x) => x.id === j.customer_id) || {};
    const sub = Number(j.price) || 0;
    const tax = round2(sub * 0.13);
    const total = round2(sub + tax);
    return {
      ...base, customer_id: j.customer_id, job_id: j.id, client_name: j.customer_name, phone: c.phone || "", email: c.email || "", address: c.address || "",
      items: [{ id: `v${i}`, description: j.service, qty: 1, price: sub }], subtotal: sub, tax_rate: 0.13, tax, total,
      status: i === 0 ? "paid" : "sent", amount_paid: i === 0 ? total : 0,
      issued_at: new Date(j.scheduled_on).toISOString(), sent_at: new Date(j.scheduled_on).toISOString(), due_date: day(10),
      paid_at: i === 0 ? new Date().toISOString() : null,
    };
  });
  if (invoices.length) {
    const { error: iErr } = await supabase.from("invoices").insert(invoices);
    if (iErr) throw iErr;
  }
}

export async function clearSampleData() {
  for (const t of TABLES) {
    const { error } = await supabase.from(t).delete().eq("is_sample", true);
    if (error && !/is_sample/.test(error.message || "")) throw error;
  }
}
