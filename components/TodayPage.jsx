"use client";

import { useEffect, useState } from "react";
import { Loader2, LogIn, LogOut, Coffee, UtensilsCrossed, Camera } from "lucide-react";
import AddExpense from "@/components/expenses/AddExpense";
import FinanceReminders from "@/components/FinanceReminders";
import SalesNudges from "@/components/SalesNudges";
import AlertsCard from "@/components/AlertsCard";
import { supabase } from "@/lib/supabase";
import { localList, localInsert } from "@/lib/localdb";
import { announcePunch, hasSeenConsent, markConsentSeen, askPermission, clearMyLocation } from "@/lib/crewLocation";
import { useAccount, isManager, useShell } from "@/components/AppShell";
import CrewToday from "@/components/CrewToday";
import TimeClock from "@/components/TimeClock";
import WhosWorking from "@/components/WhosWorking";
import { setupMsg } from "@/lib/dbUpdates";
import { useOffline } from "@/components/offline/OfflineManager";

const STATUS = {
  working: { label: "Working", cls: "st-working" },
  lunch: { label: "On lunch", cls: "st-lunch" },
  out: { label: "Punched out", cls: "st-out" },
  none: { label: "Not in yet", cls: "st-none" },
};

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
const time = (iso) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

// Work out where someone is from today's punches (oldest first).
function summarize(punches) {
  let status = "none";
  let worked = 0;
  let since = null;
  let firstIn = null;
  let lastOut = null;
  let lunchMins = 0;
  let lunchSince = null;
  for (const p of punches) {
    const t = new Date(p.at).getTime();
    if (p.kind === "in") {
      status = "working";
      since = t;
      if (!firstIn) firstIn = p.at;
    } else if (p.kind === "lunch_start" && status === "working") {
      worked += t - since;
      status = "lunch";
      lunchSince = t;
    } else if (p.kind === "lunch_end" && status === "lunch") {
      lunchMins += (t - lunchSince) / 60000;
      status = "working";
      since = t;
    } else if (p.kind === "out") {
      if (status === "working") worked += t - since;
      if (status === "lunch") lunchMins += (t - lunchSince) / 60000;
      status = "out";
      lastOut = p.at;
    }
  }
  if (status === "working") worked += Date.now() - since;
  return { status, workedMins: Math.round(worked / 60000), lunchMins: Math.round(lunchMins), firstIn, lastOut };
}

const hm = (mins) => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;

