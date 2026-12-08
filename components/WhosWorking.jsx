"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadClockSettings, CLOCK_EVENT } from "@/lib/timeclock";
import { clockStatus, hm } from "@/lib/payrollMath";

const time = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };

// Owners/managers: who's on the clock right now, on which job, and for how long (database update 039).
// `fallback` shows until 039 is run; `compact` = the dashboard card (only people working or on break).
export default function WhosWorking({ account, compact = false, fallback = null }) {
  const [state, setState] = useState(null); // null loading | { ready:false } | { people, entries, jobs }
  const [, tick] = useState(0);

  async function load() {
    const s = await loadClockSettings();
    if (!s.ready) { setState({ ready: false }); return; }
    const [ppl, ent] = await Promise.all([
      supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).order("full_name"),
      supabase.from("time_entries").select("id, user_id, kind, job_id, started_at, ended_at").or(`started_at.gte.${new Date(Date.now() - 20 * 3600000).toISOString()},ended_at.is.null`).order("started_at"),
    ]);
    if (ent.error) { setState({ ready: false }); return; }
    const jobIds = [...new Set((ent.data || []).map((e) => e.job_id).filter(Boolean))];
    const jobs = jobIds.length ? (await supabase.from("jobs").select("id, customer_name, service").in("id", jobIds)).data || [] : [];
    setState({ ready: true, people: ppl.data || [], entries: ent.data || [], jobs: Object.fromEntries(jobs.map((j) => [j.id, j])) });
  }

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    load();
    const t = setInterval(() => { tick((n) => n + 1); }, 30000);
    const r = setInterval(load, 90000);
    const onClock = () => load();
    const onBack = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener(CLOCK_EVENT, onClock);
    document.addEventListener("visibilitychange", onBack);
    // live updates when someone clocks in or out
    const ch = supabase.channel ? supabase.channel(`whos-working-${account.company.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "time_entries", filter: `company_id=eq.${account.company.id}` }, () => load())
      .subscribe() : null;
    return () => { clearInterval(t); clearInterval(r); window.removeEventListener(CLOCK_EVENT, onClock); document.removeEventListener("visibilitychange", onBack); if (ch) supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  if (!state) return compact ? null : <section className="panel"><Loader2 className="spin" /></section>;
  if (!state.ready) return fallback;

  const today = startOfToday();
  const rows = state.people.map((p) => {
    const mine = state.entries.filter((e) => e.user_id === p.id);
    const st = clockStatus(mine);
    const todayMs = mine.filter((e) => e.kind === "work" && (e.ended_at || new Date().toISOString()) >= today)
      .reduce((t, e) => t + ((e.ended_at ? new Date(e.ended_at).getTime() : Date.now()) - Math.max(new Date(e.started_at).getTime(), new Date(today).getTime())), 0);
    const last = [...mine].reverse().find((e) => e.ended_at);
    return { p, st, todayMs, last, job: st.open && st.open.job_id ? state.jobs[st.open.job_id] : null };
  });
  const order = { in: 0, break: 1, out: 2 };
  rows.sort((a, b) => order[a.st.state] - order[b.st.state] || String(a.p.full_name).localeCompare(String(b.p.full_name)));
  const on = rows.filter((x) => x.st.state !== "out");
  const shown = compact ? on : rows;

  if (compact && !on.length) {
    return (
      <section className="panel ww compact">
        <div className="ww-head"><Users size={18} /><b className="grow">Who&rsquo;s working</b><Link href="/today" className="muted small">Team</Link></div>
        <p className="muted small ww-none">Nobody is clocked in right now.</p>
      </section>
    );
  }

  return (
    <section className={`panel ww${compact ? " compact" : ""}`}>
      <div className="ww-head">
        <Users size={18} />
        <b className="grow">{compact ? "Who’s working" : `Your team · ${on.length} working`}</b>
        {compact && <span className="ww-count">{on.length} on the clock</span>}
        {!compact && <Link className="ghost-sm" href="/team/timesheets">Timesheets</Link>}
      </div>
      {!compact && rows.length <= 1 && <p className="muted small">No one else on the team yet. Invite people from Team &amp; invites.</p>}
      <ul className="ww-list">
        {shown.map(({ p, st, todayMs, last, job }) => (
          <li key={p.id} className={`ww-row st-${st.state}`}>
            <span className={`tc-dot ${st.state}`} aria-hidden />
            <span className="grow ww-main">
              <b>{p.full_name || "No name"}</b>
              <span className="muted small">
                {st.state === "in" && <>{job ? [job.customer_name, job.service].filter(Boolean).join(" · ") : "Not on a job"} · since {time(st.shiftStart)}</>}
                {st.state === "break" && <>On break · {hm(Date.now() - new Date(st.open.started_at).getTime())}</>}
                {st.state === "out" && (todayMs > 0 && last ? `Clocked out ${time(last.ended_at)} · ${hm(todayMs)} today` : "Not clocked in today")}
              </span>
            </span>
            <span className="ww-time">{st.state === "out" ? "" : hm(st.workedMs)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
