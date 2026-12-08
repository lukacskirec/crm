"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Trophy, Target, Check, Clock, X, Settings2, Gift, Users } from "lucide-react";
import { useAccount, isManager } from "@/components/AppShell";
import { fireConfetti } from "@/lib/confetti";
import { loadBoard, logEntry, myPending, takeBack, awardsHistory, METRIC, rewardText, fmtCount, daysLeft, money, monthName } from "@/lib/goals";

const SEEN = "goal_awards_seen_v1";
const readSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN) || "[]")); } catch { return new Set(); } };
const writeSeen = (s) => { try { localStorage.setItem(SEEN, JSON.stringify([...s].slice(-200))); } catch { /* private mode */ } };

export function Ring({ value, target, size = 92, done }) {
  const pct = Math.max(0, Math.min(1, (Number(value) || 0) / (Number(target) || 1)));
  const r = size / 2 - 7, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={`goal-ring${done ? " done" : ""}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} className="goal-ring-bg" />
      <circle cx={size / 2} cy={size / 2} r={r} className="goal-ring-fg" strokeDasharray={`${c * pct} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

// Anyone: the goals set for them, their progress this period, "+1" for logged goals, and what they've earned.
export default function MyGoals() {
  const account = useAccount();
  const [board, setBoard] = useState(null);
  const [err, setErr] = useState("");
  const [history, setHistory] = useState([]);
  const [logFor, setLogFor] = useState(null);
  const [toast, setToast] = useState("");
  const me = account && account.user ? account.user.id : null;

  async function load() {
    const [b, h] = await Promise.all([loadBoard(), awardsHistory({ userId: me })]);
    if (b.error) { setErr(b.error); setBoard([]); return; }
    setErr(""); setBoard(b.goals); setHistory(h);
    // celebrate anything newly earned
    const seen = readSeen();
    const fresh = b.goals.flatMap((g) => (g.people || []).filter((p) => p.user_id === me && p.earned && p.award_id && !seen.has(p.award_id)).map((p) => ({ g, p })));
    if (fresh.length) {
      fresh.forEach(({ p }) => seen.add(p.award_id));
      writeSeen(seen);
      fireConfetti();
      const f = fresh[0].g;
      setToast(Number(f.reward_amount) > 0 ? `You earned ${money(f.reward_amount)}!` : `Goal reached: ${f.name}!`);
      setTimeout(() => setToast(""), 4000);
    }
  }
  useEffect(() => { if (account && account.mode === "cloud") load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [account]);

  if (!account || !board) return <div className="auth"><Loader2 className="spin" /></div>;

  const thisMonth = new Date().toISOString().slice(0, 7);
  const earnedMonth = history.filter((a) => !a.revoked && a.earned_on.slice(0, 7) === thisMonth).reduce((t, a) => t + Number(a.amount || 0), 0);
  const past = history.filter((a) => !a.revoked);
  const byMonth = {};
  for (const a of past) (byMonth[a.earned_on.slice(0, 7)] = byMonth[a.earned_on.slice(0, 7)] || []).push(a);

  return (
    <div className="page goals-page">
      <header className="page-top">
        <h1 className="grow">Goals</h1>
        {isManager(account) && <Link className="ghost-sm" href="/team/goals"><Settings2 size={15} /> Manage</Link>}
      </header>
      {err && <p className="auth-msg">{err}</p>}

      <section className="goals-earned">
        <Trophy size={26} />
        <div className="grow">
          <span>Earned this month</span>
          <b>{money(earnedMonth)}</b>
        </div>
      </section>

      {board.length === 0 && !err && (
        <div className="panel goals-empty">
          <Target size={28} />
          <b>No goals yet</b>
          <span className="muted small">{isManager(account) ? "Set goals for your team in Manage. They show up here for each person." : "When your manager sets goals for you, they show up here."}</span>
        </div>
      )}

      <ul className="goal-cards">
        {board.map((g) => {
          const mine = (g.people || []).find((p) => p.user_id === me) || { count: 0, earned: false, pending: 0 };
          const done = mine.earned;
          const m = METRIC[g.metric] || {};
          const others = g.leaderboard ? (g.people || []).filter((p) => p.user_id !== me).sort((a, b) => b.count - a.count) : [];
          return (
            <li key={g.id} className={`goal-card${done ? " done" : ""}${g.active ? "" : " paused"}`}>
              <div className="goal-top">
                <div className="goal-ringwrap">
                  <Ring value={mine.count} target={g.target} done={done} />
                  <span className="goal-ringtext">{done ? <Check size={30} /> : <><b>{fmtCount(g, mine.count)}</b><small>of {fmtCount(g, g.target)}</small></>}</span>
                </div>
                <div className="grow goal-info">
                  <b className="goal-name">{g.name}</b>
                  {rewardText(g) && <span className="goal-reward"><Gift size={14} /> {rewardText(g)}</span>}
                  <span className="muted small">{g.metric === "logged" ? "Tap +1, your manager approves" : m.short ? `Counts ${m.short}` : ""}{g.repeat !== "once" ? ` · resets ${g.repeat === "month" ? "monthly" : g.repeat === "week" ? "weekly" : "each pay period"}` : ""}</span>
                  <span className="goal-days"><Clock size={13} /> {done ? "Reached! 🎉" : `${daysLeft(g.to)} day${daysLeft(g.to) === 1 ? "" : "s"} left`}</span>
                </div>
              </div>
              {g.metric === "logged" && g.active && !done && (
                <button className="goal-plus" onClick={() => setLogFor(g)}><Plus size={20} /> +1</button>
              )}
              {g.metric === "logged" && mine.pending > 0 && <p className="goal-wait"><Clock size={14} /> {mine.pending} waiting for approval</p>}
              {!g.active && <p className="muted small">Paused by your manager.</p>}
              {others.length > 0 && (
                <div className="goal-board"><Users size={14} /> {others.slice(0, 5).map((p) => <span key={p.user_id}>{(p.name || "").split(" ")[0]} {fmtCount(g, p.count)}</span>)}</div>
              )}
            </li>
          );
        })}
      </ul>

      {Object.keys(byMonth).length > 0 && (
        <section className="panel">
          <h2>What you&rsquo;ve earned</h2>
          {Object.keys(byMonth).sort().reverse().map((mo) => (
            <div key={mo} className="goal-hist">
              <div className="ts-dayhead"><b>{monthName(mo)}</b><b>{money(byMonth[mo].reduce((t, a) => t + Number(a.amount || 0), 0))}</b></div>
              <ul>{byMonth[mo].map((a) => <li key={a.id}><Trophy size={13} /> <span className="grow">{a.goal_name}</span> <span>{[Number(a.amount) > 0 ? money(a.amount) : "", a.reward_text].filter(Boolean).join(" + ")}</span></li>)}</ul>
            </div>
          ))}
        </section>
      )}

      {logFor && <LogSheet account={account} goal={logFor} onClose={() => setLogFor(null)} onSaved={() => { setLogFor(null); setToast("Sent for approval 👍"); setTimeout(() => setToast(""), 2500); load(); }} />}
      {toast && <div className="toast glass dash-toast">{toast}</div>}
    </div>
  );
}

function LogSheet({ account, goal, onClose, onSaved }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pending, setPending] = useState([]);
  useEffect(() => { myPending(goal.id).then(setPending); }, [goal.id]);
  async function save() {
    setBusy(true); setErr("");
    const e = await logEntry(account, goal.id, note);
    setBusy(false);
    if (e) setErr(e); else onSaved();
  }
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass goal-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Log ${goal.name}`}>
        <div className="grab" />
        <h2>+1 for &ldquo;{goal.name}&rdquo;</h2>
        <label className="field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Review from Mary Smith" maxLength={200} autoFocus /></label>
        <p className="muted small">Your manager approves it, then it counts.</p>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary goal-save" disabled={busy} onClick={save}>{busy ? <Loader2 size={18} className="spin" /> : <Plus size={18} />} Send +1</button>
        {pending.length > 0 && (
          <>
            <h3 className="pr-h3">Waiting for approval</h3>
            <ul className="goal-pending">
              {pending.map((p) => (
                <li key={p.id}><span className="grow">{p.note || "No note"} <small className="muted">{new Date(p.created_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</small></span>
                  <button className="icon-plain" aria-label="Take back" onClick={async () => { await takeBack(p.id); setPending((l) => l.filter((x) => x.id !== p.id)); }}><X size={16} /></button></li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
