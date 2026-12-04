"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ReceiptText, Lock } from "lucide-react";
import { loadReminders } from "@/lib/finances";

const jobLabel = (j) => `${j.customer_name || "Job"}${j.service ? ` · ${j.service}` : ""}`;

// In-app reminders for owners and managers: expenses to review, missing receipts, completed jobs to finalize.
export default function FinanceReminders({ onLoad }) {
  const [rem, setRem] = useState(null);
  useEffect(() => { loadReminders().then((r) => { setRem(r); if (onLoad) onLoad(r); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rem || !(rem.pending > 0 || rem.missingReceipts > 0 || rem.unfinalized.length > 0)) return null;
  return (
    <div className="fin-rem">
      {rem.pending > 0 && <Link href="/expenses" className="fin-rem-item"><AlertTriangle size={16} /><span><b>{rem.pending} expense{rem.pending === 1 ? "" : "s"} to review</b>{rem.oldestDays > 1 ? ` · oldest ${rem.oldestDays} days` : ""}</span></Link>}
      {rem.missingReceipts > 0 && <Link href="/expenses?tab=noreceipt" className="fin-rem-item"><ReceiptText size={16} /><span><b>{rem.missingReceipts} expense{rem.missingReceipts === 1 ? "" : "s"} missing a receipt</b> · last 90 days</span></Link>}
      {rem.unfinalized.length > 0 && (
        <div className="fin-rem-item col"><span><Lock size={16} /> <b>{rem.unfinalized.length} completed job{rem.unfinalized.length === 1 ? "" : "s"} to finalize profit</b></span>
          <span className="fin-rem-jobs">{rem.unfinalized.slice(0, 4).map((j) => <Link key={j.id} href={`/jobs/${j.id}#profit`}>{jobLabel(j)}</Link>)}{rem.unfinalized.length > 4 && <Link href="/finances">+{rem.unfinalized.length - 4} more</Link>}</span>
        </div>
      )}
    </div>
  );
}
