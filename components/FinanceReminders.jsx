"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ReceiptText, Lock, TrendingDown, Check } from "lucide-react";
import { useAccount } from "@/components/AppShell";
import { loadReminders, autoFinalize } from "@/lib/finances";
import { moneyIn } from "@/lib/quoteMath";

const jobLabel = (j) => `${j.customer_name || "Job"}${j.service ? ` · ${j.service}` : ""}`;

// In-app reminders for owners and managers: expenses to review, missing receipts, completed jobs to finalize.
export default function FinanceReminders({ onLoad }) {
  const account = useAccount();
  const [rem, setRem] = useState(null);
  const [auto, setAuto] = useState(0);
  useEffect(() => {
    (async () => {
      // auto-finalize (if switched on) once per visit, before counting what's left to finalize
      let n = 0;
      try {
        if (account && !sessionStorage.getItem("autoFinalized")) { sessionStorage.setItem("autoFinalized", "1"); n = await autoFinalize(account); }
      } catch { /* storage blocked: skip */ }
      setAuto(n);
      const r = await loadReminders();
      setRem(r);
      if (onLoad) onLoad(r);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const over = (rem && rem.overBudget) || [];
  if (!rem || !(auto > 0 || rem.pending > 0 || rem.missingReceipts > 0 || rem.unfinalized.length > 0 || over.length > 0)) return null;
  return (
    <div className="fin-rem">
      {auto > 0 && <div className="fin-rem-item ok"><Check size={16} /><span><b>Finalized {auto} completed job{auto === 1 ? "" : "s"} automatically</b></span></div>}
      {over.length > 0 && (
        <div className="fin-rem-item col bad"><span><TrendingDown size={16} /> <b>{over.length} job{over.length === 1 ? "" : "s"} over budget</b></span>
          <span className="fin-rem-jobs">{over.slice(0, 4).map((j) => <Link key={j.id} href={`/jobs/${j.id}#profit`}>{jobLabel(j)} · +{moneyIn(j.actual - j.estimate, "CAD")}</Link>)}{over.length > 4 && <small className="muted">+{over.length - 4} more</small>}</span>
        </div>
      )}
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
