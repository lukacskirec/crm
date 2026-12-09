"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { loadReviewStats } from "@/lib/reviews";

// Dashboard: average stars and how many went on to Google this month, plus any feedback that needs you.
export default function ReviewsWidget({ size }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    loadReviewStats().then((r) => alive && setD(r));
    return () => { alive = false; };
  }, []);
  const head = <div className="stat-label"><Star size={16} /> <span>Reviews</span></div>;
  if (!d) return <div className="cw">{head}<div className="stat-value">—</div></div>;
  if (d.error || !d.stats) return <div className="cw">{head}<p className="stat-sub">Review requests aren&rsquo;t switched on yet.</p></div>;
  const m = d.stats.month || {};
  const att = d.stats.attention || 0;
  return (
    <div className={`cw rvw rvw-${size}`}>
      {head}
      <div className="stat-value">{m.avg != null ? <>{m.avg}<small className="muted"> ★ avg</small></> : <small className="muted">No ratings yet</small>}</div>
      <p className="stat-sub">{m.google || 0} went to Google this month{size !== "small" ? ` · ${m.sent || 0} asked` : ""}</p>
      {att > 0 && <p className="stat-sub rvw-att">{att} need{att === 1 ? "s" : ""} your attention</p>}
    </div>
  );
}
