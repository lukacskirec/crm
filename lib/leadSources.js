// Where a client heard about the company. `detail` asks a follow-up question.
export const LEAD_SOURCES = [
  { key: "referral", label: "Referral", detail: "Who referred them?" },
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "google_ads", label: "Google Ads" },
  { key: "meta_ads", label: "Meta Ads" },
  { key: "organic", label: "Google search" },
  { key: "website", label: "Website" },
  { key: "booking", label: "Online booking" },
  { key: "import", label: "Imported" },
  { key: "yard_sign", label: "Yard sign / truck" },
  { key: "door_to_door", label: "Door knocking" },
  { key: "repeat", label: "Repeat client" },
  { key: "other", label: "Other", detail: "Where?" },
];

export const LEAD_BY_KEY = Object.fromEntries(LEAD_SOURCES.map((s) => [s.key, s]));

export function leadLabel(key, detail) {
  const s = LEAD_BY_KEY[key];
  if (!s) return "";
  return detail ? `${s.label}: ${detail}` : s.label;
}

export const PHONE_LABELS = ["Mobile", "Work", "Home", "Other"];
export const EMAIL_LABELS = ["Personal", "Work", "Billing", "Other"];

// New columns from 012_client_details.sql. Used to retry a save if that SQL hasn't been run yet.
export const NEW_CLIENT_COLUMNS = ["company", "extra_phones", "extra_emails", "lead_source", "lead_source_detail", "tags"];
export function withoutNewColumns(form) {
  const out = { ...form };
  for (const k of NEW_CLIENT_COLUMNS) delete out[k];
  return out;
}
