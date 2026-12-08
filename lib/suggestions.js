// The example text shown in boxes (swipe right or tap "Use suggestion" to use it). Written for a
// landscaping / sprinkler / exterior-cleaning business, with the company's own details filled in.
const dayLong = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" }) : "");

export function who(account) {
  const company = (account && account.company && account.company.name) || "us";
  const email = (account && account.user && account.user.email) || "";
  const phone = (account && account.profile && account.profile.phone) || "";
  return { company, email, phone };
}

export function invoiceNote(account, dueDate) {
  const { company, email, phone } = who(account);
  const due = dayLong(dueDate);
  return [
    `Thanks for choosing ${company}!`,
    due ? `Payment is due by ${due}.` : "Payment is due on receipt.",
    email ? `You can pay by e-transfer to ${email} or by cheque.` : "You can pay by e-transfer or by cheque.",
    phone ? `Questions? Call ${phone}.` : "Questions? Just reply to this email.",
  ].join(" ");
}

// a line's description, by what the line is
export function itemDetail(name) {
  const n = String(name || "").toLowerCase();
  if (/start ?-?up|spring/.test(n)) return "Spring start-up: system turned on, all zones run and checked, heads adjusted for coverage, controller set for the season.";
  if (/blow ?-?out|winteriz|fall/.test(n)) return "Fall blow-out: lines cleared with compressed air, backflow drained, controller set to off for winter.";
  if (/sprinkler|irrigation|head|zone|valve/.test(n)) return "Sprinkler repair: located the problem, replaced the faulty part and tested the zone.";
  if (/interlock|paver|patio|walkway|driveway/.test(n)) return "Excavation, compacted granular base, pavers laid and cut to fit, edge restraint and polymeric sand.";
  if (/seal/.test(n)) return "Pavers cleaned and sealed with a wet-look sealer to protect the colour and lock the joints.";
  if (/sod|seed|lawn/.test(n)) return "Area prepped and levelled, fresh topsoil, new sod laid and rolled. Water daily for the first two weeks.";
  if (/mow|cut|trim/.test(n)) return "Lawn cut, edges trimmed and clippings blown off hard surfaces.";
  if (/fertiliz|weed/.test(n)) return "Granular fertilizer applied for the season. Keep pets off the lawn until it's watered in.";
  if (/window/.test(n)) return "Windows cleaned inside and out, screens and sills wiped.";
  if (/gutter|eavestrough/.test(n)) return "Gutters cleared by hand, downspouts flushed and checked for flow.";
  if (/pressure|power wash|wash/.test(n)) return "Surface pressure washed to remove dirt, moss and staining.";
  if (/mulch|garden|bed/.test(n)) return "Beds weeded and edged, fresh mulch spread 2–3 inches deep.";
  if (/stone|wall|step|armour/.test(n)) return "Supplied and installed, levelled and set on a compacted base.";
  if (/light/.test(n)) return "Low-voltage lights installed, wired to the transformer and set on a timer.";
  if (/deposit/.test(n)) return "Deposit to book your project in the schedule.";
  return "What was done, materials used, and anything the client should know.";
}

export function paymentNote(method, isFirst) {
  const how = { etransfer: "e-transfer", cheque: "cheque #", cash: "cash", card: "card" }[method] || "payment";
  return `${isFirst ? "Deposit" : "Final payment"} – ${how}`.replace(/# $/, "#");
}

export const QUOTE_NOTES = "Price includes all materials, labour and clean-up. We'll call the day before to confirm, and you don't need to be home. Please make sure the gate is unlocked and pets are inside.";
export const QUOTE_TERMS = "A deposit is required to book your project; the balance is due on completion. Workmanship is guaranteed for 2 years and materials carry the manufacturer's warranty. Prices are valid for 30 days. Weather delays may move the start date; we'll keep you posted. Anything not listed on this quote is extra and will be approved by you before we do it.";
export const QUOTE_DESCRIPTION = "Here's what we'll do: remove the existing material, prepare a compacted base, install the new product to the layout we discussed, and leave the site clean. Timeline is about 2–3 days depending on weather.";
export const JOB_NOTES = "Gate code 1234. Park on the street. Controller is in the garage on the left wall. Friendly dog in the backyard. Client prefers a text when we're on the way.";
export const CLIENT_NOTE = "Gate code, dog in the yard, prefers texts, call before arriving…";
export const ACCESS_NOTES = "Gate code 1234, park in the driveway, side door is unlocked.";
export const PIN_NOTES = "Interested in window cleaning in the spring. 2-storey, about 24 windows. Come back on Saturday morning.";
export const CHANGE_REQUEST = "Could we use a darker paver and leave out the lighting?";
