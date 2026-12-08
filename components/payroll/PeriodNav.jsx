"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { periodLabel, prevPeriod, nextPeriod, periodFor } from "@/lib/payrollMath";
import { todayISO } from "@/lib/dashboard";

// ‹ Nov 30 – Dec 13, 2026 ›  (can't go past the current period)
export default function PeriodNav({ period, settings, onChange }) {
  const current = periodFor(todayISO(), settings);
  const isCurrent = period.start === current.start;
  return (
    <div className="pr-nav">
      <button className="icon-plain" onClick={() => onChange(prevPeriod(period, settings))} aria-label="Previous pay period"><ChevronLeft size={22} /></button>
      <div className="grow">
        <b>{periodLabel(period)}</b>
        <span className="muted small">{isCurrent ? "This pay period" : period.start > current.start ? "Upcoming" : "Past pay period"}</span>
      </div>
      <button className="icon-plain" disabled={isCurrent} onClick={() => onChange(nextPeriod(period, settings))} aria-label="Next pay period"><ChevronRight size={22} /></button>
    </div>
  );
}
