"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { qbCall } from "@/lib/accounting";

// Finishes "Connect to QuickBooks": hands the one-time code to the quickbooks function, then back to Settings.
export default function QuickBooksReturn() {
  const params = useSearchParams();
  const router = useRouter();
  const [err, setErr] = useState("");
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const code = params.get("code"), state = params.get("state"), realmId = params.get("realmId");
    if (params.get("error")) { setErr(params.get("error") === "access_denied" ? "QuickBooks wasn't connected (you chose not to allow it)." : "QuickBooks didn't connect. Try again."); return; }
    if (!code || !state || !realmId) { setErr("This page is for finishing the QuickBooks connection. Start from Settings → Accounting."); return; }
    qbCall("callback", { code, state, realmId }).then((r) => {
      if (r.error) setErr(r.error);
      else router.replace(`/settings?s=accounting&qb=connected&name=${encodeURIComponent(r.company_name || "")}`);
    });
  }, [params, router]);
  return (
    <div className="page">
      <section className="panel" style={{ textAlign: "center" }}>
        {err ? (
          <>
            <h2>QuickBooks</h2>
            <p className="auth-msg">{err}</p>
            <a className="primary slim" href="/settings?s=accounting">Back to Accounting</a>
          </>
        ) : (
          <><Loader2 className="spin" /><p className="muted">Connecting QuickBooks…</p></>
        )}
      </section>
    </div>
  );
}
