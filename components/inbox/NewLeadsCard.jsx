"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Columns3, ChevronRight } from "lucide-react";
import { canWriteWork } from "@/components/AppShell";
import { newLeadsToday } from "@/lib/pipeline";

// Top of the Inbox: leads that came in during the last day.
export default function NewLeadsCard({ account }) {
  const [n, setN] = useState(0);
  const ok = account && account.mode === "cloud" && canWriteWork(account);
  useEffect(() => { if (ok) newLeadsToday().then(setN); }, [ok]);
  if (!ok || !n) return null;
  return (
    <Link href="/pipeline" className="rv-inbox pl-inbox">
      <span className="rv-inbox-ico"><Columns3 size={17} /></span>
      <span className="grow"><b>{n} new lead{n === 1 ? "" : "s"} today</b><small>Website, ads and bookings, on the pipeline</small></span>
      <ChevronRight size={17} />
    </Link>
  );
}
