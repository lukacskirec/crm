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
  crewMode = !error || /Failed to fetch|NetworkError|Load failed|network/i.test((error && error.message) || ""); // no signal: stay safe
}

// Offline mode: the last account loaded with signal, so a phone with no signal stays signed in (and isn't
// sent to sign-in or onboarding). Wiped on sign-out.
const ACCOUNT_KEY = "crewly_account_v1";
const noSignal = (e) => !!e && (/Failed to fetch|NetworkError|Load failed|network|timeout|fetch failed/i.test(`${e.message || e}`)
  || e.name === "AuthRetryableFetchError" || e.status === 0 || (typeof navigator !== "undefined" && navigator.onLine === false));
function readSaved() { try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null"); } catch { return null; } }
function save(acc) {
  try {
    const u = acc.user;
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ user: { id: u.id, email: u.email, user_metadata: u.user_metadata || {} }, profile: acc.profile, company: acc.company, crewSafe: acc.crewSafe }));
  } catch { /* private mode */ }
}
// the session Supabase keeps on the phone, even when it couldn't be refreshed for lack of signal
function storedUserId() {
  try {
    const ref = new URL(url).hostname.split(".")[0];
    const s = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) || "null");
    const user = s && (s.user || (s.currentSession && s.currentSession.user));
    return user ? user.id : null;
  } catch { return null; }
}
// Sign out, even with no signal (Supabase can't tell the server, so the session is removed from this phone).
export async function signOutHere() {
  if (!supabase) return;
  let failed = false;
  try { const { error } = await supabase.auth.signOut(); failed = !!error; } catch { failed = true; }
  if (failed) {
    try { const ref = new URL(url).hostname.split(".")[0]; localStorage.removeItem(`sb-${ref}-auth-token`); } catch { /* private mode */ }
    try { await supabase.auth.signOut({ scope: "local" }); } catch { /* already gone */ }
  }
  try { localStorage.removeItem(ACCOUNT_KEY); } catch { /* private mode */ }
}
function offlineAccount(userId) {
  const saved = readSaved();
  if (!saved || !saved.user || saved.user.id !== userId) return null;
  crewMode = !!saved.crewSafe;
  return { mode: "cloud", ...saved, offline: true };
}

// Who is logged in, and which company are they in?
export async function getAccount() {
  if (!supabase) return { mode: "local" };
  const { data, error: sErr } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) {
    // no signal to refresh an old session: keep them signed in with the saved account
    const id = storedUserId();
    if (id && (noSignal(sErr) || (typeof navigator !== "undefined" && navigator.onLine === false))) {
      const acc = offlineAccount(id);
      if (acc) return acc;
    }
    return { mode: "cloud", user: null };
  }
  const { data: profile, error: pErr } = await supabase
    .from("profiles")
    .select("id, company_id, full_name, role")
    .eq("id", session.user.id)
    .maybeSingle();
  if (pErr && noSignal(pErr)) {
    const acc = offlineAccount(session.user.id);
    if (acc) return { ...acc, user: session.user };
  }
  let company = null;
  if (profile && profile.company_id) {
    const res = await supabase.from("companies").select("*").eq("id", profile.company_id).maybeSingle();
    company = res.data;
    if (res.error && noSignal(res.error)) { const acc = offlineAccount(session.user.id); if (acc) return { ...acc, user: session.user }; }
  }
  await enableCrewMode(!!(profile && profile.role === "crew"));
  const acc = { mode: "cloud", user: session.user, profile, company, crewSafe: crewMode };
  if (profile && company) save(acc);
  return acc;
}
