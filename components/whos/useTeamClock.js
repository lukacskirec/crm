"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { loadClockSettings, CLOCK_EVENT } from "@/lib/timeclock";
import { clockStatus } from "@/lib/payrollMath";

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const ms = (ts) => new Date(ts).getTime();

// Owners/managers: everyone's clock right now, live. { ready:false } until database update 039 is run.
export function useTeamClock(account, enabled = true) {
  const [state, setState] = useState(null);
  const [, tick] = useState(0);
  const loading = useRef(false);
  const cid = account && account.company ? account.company.id : null;

  async function load() {
    if (loading.current) return;
    loading.current = true;
    try {
      const s = await loadClockSettings();
      if (!s.ready) { setState({ ready: false }); return; }
      const since = new Date(Date.now() - 20 * 3600000).toISOString();
      let ppl = await supabase.from("profiles").select("id, full_name, role, phone").eq("company_id", cid).order("full_name");
      if (ppl.error) ppl = await supabase.from("profiles").select("id, full_name, role").eq("company_id", cid).order("full_name");
      const [ent, loc] = await Promise.all([
        supabase.from("time_entries").select("id, user_id, kind, job_id, started_at, ended_at").or(`started_at.gte.${since},ended_at.is.null`).order("started_at"),
        supabase.from("crew_locations").select("user_id, updated_at"),
      ]);
      if (ent.error) { setState({ ready: false }); return; }
      const jobIds = [...new Set((ent.data || []).map((e) => e.job_id).filter(Boolean))];
      const jobs = jobIds.length ? (await supabase.from("jobs").select("id, customer_name, service").in("id", jobIds)).data || [] : [];
      setState({
        ready: true, people: ppl.data || [], entries: ent.data || [], jobs: Object.fromEntries(jobs.map((j) => [j.id, j])),
        sharing: new Set((loc.data || []).filter((l) => Date.now() - ms(l.updated_at) < 30 * 60000).map((l) => l.user_id)),
      });
    } finally { loading.current = false; }
  }

  useEffect(() => {
    if (!enabled || !cid || !account || account.mode !== "cloud") return;
    load();
    const t = setInterval(() => tick((n) => n + 1), 30000);
    const r = setInterval(load, 90000);
    const onClock = () => load();
    const onBack = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener(CLOCK_EVENT, onClock);
    document.addEventListener("visibilitychange", onBack);
    const ch = supabase.channel ? supabase.channel(`team-clock-${cid}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "time_entries", filter: `company_id=eq.${cid}` }, () => load())
      .subscribe() : null;
    return () => { clearInterval(t); clearInterval(r); window.removeEventListener(CLOCK_EVENT, onClock); document.removeEventListener("visibilitychange", onBack); if (ch) supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, cid]);

  if (!state) return { loading: true, ready: false };
  if (!state.ready) return { ready: false };
  return { ready: true, ...summarize(state), reload: load };
}

// rows per person with today's timeline, plus the team summary
export function summarize(state, now = Date.now()) {
  const today = startOfToday();
  const rows = state.people.map((p) => {
    const mine = state.entries.filter((e) => e.user_id === p.id).sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
    const st = clockStatus(mine, now);
    const todays = mine.filter((e) => (e.ended_at ? ms(e.ended_at) : now) >= today);
    const span = (e) => Math.max(0, (e.ended_at ? ms(e.ended_at) : now) - Math.max(ms(e.started_at), today));
    const workMs = todays.filter((e) => e.kind === "work").reduce((t, e) => t + span(e), 0);
    const breakMs = todays.filter((e) => e.kind === "break").reduce((t, e) => t + span(e), 0);
    const last = [...mine].reverse().find((e) => e.ended_at);
    return {
      p, st, workMs, breakMs, todays, last, sharing: state.sharing.has(p.id),
      job: st.open && st.open.kind === "work" && st.open.job_id ? state.jobs[st.open.job_id] || null : null,
    };
  });
  const order = { in: 0, break: 1, out: 2 };
  rows.sort((a, b) => order[a.st.state] - order[b.st.state] || String(a.p.full_name || "").localeCompare(String(b.p.full_name || "")));
  return {
    rows, jobs: state.jobs,
    working: rows.filter((x) => x.st.state === "in").length,
    onBreak: rows.filter((x) => x.st.state === "break").length,
    off: rows.filter((x) => x.st.state === "out").length,
    teamMs: rows.reduce((t, x) => t + x.workMs, 0),
  };
}
