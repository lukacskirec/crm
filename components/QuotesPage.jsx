"use client";

import SalesNudges from "@/components/SalesNudges";

import HubTabs from "@/components/HubTabs";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, FileText, Send, CheckCircle2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { money } from "@/lib/quoteMath";
import { SearchBar, FilterChips, StatusPill } from "@/components/ListTools";
import { QUOTE_FILTERS, QUOTE_VIEW, quoteView, matches } from "@/lib/clients";

function ago(ts) {
  if (!ts) return "";
  const d = Math.round((Date.now() - new Date(ts).getTime()) / 86400000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d} days ago`;
  return new Date(ts).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

export default function QuotesPage() {
  // "Quote saved." after coming back from a quote (?saved=1)
  const [flash, setFlash] = useState("");
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).get("saved")) return;
    setFlash("Quote saved.");
    window.history.replaceState(null, "", "/quotes");
    const t = setTimeout(() => setFlash(""), 5000);
    return () => clearTimeout(t);
  }, []);
  const account = useAccount();
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState("all");
  const [term, setTerm] = useState("");
  const [clients, setClients] = useState({});
  const [msg, setMsg] = useState("");
  const cloud = account && account.mode === "cloud";

  useEffect(() => {
    if (!account) return;
    if (!cloud) return setList([]);
    const cols = "id, client_name, phone, email, address, title, status, total, created_at, sent_at, approved_at, viewed_at, source, customer_id";
    supabase.from("quotes").select(`${cols}, changes_requested_at`).order("created_at", { ascending: false })
      .then(async ({ data, error }) => {
        // 031 not run yet: list without the "changes requested" tag
        if (error && /changes_requested_at/.test(error.message || "")) ({ data, error } = await supabase.from("quotes").select(cols).order("created_at", { ascending: false }));
        if (error) setMsg("Quotes aren't set up in the database yet.");
        setList(data || []);
      });
    // so searching also finds a client's company name
    supabase.from("customers").select("id, company").then(({ data }) => {
      setClients(Object.fromEntries((data || []).map((c) => [c.id, c])));
    });
  }, [account, cloud]);

  const searched = useMemo(() => (list || []).filter((q) => matches(term, q, clients[q.customer_id])), [list, term, clients]);
  const shown = useMemo(() => searched.filter((q) => filter === "all" || quoteView(q) === filter), [searched, filter]);
  const waiting = (list || []).filter((q) => q.status === "sent");
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const approved = (list || []).filter((q) => quoteView(q) === "approved" && q.approved_at && new Date(q.approved_at).getTime() >= monthStart);

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Quotes</h1>
        {canWriteWork(account) && (
          <Link href="/quotes/new" className="dash-add" data-tour="quotes-new"><Plus size={16} /> New quote</Link>
        )}
      </header>
      <SalesNudges only="quotes" />
      <HubTabs />
      {flash && <p className="auth-msg ok flash-ok" role="status"><CheckCircle2 size={16} /> {flash}<button className="icon-plain" onClick={() => setFlash("")} aria-label="Dismiss"><X size={15} /></button></p>}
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

      <SearchBar value={term} onChange={setTerm} />
      <FilterChips
        filters={QUOTE_FILTERS}
        value={filter}
        onChange={setFilter}
        count={(k) => (k === "all" ? searched.length : searched.filter((q) => quoteView(q) === k).length)}
      />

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
              const st = QUOTE_VIEW[quoteView(q)] || QUOTE_VIEW.draft;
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
                      {q.changes_requested_at && <span className="ql-chg">Changes requested</span>}
                      <StatusPill label={st.label} hue={st.hue} />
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
