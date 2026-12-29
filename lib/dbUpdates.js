// Database updates (the numbered files in supabase/). The app checks which ones are missing by looking for
// one table or column each update adds, so Settings can say exactly what to run, and nobody else sees file names.
import { supabase } from "@/lib/supabase";

export const DB_UPDATES = [
  { code: "003", file: "003_dashboard.sql", what: "Quotes and invoices", table: "invoices", col: "id" },
  { code: "004", file: "004_profit.sql", what: "Expenses for profit", table: "expenses", col: "id" },
  { code: "005", file: "005_app.sql", what: "Core app tables", table: "customers", col: "id" },
  { code: "010", file: "010_live_map.sql", what: "Live map", table: "jobs", col: "lat" },
  { code: "011", file: "011_clients.sql", what: "Clients, properties and invoices", table: "properties", col: "id" },
  { code: "013", file: "013_tags_rebook.sql", what: "Client tags", table: "company_tags", col: "id" },
  { code: "014", file: "014_texting.sql", what: "Texting", table: "customers", col: "sms_consent" },
  { code: "015", file: "015_designs.sql", what: "Sprinkler designs", table: "designs", col: "id" },
  { code: "016", file: "016_plans.sql", what: "Plans and access", table: "companies", col: "plan" },
  { code: "017", file: "017_quote_builder.sql", what: "Quote builder", table: "quotes", col: "salesperson_id" },
  { code: "018", file: "018_quote_presentation.sql", what: "Quote look and galleries", table: "quotes", col: "show" },
  { code: "019", file: "019_contracts.sql", what: "Contracts", table: "contracts", col: "id" },
  { code: "020", file: "020_expenses.sql", what: "Expenses and receipts", table: "expenses", col: "receipt_path" },
  { code: "021", file: "021_profitability.sql", what: "Job profitability", table: "overhead_items", col: "id" },
  { code: "022", file: "022_quote_costs_templates.sql", what: "Internal costs and quote templates", table: "quote_starters", col: "id" },
  { code: "023", file: "023_profit_fixes.sql", what: "Live invoice updates", check: false },
  { code: "024", file: "024_mileage.sql", what: "Mileage", table: "mileage_entries", col: "id" },
  { code: "025", file: "025_field.sql", what: "Job photos and checklists", table: "job_photos", col: "id" },
  { code: "026", file: "026_calendar.sql", what: "Calendar and client messages", table: "jobs", col: "end_on" },
  { code: "027", file: "027_sales.sql", what: "Follow-ups and reviews", table: "quotes", col: "followed_up_at" },
  { code: "028", file: "028_plans.sql", what: "Maintenance plans", table: "service_plans", col: "id" },
  { code: "029", file: "029_payment_schedule.sql", what: "Payment schedule", table: "quotes", col: "payment_schedule" },
  { code: "030", file: "030_quote_signing.sql", what: "Signing records and alerts", table: "app_alerts", col: "id" },
  { code: "031", file: "031_quote_change_requests.sql", what: "Change requests", table: "quotes", col: "changes_requested_at" },
  { code: "032", file: "032_plan_repeats.sql", what: "Quarterly and yearly plans", table: "service_plans", col: "repeat_unit" },
  { code: "033", file: "033_quote_test_links.sql", what: "Test links that don't count as the client opening", rpc: "get_public_quote_test", args: { p_token: "00000000-0000-0000-0000-000000000000" } },
  { code: "034", file: "034_job_confirmations.sql", what: "Booking confirmations from the calendar", table: "jobs", col: "confirmation_sent_at" },
  { code: "035", file: "035_invoice_pay.sql", what: "Invoices clients can open and pay", table: "invoices", col: "token" },
  { code: "036", file: "036_crew_view.sql", what: "Crew view: today's jobs, no prices", table: "company_settings", col: "crew" },
  { code: "037", file: "037_app_lock.sql", what: "App lock with Face ID", table: "company_settings", col: "security" },
  { code: "038", file: "038_join_as_crew.sql", what: "New team members start as Crew", check: false },
  { code: "039", file: "039_payroll_prep.sql", what: "Time clock, timesheets and payroll", rpc: "clock_settings" },
  { code: "040", file: "040_my_rate.sql", what: "Everyone sees their own pay rate", check: false },
  { code: "041", file: "041_goals.sql", what: "Goals and bonuses for your team", rpc: "goal_board" },
  { code: "042", file: "042_accounting.sql", what: "QuickBooks and accountant packages", table: "accounting_settings", col: "mode" },
  { code: "044", file: "044_rain_delay.sql", what: "Rain delay: move a day's jobs and text clients", table: "jobs", col: "schedule_log" },
  { code: "045", file: "045_team_chat.sql", what: "Team group chat", rpc: "team_chat_unread" },
  { code: "046", file: "046_texting_inbox.sql", what: "Texting Inbox", rpc: "sms_inbox" },
  { code: "048", file: "048_missed_calls.sql", what: "Missed-call text-back and AI texter", rpc: "booking_prefill" },
  { code: "050", file: "050_followups.sql", what: "Automatic follow-ups and appointment reminders", rpc: "followups_recovered" },
  { code: "051", file: "051_imports.sql", what: "Import quotes, invoices, jobs, payments and expenses", table: "imports", col: "id" },
  { code: "052", file: "052_reviews.sql", what: "Review requests and private feedback", rpc: "review_stats" },
  { code: "053", file: "053_referrals.sql", what: "Referral program and client pages", rpc: "referral_stats" },
  { code: "054", file: "054_lead_pipeline.sql", what: "Lead pipeline and website / ad leads", table: "opportunities", col: "id" },
  { code: "056", file: "056_field_notes.sql", what: "Crew notes, sign-offs and paid on site (offline mode)", table: "job_field_notes", col: "id" },
  { code: "057", file: "057_tours.sql", what: "Guided tour progress (any device)", table: "user_settings", col: "tours" },
  { code: "058", file: "058_design_renders.sql", what: "Design studio: AI renders and client share links", table: "design_renders", col: "id" },
  { code: "059", file: "059_design_sheets.sql", what: "Design studio: plan sheets saved for the client", table: "designs", col: "sheet_path" },
  { code: "060", file: "060_quote_design_photos.sql", what: "Sprinkler layout pictures on quotes", table: "quotes", col: "design_photos" },
  { code: "061", file: "061_design_ai_uses.sql", what: "Design studio: Find driveway & lawn counts toward the daily AI limit", table: "design_ai_uses", col: "kind" },
  { code: "062", file: "062_crewly_water_free.sql", what: "Design studio: Crewly water pictures don't use AI renders", check: false },
  { code: "063", file: "063_company_phone.sql", what: "Your business phone on the client's copy of their layout", table: "companies", col: "phone" },
  { code: "066", file: "066_clean_base_shared.sql", what: "Design studio: the client's link can show the clean base picture", check: false },
  { code: "067", file: "067_company_equipment.sql", what: "Design studio: My equipment (brands, models and prices) shared with your team", table: "companies", col: "equipment" },
  { code: "068", file: "068_push_finish.sql", what: "Notifications: one-tap setup, what each person is notified about, quiet hours and job reminders", table: "notify_prefs", col: "tz" },
  { code: "069", file: "069_job_crews.sql", what: "Crews on the schedule: drag jobs to a crew and keep the day's order", table: "jobs", col: "crew_key" },
  { code: "070", file: "070_bill_to_company.sql", what: "Bill a client under their company name on quotes, invoices and receipts", table: "customers", col: "bill_to_company" },
];

