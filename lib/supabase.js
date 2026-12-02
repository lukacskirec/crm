import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

// When Supabase keys aren't set yet, the app runs in "this phone only" mode.
export const hasSupabase = Boolean(url && key);

export const supabase = hasSupabase
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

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
  return { mode: "cloud", user: session.user, profile, company };
}
