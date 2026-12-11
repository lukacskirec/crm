// Turn whatever a website form, Zapier, Make or Google lead form ads sends into one lead:
// { name, first, last, phone, email, address, service, message, consent, tracking, extra, test }.
// Pure (no network), so it's tested on its own.

const norm = (k) => String(k || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const FIELDS = [
  ["first", /^(first|first name|fname|given name|firstname)$/],
  ["last", /^(last|last name|lname|surname|family name|lastname)$/],
  ["name", /^(name|full name|your name|fullname|contact name|customer name|client name)$/],
  ["phone", /(phone|tel|mobile|cell)/],
  ["email", /(e ?mail)/],
  ["street", /^(address|street|street address|address 1|address line 1|address1|property address|service address)$/],
  ["city", /^(city|town|municipality)$/],
  ["postal", /^(postal|postal code|post code|zip|zip code|postcode)$/],
  ["province", /^(province|state|region)$/],
  ["service", /(^services?$|service needed|what service|type of service|interested|what do you need|^project|job type)/],
  ["message", /^(message|notes|note|comments|comment|details|description|project details|how can we help|your message|inquiry|enquiry)$/],
  ["consent", /(consent|opt ?in|sms|text me|agree)/],
];
const TRACK = ["gclid", "gbraid", "wbraid", "fbclid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
const SKIP = /^(form id|form name|formid|submission id|submissionid|contact id|page|page url|referrer|ip|user agent|g recaptcha response|recaptcha|honeypot|website url|key|google key|lead id|api version|_)/;

// Google Ads lead form webhook: { lead_id, user_column_data: [{ column_id, string_value }], gcl_id, is_test, campaign_id, ... }
function fromGoogle(b) {
  const col = {};
  (b.user_column_data || []).forEach((c) => { col[String(c.column_id || c.column_name || "").toUpperCase()] = c.string_value || ""; });
  const extra = {};
  (b.user_column_data || []).forEach((c) => {
    const id = String(c.column_id || "").toUpperCase();
    if (!["FULL_NAME", "FIRST_NAME", "LAST_NAME", "PHONE_NUMBER", "EMAIL", "STREET_ADDRESS", "CITY", "POSTAL_CODE", "REGION", "COUNTRY"].includes(id)) extra[c.column_name || id] = c.string_value || "";
  });
  return {
    name: col.FULL_NAME || "", first: col.FIRST_NAME || "", last: col.LAST_NAME || "",
    phone: col.PHONE_NUMBER || "", email: col.EMAIL || "",
    address: [col.STREET_ADDRESS, col.CITY, col.REGION, col.POSTAL_CODE].filter(Boolean).join(", "),
    message: "", service: "", extra,
    tracking: { gclid: b.gcl_id || "", utm_source: "google", utm_campaign: b.campaign_name || (b.campaign_id ? `Campaign ${b.campaign_id}` : "") },
    test: !!b.is_test,
  };
}

// Wix sends { data: { ... } }, some send { fields: [{ label, value }] } or Gravity/WPForms { fields: { 1: { name, value } } }
function flatten(b) {
  if (!b || typeof b !== "object") return {};
  let src = b;
  if (b.data && typeof b.data === "object" && !Array.isArray(b.data)) src = { ...b.data, ...b };
  const out = {};
  const put = (k, v) => {
    if (v == null || typeof v === "object") return;
    const s = String(v).trim();
    if (s && !(k in out)) out[k] = s;
  };
  const walk = (o, depth) => {
    if (depth > 3 || !o) return;
    if (Array.isArray(o)) {
      o.forEach((f) => {
        if (f && typeof f === "object" && ("value" in f) && (f.label || f.name || f.title || f.key || f.id)) {
          if (Array.isArray(f.value)) put(f.label || f.name || f.title || f.key || f.id, f.value.join(", "));
          else if (f.value && typeof f.value === "object") walk(f.value, depth + 1);
          else put(f.label || f.name || f.title || f.key || f.id, f.value);
        } else walk(f, depth + 1);
      });
      return;
    }
    Object.entries(o).forEach(([k, v]) => {
      if (k === "data" && depth === 0) return;
      if (v && typeof v === "object" && !Array.isArray(v) && "value" in v && (v.label || v.name)) put(v.label || v.name, v.value);
      else if (v && typeof v === "object") walk(v, depth + 1);
      else put(k, v);
    });
  };
  walk(src, 0);
  return out;
}

export function parseLead(body, query = {}) {
  if (body && Array.isArray(body.user_column_data)) return { lead: fromGoogle(body), channel: "google" };
  const flat = flatten(body);
  const lead = { name: "", first: "", last: "", phone: "", email: "", address: "", service: "", message: "", consent: false, tracking: {}, extra: {}, test: false };
  const parts = { street: "", city: "", postal: "", province: "" };
  for (const [k, v] of Object.entries(flat)) {
    const n = norm(k);
    const raw = String(k).toLowerCase();
    if (TRACK.includes(raw) || TRACK.includes(n.replace(/ /g, "_"))) { lead.tracking[TRACK.find((t) => t === raw || t === n.replace(/ /g, "_"))] = v; continue; }
    if (n === "test" || n === "is test") { lead.test = /^(1|true|yes)$/i.test(v); continue; }
    if (SKIP.test(n)) continue;
    const hit = FIELDS.find(([, re]) => re.test(n));
    if (hit) {
      const f = hit[0];
      if (f === "consent") lead.consent = lead.consent || /^(1|true|yes|on|checked|agree|i agree)/i.test(v);
      else if (f in parts) parts[f] = parts[f] || v;
      else if (!lead[f]) lead[f] = v;
      else lead.extra[k] = v;
    } else if (/^(full name|phone number)$/.test(n)) {
      lead[n === "full name" ? "name" : "phone"] = lead[n === "full name" ? "name" : "phone"] || v;
    } else lead.extra[k] = v;
  }
  lead.address = [parts.street, parts.city, parts.province, parts.postal].filter(Boolean).join(", ");
  if (!lead.name && (lead.first || lead.last)) lead.name = `${lead.first} ${lead.last}`.trim();
  // tracking can also ride on the webhook address (?utm_campaign=…)
  TRACK.forEach((t) => { if (query[t] && !lead.tracking[t]) lead.tracking[t] = String(query[t]); });
  if (Object.keys(lead.extra).length > 25) lead.extra = Object.fromEntries(Object.entries(lead.extra).slice(0, 25));
  return { lead, channel: "webhook" };
}

// ?source=facebook (Zapier/Make from Facebook Lead Ads) → Meta Ads
export function sourceFromQuery(q) {
  const s = String((q && q.source) || "").toLowerCase();
  if (/facebook|instagram|meta|fb|ig/.test(s)) return "meta_ads";
  if (/google/.test(s)) return "google_ads";
  return "website";
}
