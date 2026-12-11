// Lead pipeline board (database update 054).
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { LEAD_BY_KEY } from "@/lib/leadSources";
import { SERVICE_BY_KEY } from "@/lib/services";

const MISSING = /opportunit|lead_keys|lead_deliveries|lead_sources|schema cache|Could not find the function/;
export const friendly = (e) => (!e ? null : MISSING.test(e.message || "") ? setupMsg("054") : e.message);

export const STAGES = [
  { key: "new", label: "New", hue: "#60a5fa" },
  { key: "quoted", label: "Quoted", hue: "#f59e0b" },
  { key: "won", label: "Won", hue: "#22c55e" },
  { key: "lost", label: "Lost", hue: "#94a3b8" },
];
export const LOST_REASONS = ["Too pricey", "Went with someone else", "No reply", "Not a fit", "Timing", "Declined the quote", "Other"];
const EXTRA_SOURCES = { google_ads: "Google ad", meta_ads: "Facebook / Instagram ad", instagram: "Instagram", facebook: "Facebook", organic: "Google search", booking: "Online booking", website: "Website", referral: "Referral", import: "Imported", repeat: "Repeat client", missed_call: "Missed call", other: "Other" };
export const sourceLabel = (k) => EXTRA_SOURCES[k] || (LEAD_BY_KEY[k] && LEAD_BY_KEY[k].label) || (k ? k.replace(/_/g, " ") : "Unknown");
export const serviceName = (s) => (SERVICE_BY_KEY[s] && SERVICE_BY_KEY[s].label) || String(s || "").replace(/_/g, " ");
export const days = (d) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400000));

// going cold: New 2+ days with no quote, Quoted 7+ days with no answer
export function cold(o) {
  if (o.stage === "new" && !o.quote_drafted && days(o.moved_at) >= 2) return `No quote in ${days(o.moved_at)} days`;
  if (o.stage === "quoted" && days(o.moved_at) >= 7) return `No reply in ${days(o.moved_at)} days`;
  return "";
}

export async function loadBoard({ older = false } = {}) {
  const since = new Date(Date.now() - (older ? 365 : 30) * 86400000).toISOString();
  const [open, closed] = await Promise.all([
    supabase.from("opportunities").select("*").in("stage", ["new", "quoted"]).order("moved_at", { ascending: false }).limit(1000),
    supabase.from("opportunities").select("*").in("stage", ["won", "lost"]).gte("moved_at", since).order("moved_at", { ascending: false }).limit(1000),
  ]);
  const error = open.error || closed.error;
  if (error) return { list: [], error: friendly(error) };
  const list = [...(open.data || []), ...(closed.data || [])];
  const ids = [...new Set(list.map((o) => o.customer_id))];
  const qids = list.map((o) => o.quote_id).filter(Boolean);
  const [cs, team, nudges] = await Promise.all([
    ids.length ? supabase.from("customers").select("id, name, phone, email, address").in("id", ids.slice(0, 1000)) : { data: [] },
    supabase.from("profiles").select("id, full_name"),
    qids.length ? supabase.from("followups").select("record_id, due_at").eq("kind", "quote").eq("status", "planned").in("record_id", qids.slice(0, 1000)) : { data: [] },
  ]);
  const byC = Object.fromEntries((cs.data || []).map((c) => [c.id, c]));
  const byP = Object.fromEntries(((team && team.data) || []).map((p) => [p.id, p.full_name]));
  const nudge = Object.fromEntries(((nudges && nudges.data) || []).map((n) => [n.record_id, n.due_at]));
  return {
    list: list.map((o) => ({ ...o, client: byC[o.customer_id] || { name: "Client" }, owner: byP[o.owner_id] || "", nudge: o.quote_id ? nudge[o.quote_id] || null : null })),
    team: (team && team.data) || [],
    error: null,
  };
}

export async function moveCard(id, stage, reason = "", note = "") {
  const { error } = await supabase.rpc("opportunity_move", { p_id: id, p_stage: stage, p_reason: reason, p_note: note });
  return friendly(error);
}
export async function updateCard(id, patch) {
  const { error } = await supabase.rpc("opportunity_update", { p_id: id, p: patch });
  return friendly(error);
}

// Results: by source and month for the last 12 months, and why jobs were lost
export async function loadResults() {
  const since = new Date(Date.now() - 365 * 86400000).toISOString();
  const { data, error } = await supabase.from("opportunities").select("stage, source, amount, lost_reason, created_at, won_at, lost_at").gte("created_at", since).limit(5000);
  if (error) return { error: friendly(error) };
  const by = (keyFn) => {
    const m = {};
    for (const o of data || []) {
      const k = keyFn(o);
      m[k] = m[k] || { leads: 0, won: 0, lost: 0, wonAmt: 0 };
      m[k].leads++;
      if (o.stage === "won") { m[k].won++; m[k].wonAmt += Number(o.amount || 0); }
      if (o.stage === "lost") m[k].lost++;
    }
    return Object.entries(m).map(([k, v]) => ({ key: k, ...v, rate: v.won + v.lost ? Math.round((v.won / (v.won + v.lost)) * 100) : null }));
  };
  const reasons = {};
  (data || []).filter((o) => o.stage === "lost").forEach((o) => { const r = o.lost_reason || "No reason given"; reasons[r] = (reasons[r] || 0) + 1; });
  return {
    sources: by((o) => o.source || "other").sort((a, b) => b.leads - a.leads),
    months: by((o) => String(o.created_at).slice(0, 7)).sort((a, b) => (a.key < b.key ? 1 : -1)),
    reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]),
    error: null,
  };
}

// Settings → Lead sources
export async function loadLeadSettings(account) {
  const [k, st, del] = await Promise.all([
    supabase.rpc("lead_keys"),
    supabase.from("company_settings").select("lead_sources").eq("company_id", account.company.id).maybeSingle(),
    supabase.from("lead_deliveries").select("id, received_at, channel, status, reason, name, customer_id").order("received_at", { ascending: false }).limit(20),
  ]);
  if (k.error) return { error: friendly(k.error) };
  return { keys: k.data, s: (st.data && st.data.lead_sources) || {}, log: del.data || [], error: null };
}
export async function resetKey(which) {
  const { data, error } = await supabase.rpc("lead_keys", { p_reset: which });
  return { keys: data, error: friendly(error) };
}
export async function saveLeadSettings(account, patch) {
  const { data } = await supabase.from("company_settings").select("lead_sources").eq("company_id", account.company.id).maybeSingle();
  const lead_sources = { ...((data && data.lead_sources) || {}), ...patch };
  const { error } = await supabase.from("company_settings").update({ lead_sources }).eq("company_id", account.company.id);
  return friendly(error);
}
export async function sendTestLead() {
  const { error } = await supabase.rpc("lead_test");
  return friendly(error);
}
export async function newLeadsToday() {
  const { count, error } = await supabase.from("opportunities").select("id", { count: "exact", head: true }).eq("stage", "new").gte("created_at", new Date(Date.now() - 86400000).toISOString());
  return error ? 0 : count || 0;
}
