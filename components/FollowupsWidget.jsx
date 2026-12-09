"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { loadComing, loadSentToday, recovered } from "@/lib/followups";
import { money } from "@/lib/quoteMath";

// Dashboard: what's going out today, what's waiting for you, and money recovered by invoice reminders this month.
export default function FollowupsWidget({ size }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadComing(1), loadSentToday(), recovered()]).then(([c, sent, rec]) => {
      if (!alive) return;
      const end = new Date(); end.setHours(23, 59, 59, 999);
      setD({ error: c.error, today: c.list.filter((f) => f.status === "planned" && new Date(f.due_at) <= end).length,
        waiting: c.list.filter((f) => f.status !== "planned").length, sent, rec });
    });
    return () => { alive = false; };
  }, []);
  const head = <div className="stat-label"><BellRing size={16} /> <span>Follow-ups</span></div>;
  if (!d) return <div className="cw">{head}<div className="stat-value">—</div></div>;
  if (d.error) return <div className="cw">{head}<p className="stat-sub">Follow-ups aren&rsquo;t switched on yet.</p></div>;
  return (
    <div className={`cw fw fw-${size}`}>
      {head}
      <div className="stat-value">{d.today + d.sent}<small className="muted"> today</small></div>
      <p className="stat-sub">{d.sent} sent{d.today ? ` · ${d.today} still to go` : ""}{d.waiting ? ` · ${d.waiting} waiting for you` : ""}</p>
      {size !== "small" && d.rec !== null && <p className="stat-sub fw-rec">{money(d.rec)} paid after a reminder this month</p>}
    </div>
  );
}
