"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Loader2, Plus, Check, X, Pencil, Pause, Play, Trophy, Gift, Target } from "lucide-react";
import { useAccount, isManager } from "@/components/AppShell";
import { loadTeam } from "@/lib/payroll";
import {
  loadBoard, saveGoal, deleteGoal, setGoalActive, pendingEntries, decide, setAwardRevoked, awardsHistory,
  METRICS, METRIC, REPEATS, rewardText, fmtCount, daysLeft, money, monthName,
} from "@/lib/goals";

const ROLE_LABEL = { owner: "Owners", manager: "Managers", rep: "Sales reps", crew: "Crew" };
const whoText = (a, team) => {
  if (!a || a.mode === "all") return "Everyone";
  if (a.mode === "role") return (a.roles || []).map((r) => ROLE_LABEL[r] || r).join(", ") || "Nobody";
  const names = (a.people || []).map((id) => (team.find((p) => p.id === id) || {}).full_name).filter(Boolean);
  return names.length ? names.join(", ") : "Nobody";
};

const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric" });

// Owners/managers: set goals, see everyone's progress, approve "+1"s, untick rewards, past months.
export default function ManageGoals() {
  const account = useAccount();
  const router = useRouter();
  const [board, setBoard] = useState(null);
  const [team, setTeam] = useState([]);
  const [pending, setPending] = useState([]);
  const [history, setHistory] = useState([]);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const [b, t, p, h] = await Promise.all([loadBoard(), loadTeam(account), pendingEntries(), awardsHistory({ months: 12 })]);
    if (b.error) { setErr(b.error); setBoard([]); return; }
    setErr(""); setBoard(b.goals); setTeam(t); setPending(p); setHistory(h);
  }
  useEffect(() => {
    if (!account) return;
    if (!isManager(account)) { router.replace("/goals"); return; }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  if (!account || !board) return <div className="auth"><Loader2 className="spin" /></div>;
  const name = (id) => (team.find((p) => p.id === id) || {}).full_name || "Someone";
  const goalName = (id) => (board.find((g) => g.id === id) || {}).name || "Goal";

  async function act(key, fn, ok) {
    setBusy(key); setMsg("");
    const e = await fn();
    setBusy("");
    if (e) setMsg(e); else { if (ok) setMsg(ok); load(); }
  }

  const byMonth = {};
  for (const a of history) (byMonth[a.earned_on.slice(0, 7)] = byMonth[a.earned_on.slice(0, 7)] || []).push(a);

  return (
    <div className="page goals-page">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.push("/team")} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1 className="grow">Team goals</h1>
        <button className="primary slim goal-new" onClick={() => setEdit({})}><Plus size={17} /> New goal</button>
      </header>
      {err && <p className="auth-msg">{err}</p>}
      {msg && <p className="auth-msg">{msg}</p>}

      {pending.length > 0 && (
        <section className="panel goal-approvals">
          <div className="clock-head"><h2>Waiting for approval <span className="goal-badge">{pending.length}</span></h2>
            {pending.length > 1 && <button className="ghost-sm" disabled={!!busy} onClick={() => act("all", () => decide(account, pending.map((p) => p.id), "approved"), "All approved.")}><Check size={15} /> Approve all</button>}
          </div>
          <ul>
            {pending.map((p) => (
              <li key={p.id}>
                <span className="grow"><b>{name(p.user_id)}</b><span>{goalName(p.goal_id)}</span><span className="muted small">{p.note ? `“${p.note}” · ` : ""}{new Date(p.created_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</span></span>
                <button className="icon-plain goal-no" disabled={!!busy} aria-label="Decline" onClick={() => act(p.id, () => decide(account, [p.id], "declined"))}><X size={18} /></button>
                <button className="icon-plain goal-yes" disabled={!!busy} aria-label="Approve" onClick={() => act(p.id, () => decide(account, [p.id], "approved"))}><Check size={18} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {board.length === 0 && !err && (
        <div className="panel goals-empty">
          <Target size={28} />
          <b>No goals yet</b>
          <span className="muted small">Try &ldquo;10 Google reviews → $50 bonus&rdquo;, &ldquo;40 doors knocked a week&rdquo; or &ldquo;20 jobs done this month&rdquo;.</span>
          <button className="primary slim goal-new" onClick={() => setEdit({})}><Plus size={17} /> New goal</button>
        </div>
      )}

      <ul className="goal-cards">
        {board.map((g) => (
          <li key={g.id} className={`goal-card mgr${g.active ? "" : " paused"}`}>
            <div className="goal-mtop">
              <div className="grow goal-info">
                <b className="goal-name">{g.name}{!g.active && <small className="muted"> · paused</small>}</b>
                <span className="muted small">{fmtCount(g, g.target)} {(METRIC[g.metric] || {}).short} · {REPEATS.find((r) => r.key === g.repeat)?.label.toLowerCase()} · {whoText(g.assign, team)}</span>
                {rewardText(g) && <span className="goal-reward"><Gift size={14} /> {rewardText(g)}</span>}
                <span className="goal-days">This period: {shortDate(g.from)} – {shortDate(g.to)} · {daysLeft(g.to)} days left</span>
              </div>
              <button className="icon-plain" aria-label={`Edit ${g.name}`} onClick={() => setEdit({ ...g })}><Pencil size={17} /></button>
              <button className="icon-plain" aria-label={g.active ? "Pause" : "Turn on"} disabled={!!busy} onClick={() => act(g.id, () => setGoalActive(g.id, !g.active))}>{g.active ? <Pause size={17} /> : <Play size={17} />}</button>
            </div>
            {(g.people || []).length === 0 ? <p className="muted small">Nobody is assigned yet.</p> : (
              <ul className="goal-people">
                {[...g.people].sort((a, b) => b.count - a.count).map((p) => {
                  const pct = Math.min(100, Math.round((Number(p.count) / Number(g.target)) * 100));
                  return (
                    <li key={p.user_id}>
                      <span className="goal-pname">{p.name || "No name"}</span>
                      <span className="goal-bar"><i style={{ width: `${pct}%` }} className={p.earned ? "done" : ""} /></span>
                      <span className="goal-pcount">{fmtCount(g, p.count)}/{fmtCount(g, g.target)}{p.earned ? " ✓" : ""}</span>
                      {(p.earned || p.revoked) && p.award_id && (
                        <button className={`ghost-sm goal-award${p.revoked ? " off" : ""}`} disabled={!!busy} title={p.revoked ? "Give the reward" : "Take the reward back"}
                          onClick={() => act(p.award_id, () => setAwardRevoked(account, p.award_id, !p.revoked), p.revoked ? "Reward given back." : "Reward taken back. It won't be added to payroll.")}>
                          {p.revoked ? "Not earned" : "Earned"}
                        </button>
                      )}
                      {p.pending > 0 && <span className="goal-badge sm">{p.pending}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {Object.keys(byMonth).length > 0 && (
        <section className="panel">
          <h2>Rewards earned</h2>
          {Object.keys(byMonth).sort().reverse().map((mo) => (
            <div key={mo} className="goal-hist">
              <div className="ts-dayhead"><b>{monthName(mo)}</b><b>{money(byMonth[mo].filter((a) => !a.revoked).reduce((t, a) => t + Number(a.amount || 0), 0))}</b></div>
              <ul>{byMonth[mo].map((a) => (
                <li key={a.id} className={a.revoked ? "revoked" : ""}><Trophy size={13} /> <span className="grow">{name(a.user_id)} · {a.goal_name}</span> <span>{[Number(a.amount) > 0 ? money(a.amount) : "", a.reward_text].filter(Boolean).join(" + ")}{a.revoked ? " (taken back)" : ""}</span></li>
              ))}</ul>
            </div>
          ))}
          <p className="muted small">Cash bonuses are added to that pay period on the <Link href="/team/payroll">Payroll</Link> summary.</p>
        </section>
      )}

      {edit && <GoalSheet account={account} goal={edit} team={team} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); setMsg(m); load(); }} />}
    </div>
  );
}

function GoalSheet({ account, goal, team, onClose, onSaved }) {
  const [g, setG] = useState({
    name: "", metric: "logged", target: 10, reward_amount: 50, reward_text: "", repeat: "month", start_on: "", end_on: "",
    active: true, leaderboard: false, assign: { mode: "all" }, ...goal,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const set = (k, v) => setG((x) => ({ ...x, [k]: v }));
  const a = g.assign || { mode: "all" };
  const setA = (patch) => set("assign", { ...a, ...patch });
  const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    if (!g.name.trim()) return setErr("Give the goal a name.");
    if (!(Number(g.target) > 0)) return setErr("Set a target above 0.");
    if (g.repeat === "once" && !g.end_on) return setErr("Pick an end date for a one-time goal.");
    setBusy(true); setErr("");
    const e = await saveGoal(account, g);
    setBusy(false);
    if (e) setErr(e); else onSaved(goal.id ? "Goal saved." : "Goal added. Your team sees it on their Goals tab.");
  }
  async function del() {
    if (!sure) return setSure(true);
    setBusy(true);
    const e = await deleteGoal(goal.id);
    setBusy(false);
    if (e) setErr(e); else onSaved("Goal deleted. Rewards already earned are kept.");
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass goal-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={goal.id ? "Edit goal" : "New goal"}>
        <div className="grab" />
        <h2>{goal.id ? "Edit goal" : "New goal"}</h2>
        <label className="field"><span>Name</span><input value={g.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. 10 Google reviews" maxLength={80} /></label>

        <h3 className="pr-h3">What counts</h3>
        <div className="pr-choices">
          {METRICS.map((m) => (
            <button key={m.key} className={g.metric === m.key ? "on" : ""} onClick={() => set("metric", m.key)}>
              <b>{m.label}</b><span className="muted small">{m.hint}</span>
            </button>
          ))}
        </div>

        <div className="pr-row">
          <label className="field"><span>Target{METRIC[g.metric] && METRIC[g.metric].unit ? ` (${METRIC[g.metric].unit})` : ""}</span><input type="number" inputMode="decimal" min="1" step="1" value={g.target} onChange={(e) => set("target", e.target.value)} /></label>
          <label className="field"><span>Bonus ($, optional)</span><input type="number" inputMode="decimal" min="0" step="5" value={g.reward_amount} onChange={(e) => set("reward_amount", e.target.value)} /></label>
        </div>
        <label className="field"><span>Other reward (optional)</span><input value={g.reward_text} onChange={(e) => set("reward_text", e.target.value)} placeholder="e.g. Friday afternoon off, $25 gift card" maxLength={80} /></label>

        <h3 className="pr-h3">Who</h3>
        <div className="pr-seg">
          {[["all", "Everyone"], ["role", "A role"], ["people", "Pick people"]].map(([k, l]) => <button key={k} className={a.mode === k ? "on" : ""} onClick={() => setA({ mode: k })}>{l}</button>)}
        </div>
        {a.mode === "role" && (
          <div className="goal-chips">{["crew", "rep", "manager"].map((r) => <button key={r} className={(a.roles || []).includes(r) ? "on" : ""} onClick={() => setA({ roles: toggle(a.roles || [], r) })}>{ROLE_LABEL[r]}</button>)}</div>
        )}
        {a.mode === "people" && (
          <div className="goal-chips">{team.map((p) => <button key={p.id} className={(a.people || []).includes(p.id) ? "on" : ""} onClick={() => setA({ people: toggle(a.people || [], p.id) })}>{p.full_name || "No name"}</button>)}</div>
        )}

        <h3 className="pr-h3">Repeats</h3>
        <label className="field pr-field"><span>Starts fresh</span>
          <select value={g.repeat} onChange={(e) => set("repeat", e.target.value)}>{REPEATS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
        </label>
        {g.repeat === "once" && (
          <div className="pr-row">
            <label className="field"><span>Start</span><input type="date" value={g.start_on || ""} onChange={(e) => set("start_on", e.target.value)} /></label>
            <label className="field"><span>End</span><input type="date" value={g.end_on || ""} onChange={(e) => set("end_on", e.target.value)} /></label>
          </div>
        )}
        <label className="pr-switch"><input type="checkbox" checked={g.active !== false} onChange={(e) => set("active", e.target.checked)} /><span><b>Active</b><span className="muted small">Paused goals don&rsquo;t count or pay out.</span></span></label>
        <label className="pr-switch"><input type="checkbox" checked={!!g.leaderboard} onChange={(e) => set("leaderboard", e.target.checked)} /><span><b>Leaderboard</b><span className="muted small">Everyone on this goal can see each other&rsquo;s progress. Off: they only see their own.</span></span></label>

        {err && <p className="auth-msg">{err}</p>}
        <button className="primary goal-save" disabled={busy} onClick={save}>{busy ? <Loader2 size={18} className="spin" /> : <Check size={18} />} {goal.id ? "Save goal" : "Add goal"}</button>
        {goal.id && <button className={`delete${sure ? " confirm" : ""}`} disabled={busy} onClick={del}>{sure ? "Tap again to delete" : "Delete goal"}</button>}
      </div>
    </div>
  );
}
