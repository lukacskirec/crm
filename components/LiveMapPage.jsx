"use client";

import { Loader2 } from "lucide-react";
import { useAccount, isManager } from "@/components/AppShell";
import LiveMap from "@/components/LiveMap";

export default function LiveMapPage() {
  const account = useAccount();
  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!isManager(account)) {
    return (
      <div className="page">
        <header className="page-top"><h1>Live map</h1></header>
        <section className="panel">
          <p className="muted">Only owners and managers can see where the crew is.</p>
        </section>
      </div>
    );
  }
  return (
    <div className="lm-page">
      <LiveMap account={account} />
    </div>
  );
}
