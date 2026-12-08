"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Users, ChevronRight } from "lucide-react";
import { hm } from "@/lib/payrollMath";
import { useTeamClock } from "@/components/whos/useTeamClock";
import { WhoSheet } from "@/components/whos/WhoPanels";

const time = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

// Owners/managers: who's on the clock right now (database update 039). Tap to open the full live list.
// `compact` = the dashboard card (people working or on break); otherwise the Today page's team list.
// `fallback` shows until 039 is run.
export default function WhosWorking({ account, compact = false, fallback = null }) {
  const data = useTeamClock(account);
  const [sheet, setSheet] = useState(null); // { who } when open

  if (data.loading) return compact ? null : <section className="panel"><Loader2 className="spin" /></section>;
  if (!data.ready) return fallback;

  const on = data.rows.filter((x) => x.st.state !== "out");
  const shown = compact ? on : data.rows;
  const openSheet = (who = null) => setSheet({ who });

  return (
    <>
      <section className={`panel ww${compact ? " compact tappable" : ""}`} onClick={compact ? () => openSheet() : undefined}
        role={compact ? "button" : undefined} tabIndex={compact ? 0 : undefined} aria-label={compact ? `Who's working: ${data.working} working, ${data.onBreak} on break. Open the list` : undefined}
        onKeyDown={compact ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSheet(); } } : undefined}>
        <div className="ww-head">
          <Users size={18} />
          <b className="grow">{compact ? "Who’s working" : `Your team · ${data.working} working`}</b>
          {compact && <span className="ww-count">{data.working} on the clock</span>}
          {compact ? <ChevronRight size={18} className="muted" /> : <Link className="ghost-sm" href="/team/timesheets">Timesheets</Link>}
        </div>
        {compact && !on.length && <p className="muted small ww-none">Nobody is clocked in right now. Tap to see the team.</p>}
        {!compact && data.rows.length <= 1 && <p className="muted small">No one else on the team yet. Invite people from Team &amp; invites.</p>}
        {shown.length > 0 && (
          <ul className="ww-list">
            {shown.map((x) => (
              <li key={`${x.p.id}-${x.st.state}`} className={`ww-row st-${x.st.state}`} onClick={compact ? undefined : () => openSheet(x.p.id)} role={compact ? undefined : "button"} tabIndex={compact ? undefined : 0}
                onKeyDown={compact ? undefined : (e) => { if (e.key === "Enter") openSheet(x.p.id); }}>
                <span className={`tc-dot ${x.st.state}`} aria-hidden />
                <span className="grow ww-main">
                  <b>{x.p.full_name || "No name"}</b>
                  <span className="muted small">
                    {x.st.state === "in" && <>{x.job ? [x.job.customer_name, x.job.service].filter(Boolean).join(" · ") : "Not on a job"} · since {time(x.st.shiftStart)}</>}
                    {x.st.state === "break" && <>On break · {hm(Date.now() - new Date(x.st.open.started_at).getTime())}</>}
                    {x.st.state === "out" && (x.workMs > 0 && x.last ? `Clocked out ${time(x.last.ended_at)} · ${hm(x.workMs)} today` : "Not clocked in today")}
                  </span>
                </span>
                <span className="ww-time">{x.st.state === "out" ? "" : hm(x.st.workedMs)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {sheet && <WhoSheet data={data} startWith={sheet.who} onClose={() => setSheet(null)} account={account} />}
    </>
  );
}
