"use client";

import { useEffect, useState } from "react";
import { Columns3 } from "lucide-react";
import { loadBoard, cold } from "@/lib/pipeline";

// Dashboard: new leads today, $ in Quoted, win rate this month, going cold.
export default function PipelineWidget({ size }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    loadBoard().then((r) => alive && setD(r));
    return () => { alive = false; };
  }, []);
  const head = <div className="stat-label"><Columns3 size={16} /> <span>Pipeline</span></div>;
  if (!d) return <div className="cw">{head}<div className="stat-value">—</div></div>;
  if (d.error) return <div className="cw">{head}<p className="stat-sub">Not set up yet.</p></div>;
  const day = Date.now() - 86400000;
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const fresh = d.list.filter((o) => o.stage === "new" && new Date(o.created_at).getTime() > day).length;
  const quoted = d.list.filter((o) => o.stage === "quoted").reduce((a, o) => a + Number(o.amount || 0), 0);
  const won = d.list.filter((o) => o.stage === "won" && o.won_at && new Date(o.won_at) >= month).length;
  const lost = d.list.filter((o) => o.stage === "lost" && o.lost_at && new Date(o.lost_at) >= month).length;
  const coldN = d.list.filter((o) => cold(o)).length;
  return (
    <div className={`cw plw plw-${size}`}>
      {head}
      <div className="stat-value">${quoted.toLocaleString("en-CA", { maximumFractionDigits: 0 })}<small className="muted"> quoted</small></div>
      <p className="stat-sub">{fresh} new today{won + lost ? ` · ${Math.round((won / (won + lost)) * 100)}% won this month` : ""}</p>
      {coldN > 0 && <p className="stat-sub plw-cold">{coldN} going cold</p>}
    </div>
  );
}
