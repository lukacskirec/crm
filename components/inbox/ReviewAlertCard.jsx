"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Star, ChevronRight } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { needsAttention } from "@/lib/reviews";

// Top of the Inbox: unhappy review feedback (1–3 stars or "call me") that nobody has handled yet.
export default function ReviewAlertCard({ account }) {
  const [n, setN] = useState(0);
  const ok = account && account.mode === "cloud" && isManager(account);
  useEffect(() => { if (ok) needsAttention().then(setN); }, [ok]);
  if (!ok || !n) return null;
  return (
    <Link href="/settings?s=reviews&tab=feedback" className="rv-inbox">
      <span className="rv-inbox-ico"><Star size={17} /></span>
      <span className="grow"><b>{n} review{n === 1 ? "" : "s"} need{n === 1 ? "s" : ""} your attention</b><small>Low rating or asked for a call</small></span>
      <ChevronRight size={17} />
    </Link>
  );
}
