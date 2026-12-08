import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

// When Supabase keys aren't set yet, the app runs in "this phone only" mode.
export const hasSupabase = Boolean(url && key);

export const supabase = hasSupabase
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

// Crew view (database update 036): crew can't read the jobs table or company settings directly — they
// hold prices. Their reads go to crew-safe views with the same columns (money left empty, line items
// without prices, only the jobs they're on). Writes and RPCs are unchanged.
const CREW_VIEWS = { jobs: "jobs_crew", company_settings: "company_settings_crew" };
let crewMode = false;
if (supabase) {
  const plainFrom = supabase.from.bind(supabase);
  supabase.from = (table) => {
    const builder = plainFrom(table);
    if (crewMode && CREW_VIEWS[table]) {
      const view = plainFrom(CREW_VIEWS[table]);
      builder.select = (...args) => view.select(...args);
    }
    return builder;
  };
}
export const isCrewMode = () => crewMode;
// owners previewing the crew view read through the same crew-safe views, so prices really are gone
export async function setCrewPreviewMode(on) {
  if (!supabase) return;
  if (!on) { crewMode = false; return; }
  const { error } = await supabase.from("jobs_crew").select("id").limit(1);
  crewMode = !error;
}
async function enableCrewMode(on) {
  if (!on || !supabase) { crewMode = false; return; }
  // only once 036 is in: before that, crew keep the old behaviour (prices hidden on screen)
  const { error } = await supabase.from("jobs_crew").select("id").limit(1);
  crewMode = !error;
}

// Who is logged in, and which company are they in?
export async function getAccount() {
  if (!supabase) return { mode: "local" };
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return { mode: "cloud", user: null };
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, company_id, full_name, role")
    .eq("id", session.user.id)
    .maybeSingle();
  let company = null;
  if (profile && profile.company_id) {
    const res = await supabase.from("companies").select("*").eq("id", profile.company_id).maybeSingle();
    company = res.data;
  }
  await enableCrewMode(!!(profile && profile.role === "crew"));
  return { mode: "cloud", user: session.user, profile, company, crewSafe: crewMode };
}