const MISSING = /does not exist|could not find|schema cache|relation .* not|column .* not/i;
// -> { missing: [update…], checked: n, error }
export async function checkDbUpdates() {
  if (!supabase) return { missing: [], checked: 0 };
  const list = DB_UPDATES.filter((u) => u.check !== false);
  const results = await Promise.all(list.map(async (u) => {
    const { error } = u.rpc ? await supabase.rpc(u.rpc, u.args || {}) : await supabase.from(u.table).select(u.col).limit(1);
    if (u.rpc) return error && (error.code === "PGRST202" || /Could not find the function|does not exist/i.test(error.message || "")) ? u : null;
    return error && (MISSING.test(error.message || "") || ["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code)) ? u : null;
  }));
  return { missing: results.filter(Boolean), checked: list.length };
}

// Who's looking decides how a "needs an update" message reads (set by AppShell when the account loads).
let viewerRole = "";
export const setViewerRole = (role) => { viewerRole = role || ""; };
const isOwnerish = () => viewerRole === "owner" || viewerRole === "manager";

// "This needs a database update…" for owners and managers, a friendly line for everyone else. No file names.
export function setupMsg(...codes) {
  const n = codes.filter(Boolean);
  return isOwnerish()
    ? `This needs a database update${n.length ? ` (${n.join(", ")})` : ""}. Settings → Database updates shows what to run.`
    : "This feature isn't switched on yet. Ask your manager.";
}
// short note after a save that skipped something because of a missing update
export const setupNote = (code) => (isOwnerish() ? ` (some details weren't saved: database update ${code} is needed)` : "");
