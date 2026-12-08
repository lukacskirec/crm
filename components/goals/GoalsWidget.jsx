"use client";

import { useEffect, useState } from "react";
import { Target, Trophy } from "lucide-react";
import { loadBoard, pendingEntries, rewardText, fmtCount, daysLeft } from "@/lib/goals";

// Dashboard: "Goals" (your closest goal) and "Team goals" (who's close, approvals waiting). Taps open the pages.
export default function GoalsWidget({ team, size, account }) {
  const [data, setData] = useState(null);
  const me = account && account.user ? account.user.id : null;
  useEffect(() => {
    let alive = true;
    Promise.all([loadBoard(), team ? pendingEntries() : Promise.resolve([])]).then(([b, p]) => { if (alive) setData({ goals: b.goals || [], error: b.error, pending: p.length }); });
    return () => { alive = false; };
  }, [team]);

  const head = <div className="stat-label">{team ? <Trophy size={16} /> : <Target size={16} />} <span>{team ? "Team goals" : "Goals"}</span></div>;
  if (!data) return <div className="gw">{head}<div className="stat-value">—</div></div>;
  if (data.error) return <div className="gw">{head}<p className="stat-sub">Goals aren&rsquo;t switched on yet.</p></div>;

  if (!team) {
    const rows = data.goals.filter((g) => g.active).map((g) => ({ g, p: (g.people || []).find((x) => x.user_id === me) || { count: 0 } }))
      .sort((a, b) => (b.p.count / b.g.target) - (a.p.count / a.g.target));
    const top = rows.find((r) => !r.p.earned) || rows[0];
    if (!top) return <div className="gw">{head}<p className="stat-sub gw-empty">No goals set for you yet.</p></div>;
    const pct = Math.min(100, Math.round((top.p.count / top.g.target) * 100));
    return (
      <div className={`gw gw-${size}`}>
        {head}
        <b className="gw-name">{top.g.name}</b>
        <div className="gw-num"><b>{fmtCount(top.g, top.p.count)}</b><span>/ {fmtCount(top.g, top.g.target)}</span></div>
        <span className="goal-bar"><i style={{ width: `${pct}%` }} className={top.p.earned ? "done" : ""} /></span>
        <span className="stat-sub">{top.p.earned ? "Reached! 🎉" : `${rewardText(top.g) || "Keep going"} · ${daysLeft(top.g.to)}d left`}</span>
      </div>
    );
  }

  // team: people closest to a target (not yet reached)
  const close = data.goals.filter((g) => g.active).flatMap((g) => (g.people || []).map((p) => ({ g, p, pct: p.count / g.target })))
    .filter((x) => !x.p.earned && x.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, size === "small" ? 1 : size === "large" || size === "tall" ? 4 : 2);
  const reached = data.goals.reduce((t, g) => t + (g.people || []).filter((p) => p.earned).length, 0);
  return (
    <div className={`gw gw-${size}`}>
      {head}
      {data.goals.length === 0 ? <p className="stat-sub gw-empty">No goals yet. Tap to set some.</p> : (
        <>
          <span className="stat-sub">{reached} reached this period{data.pending ? ` · ${data.pending} to approve` : ""}</span>
          <ul className="gw-list">
            {close.map(({ g, p }) => (
              <li key={g.id + p.user_id}><span className="gw-who">{(p.name || "").split(" ")[0]}</span><span className="goal-bar"><i style={{ width: `${Math.min(100, Math.round((p.count / g.target) * 100))}%` }} /></span><span className="gw-c">{fmtCount(g, p.count)}/{fmtCount(g, g.target)}</span></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
