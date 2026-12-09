"use client";

import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { loadStats } from "@/lib/referrals";

// Dashboard: new referrals and the money they've brought in this month.
export default function ReferralsWidget({ size }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    loadStats().then((r) => alive && setD(r));
    return () => { alive = false; };
  }, []);
  const head = <div className="stat-label"><Gift size={16} /> <span>Referrals</span></div>;
  if (!d) return <div className="cw">{head}<div className="stat-value">—</div></div>;
  if (d.error || !d.stats) return <div className="cw">{head}<p className="stat-sub">Referrals aren&rsquo;t switched on yet.</p></div>;
  const m = d.stats.month || {};
  return (
    <div className={`cw rfw rfw-${size}`}>
      {head}
      <div className="stat-value">{m.referrals || 0}<small className="muted"> this month</small></div>
      <p className="stat-sub">${Number(m.revenue || 0).toLocaleString("en-CA", { maximumFractionDigits: 0 })} paid by referred clients{size !== "small" && d.stats.credits.pending ? ` · ${d.stats.credits.pending} rewards pending` : ""}</p>
    </div>
  );
}