export default function TodayPage() {
  const account = useAccount();
  const [people, setPeople] = useState(null);
  const [punches, setPunches] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [, tick] = useState(0);
  const [consent, setConsent] = useState(false);
  const [receipt, setReceipt] = useState(false);

  const cloud = account && account.mode === "cloud";
  const me = cloud ? account.user.id : "me";
  const manager = isManager(account);
  const { crewPreview } = useShell();
  const crew = cloud && account.profile && account.profile.role === "crew";
  const offline = useOffline();

  async function load() {
    const since = startOfToday().toISOString();
    if (!cloud) {
      setPeople([{ id: "me", full_name: "You", role: "" }]);
      setPunches(localList("punches").filter((p) => p.at >= since).sort((a, b) => a.at.localeCompare(b.at)));
      return;
    }
    const [{ data: ppl }, { data: pun, error }] = await Promise.all([
      supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).order("full_name"),
      supabase.from("time_punches").select("user_id, kind, at").gte("at", since).order("at"),
    ]);
    if (error && !/Failed to fetch|NetworkError|Load failed|network/i.test(error.message || "")) setMsg(setupMsg("005"));
    setPeople(ppl && ppl.length ? ppl : [{ id: me, full_name: (account.profile && account.profile.full_name) || "You", role: "" }]);
    setPunches(pun || []);
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60000); // keep "hours worked" ticking
    return () => clearInterval(t);
  }, []);

  if (!account || !people) return <div className="auth"><Loader2 className="spin" /></div>;

  const mine = summarize(punches.filter((p) => p.user_id === me || (!cloud && !p.user_id)));

  async function punch(kind) {
    // First time punching in: explain location sharing before the phone asks.
    if (cloud && kind === "in" && !hasSeenConsent()) {
      setConsent(true);
      return;
    }
    setBusy(true);
    setMsg("");
    if (!cloud) {
      localInsert("punches", { kind, at: new Date().toISOString(), user_id: "me" });
    } else {
      const { error } = await supabase.from("time_punches").insert({ company_id: account.company.id, user_id: me, kind });
      if (error) setMsg(error.message);
    }
    if (cloud && kind === "out") await clearMyLocation(me);
    if (cloud) announcePunch(kind);
    await load();
    setBusy(false);
  }

  async function acceptConsent() {
    markConsentSeen();
    setConsent(false);
    await askPermission(); // shows the phone's own prompt; punching in works either way
    punch("in");
  }

  const actions = {
    none: [{ kind: "in", label: "Punch in", icon: LogIn, cls: "go" }],
    out: [{ kind: "in", label: "Punch back in", icon: LogIn, cls: "go" }],
    working: [
      { kind: "lunch_start", label: "Start lunch", icon: UtensilsCrossed, cls: "lunch" },
      { kind: "out", label: "Punch out", icon: LogOut, cls: "stop" },
    ],
    lunch: [{ kind: "lunch_end", label: "End lunch", icon: Coffee, cls: "go" }],
  }[mine.status];

  const team = cloud && manager ? people.filter((p) => p.id !== me) : [];

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Today</h1>
        {cloud && <button className="ghost-sm" onClick={() => setReceipt(true)}><Camera size={16} /> Receipt</button>}
      </header>
      {receipt && <AddExpense account={account} onClose={() => setReceipt(false)} onSaved={() => { setReceipt(false); setMsg("Receipt sent. Thanks!"); }} />}
      {!crew && <p className="muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>}
      {msg && <p className="auth-msg">{msg}</p>}
      {crew && <CrewToday account={account} preview={!!crewPreview} who={crewPreview ? crewPreview.id : account.user.id}
        whoName={crewPreview ? crewPreview.name : (account.profile && account.profile.full_name) || ""} />}
      {/* no signal: office roles get today's jobs from the copy saved on this phone */}
      {cloud && !crew && offline && <CrewToday account={account} who={account.user.id} everyone whoName={(account.profile && account.profile.full_name) || ""} />}
      {cloud && !crewPreview && !offline && <AlertsCard />}
      {cloud && manager && !offline && <FinanceReminders />}
      {cloud && !crew && !offline && <SalesNudges />}

      {(() => {
        const oldClock = (
        <section className="panel clock" data-tour="clock">
          <div className="clock-head">
            <h2>You</h2>
            <span className={`st-chip ${STATUS[mine.status].cls}`}>{STATUS[mine.status].label}</span>
          </div>
          <p className="muted small">
            {mine.firstIn ? `In at ${time(mine.firstIn)}` : "Not punched in today"}
            {mine.workedMins > 0 && ` · ${hm(mine.workedMins)} worked`}
            {mine.lunchMins > 0 && ` · ${mine.lunchMins} min lunch`}
            {mine.status === "out" && mine.lastOut && ` · Out at ${time(mine.lastOut)}`}
          </p>
          <div className="clock-btns">
            {actions.map((a) => {
              const Icon = a.icon;
              return (
                <button key={a.kind} className={`clock-btn ${a.cls}`} disabled={busy} onClick={() => punch(a.kind)}>
                  {busy ? <Loader2 size={22} className="spin" /> : <Icon size={22} />} {a.label}
                </button>
              );
            })}
          </div>
        </section>
        );
        return cloud ? <TimeClock account={account} fallback={oldClock} /> : oldClock;
      })()}

      {cloud && manager && !offline && (
        <WhosWorking account={account} fallback={(
        <section className="panel">
          <div className="clock-head"><h2>Your team</h2><a className="ghost-sm" href="/team/timesheets">Timesheets</a></div>
          {team.length === 0 ? (
            <p className="muted small">No one else on the team yet. Invite people from Team &amp; invites.</p>
          ) : (
            <ul className="members">
              {team.map((p) => {
                const s = summarize(punches.filter((x) => x.user_id === p.id));
                return (
                  <li key={p.id}>
                    <div className="avatar">{(p.full_name || "?").slice(0, 1).toUpperCase()}</div>
                    <div className="grow">
                      <b>{p.full_name || "No name"}</b>
                      <span className="muted small">
                        {s.firstIn ? `In ${time(s.firstIn)}` : "—"}
                        {s.workedMins > 0 && ` · ${hm(s.workedMins)}`}
                        {s.status === "out" && s.lastOut && ` · Out ${time(s.lastOut)}`}
                      </span>
                    </div>
                    <span className={`st-chip ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        )} />
      )}
      {consent && (
        <div className="dash-overlay" onClick={() => setConsent(false)}>
          <div className="dash-sheet glass loc-consent" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Location sharing">
            <div className="grab" />
            <div className="loc-consent-icon">📍</div>
            <h2>Location while you&rsquo;re on the clock</h2>
            <p>
              While you&rsquo;re punched in, Crewly shares your location with your managers so they can see where the crew is.
              It stops when you punch out.
            </p>
            <ul className="loc-consent-list">
              <li>Only while you&rsquo;re punched in, never after hours</li>
              <li>Paused while you&rsquo;re on lunch</li>
              <li>Only your latest spot is kept, not a trail</li>
              <li>You&rsquo;ll see a 📍 pill at the top whenever it&rsquo;s on</li>
            </ul>
            <p className="muted small">Your phone will ask for permission next. If you say no, you can still punch in.</p>
            <button className="primary" onClick={acceptConsent}>Got it, punch me in</button>
          </div>
        </div>
      )}
    </div>
  );
}
