"use client";

import HubTabs from "@/components/HubTabs";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Receipt, AlertTriangle, Wallet, CheckCircle2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount } from "@/components/AppShell";
import { SearchBar, FilterChips, StatusPill } from "@/components/ListTools";
import { INVOICE_FILTERS, INVOICE_VIEW, invoiceView, invoiceBalance, invoiceNumber, matches, canManageMoney } from "@/lib/clients";
import { money } from "@/lib/quoteMath";
import { qbLinks } from "@/lib/accounting";

function dueText(inv) {
  if (!inv.due_date) return "";
  const [y, m, d] = inv.due_date.split("-").map(Number);
  const due = new Date(y, m - 1, d);
  const days = Math.round((due - new Date(new Date().toDateString())) / 86400000);
  const label = due.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} late (due ${label})`;
  if (days === 0) return "Due today";
  return `Due ${label}`;
}

export default function InvoicesPage() {
  // "Saved" / "Sent" after coming back from an invoice (?saved=1 | ?saved=sent)
  const [flash, setFlash] = useState("");
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("saved");
    if (!v) return;
    setFlash(v === "sent" ? "Invoice sent." : "Invoice saved.");
    window.history.replaceState(null, "", "/invoices");
    const t = setTimeout(() => setFlash(""), 5000);
    return () => clearTimeout(t);
  }, []);
  const account = useAccount();
  const [list, setList] = useState(null);
  const [clients, setClients] = useState({});
  const [filter, setFilter] = useState("all");
  const [term, setTerm] = useState("");
  const [msg, setMsg] = useState("");
  const [inQb, setInQb] = useState(new Set()); // invoices already in QuickBooks
  const cloud = account && account.mode === "cloud";
  const allowed = canManageMoney(account);

  useEffect(() => {
    if (!account) return;
    if (!cloud || !allowed) return setList([]);
    Promise.all([
      supabase.from("invoices").select("*").neq("status", "void").order("created_at", { ascending: false }),
      supabase.from("customers").select("id, name, phone, email, address, company"),
    ]).then(([inv, c]) => {
      if (inv.error) setMsg("Invoices aren't set up in the database yet. Run the SQL files in supabase/.");
      setList(inv.data || []);
      setClients(Object.fromEntries((c.data || []).map((x) => [x.id, x])));
      qbLinks("invoice", (inv.data || []).map((x) => x.id)).then(setInQb);
    });
  }, [account, cloud, allowed]);

  const searched = useMemo(() => (list || []).filter((inv) => matches(term, inv, clients[inv.customer_id])), [list, term, clients]);
  const shown = useMemo(() => searched.filter((inv) => filter === "all" || invoiceView(inv) === filter), [searched, filter]);

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><header className="page-top"><h1>Invoices</h1></header><p className="auth-msg">Sign in to make invoices.</p></div>;
  if (!allowed) return <div className="page"><header className="page-top"><h1>Invoices</h1></header><section className="panel"><p className="muted">Only owners and managers can see invoices.</p></section></div>;

  const open = list.filter((inv) => ["sent", "partially_paid", "overdue"].includes(invoiceView(inv)));
  const late = list.filter((inv) => invoiceView(inv) === "overdue");

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Invoices</h1>
        <Link href="/invoices/new" className="dash-add"><Plus size={16} /> New invoice</Link>
      </header>
      <HubTabs />
      {flash && <p className="auth-msg ok flash-ok" role="status"><CheckCircle2 size={16} /> {flash}<button className="icon-plain" onClick={() => setFlash("")} aria-label="Dismiss"><X size={15} /></button></p>}
      {msg && <p className="auth-msg">{msg}</p>}

      <div className="qstats">
        <div className="qstat blue">
          <Wallet size={18} />
          <b>{money(open.reduce((s, inv) => s + invoiceBalance(inv), 0))}</b>
          <span>{open.length} waiting to be paid</span>
        </div>
        <div className={`qstat ${late.length ? "red" : "green"}`}>
          <AlertTriangle size={18} />
          <b>{money(late.reduce((s, inv) => s + invoiceBalance(inv), 0))}</b>
          <span>{late.length} overdue</span>
        </div>
      </div>

      <SearchBar value={term} onChange={setTerm} />
      <FilterChips
        filters={INVOICE_FILTERS}
        value={filter}
        onChange={setFilter}
        count={(k) => (k === "all" ? searched.length : searched.filter((inv) => invoiceView(inv) === k).length)}
      />

      <section className="panel">
        {list.length === 0 ? (
          <div className="empty-state">
            <div className="qempty-icon"><Receipt size={28} /></div>
            <b>No invoices yet</b>
            <p className="muted small">Make one here, or tap &ldquo;Create invoice&rdquo; on a completed job.</p>
            <Link href="/invoices/new" className="primary" style={{ display: "grid", placeItems: "center", textDecoration: "none", color: "#fff" }}>New invoice</Link>
          </div>
        ) : (
          <ul className="qlist">
            {shown.map((inv, i) => {
              const view = invoiceView(inv);
              const st = INVOICE_VIEW[view];
              const bal = invoiceBalance(inv);
              return (
                <li key={inv.id} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                  <Link href={`/invoices/${inv.id}`}>
                    <div className="avatar">{(inv.client_name || "?").slice(0, 1).toUpperCase()}</div>
                    <div className="grow">
                      <b>{inv.client_name || "No name"}</b>
                      <span className="muted small">
                        {invoiceNumber(inv)}
                        {inQb.has(inv.id) && <span className="qb-badge" title="In QuickBooks"> QB ✓</span>}
                        {view !== "draft" && view !== "paid" && inv.due_date ? ` · ${dueText(inv)}` : ""}
                        {view === "partially_paid" ? ` · ${money(inv.amount_paid)} paid` : ""}
                      </span>
                    </div>
                    <div className="qright">
                      <b>{view === "paid" || view === "draft" ? money(inv.total) : money(bal)}</b>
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
