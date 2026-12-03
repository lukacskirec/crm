"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, FileText, Send, CheckCircle2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { money, QUOTE_STATUS } from "@/lib/quoteMath";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "draft", label: "Drafts" },
  { key: "sent", label: "Waiting" },
  { key: "accepted", label: "Approved" },
  { key: "declined", label: "Declined" },
];

function ago(ts) {
  if (!ts) return "";
  const d = Math.round((Date.now() - new Date(ts).getTime()) / 86400000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d} days ago`;
  return new Date(ts).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

export default function QuotesPage() {
  const account = useAccount();
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState("all");
  const [msg, setMsg] = useState("");
  const cloud = account && account.mode === "cloud";

  useEffect(() => {
    if (!account) return;
    if (!cloud) return setList([]);
    supabase
      .from("quotes")
      .select("id, client_name, address, title, status, total, created_at, sent_at, approved_at, source")
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setMsg("Quotes aren't set up in the database yet.");
        setList(data || []);
      });
  }, [account, cloud]);

  const shown = useMemo(() => (list || []).filter((q) => filter === "all" || q.status === filter), [list, filter]);
  const waiting = (list || []).filter((q) => q.status === "sent");
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const approved = (list || []).filter((q) => q.status === "accepted" && q.approved_at && new Date(q.approved_at).getTime() >= monthStart);

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Quotes</h1>
        {canWriteWork(account) && (
          <Link href="/quotes/new" className="dash-add"><Plus size={16} /> New quote</Link>
        )}
      </header>
      {msg && <p className="auth-msg">{msg}</p>}

      <div className="qstats">
        <div className="qstat blue">
          <Send size={18} />
          <b>{money(waiting.reduce((s, q) => s + Number(q.total || 0), 0))}</b>
          <span>{waiting.length} waiting on clients</span>
        </div>
        <div className="qstat green">
          <CheckCircle2 size={18} />
          <b>{money(approved.reduce((s, q) => s + Number(q.total || 0), 0))}</b>
          <span>{approved.length} approved this month</span>
        </div>
      </div>

      <div className="qfilters">
        {FILTERS.map((f) => (
          <button key={f.key} className={filter === f.key ? "on" : ""} onClick={() => setFilter(f.key)}>
            {f.label}
            <span>{f.key === "all" ? list.length : list.filter((q) => q.status === f.key).length}</span>
          </button>
        ))}
      </div>

      <section className="panel">
        {list.length === 0 ? (
          <div className="empty-state">
            <div className="qempty-icon"><FileText size={28} /></div>
            <b>No quotes yet</b>
            <p className="muted small">Make one here, or tap a sold pin on the map and hit &ldquo;Make a quote&rdquo;.</p>
            <Link href="/quotes/new" className="primary" style={{ display: "grid", placeItems: "center", textDecoration: "none", color: "#fff" }}>New quote</Link>
          </div>
        ) : (
          <ul className="qlist">
            {shown.map((q, i) => {
              const st = QUOTE_STATUS[q.status] || QUOTE_STATUS.draft;
              return (
                <li key={q.id} style={{ animationDelay: `${i * 35}ms` }}>
                  <Link href={`/quotes/${q.id}`}>
                    <div className="avatar">{(q.client_name || "?").slice(0, 1).toUpperCase()}</div>
                    <div className="grow">
                      <b>{q.client_name || "No name"}</b>
                      <span className="muted small">
                        {q.source === "door" && <span className="qdoor">Door</span>}
                        {q.title || q.address || "Quote"} · {ago(q.sent_at || q.created_at)}
                      </span>
                    </div>
                    <div className="qright">
                      <b>{money(q.total)}</b>
                      <span className="qpill" style={{ "--h": st.hue }}>{st.label}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted small" style={{ padding: 12 }}>Nothing here.</li>}
          </ul>
        )}
      </section>
    </div>
  );
}
