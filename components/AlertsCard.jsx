"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCircle2, XCircle, X, MessageSquareWarning } from "lucide-react";
import { useAccount } from "@/components/AppShell";
import { loadAlerts, markAlertsRead } from "@/lib/signing";
import { ALERTS_EVENT } from "@/components/AlertsBell";

const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
};

// Today: "Jane Smith approved $23,617.00" — tap to open the quote.
export default function AlertsCard() {
  const account = useAccount();
  const router = useRouter();
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    const load = () => loadAlerts().then((r) => setRows(r.rows));
    load();
    window.addEventListener(ALERTS_EVENT, load); // read from the bell → gone here too
    return () => window.removeEventListener(ALERTS_EVENT, load);
  }, [account]);
  if (!rows.length) return null;
  const open = async (a) => { await markAlertsRead([a.id]); window.dispatchEvent(new Event(ALERTS_EVENT)); router.push(a.link || "/quotes"); };
  return (
    <section className="panel al" data-tour="alerts">
      <div className="sec-head"><h2 className="card-label"><Bell size={15} style={{ verticalAlign: -2, marginRight: 4 }} />New for you</h2>
        <button className="qb-mini" onClick={async () => { await markAlertsRead(rows.map((r) => r.id)); setRows([]); window.dispatchEvent(new Event(ALERTS_EVENT)); }}><X size={13} /> Clear</button></div>
      <ul className="al-list">
        {rows.map((a) => (
          <li key={a.id}>
            <button onClick={() => open(a)} className={a.kind === "quote_declined" ? "no" : ""}>
              {a.kind === "quote_declined" ? <XCircle size={18} /> : a.kind === "quote_changes" ? <MessageSquareWarning size={18} className="chg" /> : <CheckCircle2 size={18} />}
              <span className="grow"><b>{a.title}</b><small>{a.body} · {ago(a.created_at)}</small></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
