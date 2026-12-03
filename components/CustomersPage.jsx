"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, X, Building2, ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert } from "@/lib/localdb";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { SearchBar } from "@/components/ListTools";
import { matches, invoiceBalance, ACTIVE_JOB, canSeePrices } from "@/lib/clients";
import { money } from "@/lib/quoteMath";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export default function CustomersPage() {
  const account = useAccount();
  const [list, setList] = useState(null);
  const [extra, setExtra] = useState({ props: [], quotes: [], jobs: [], invoices: [] });
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");

  const cloud = account && account.mode === "cloud";
  const canWrite = canWriteWork(account);
  const prices = canSeePrices(account);

  async function load() {
    if (!cloud) {
      setList(localList("customers").sort((a, b) => a.name.localeCompare(b.name)));
      setExtra({ props: localList("properties"), quotes: [], jobs: localList("jobs"), invoices: [] });
      return;
    }
    const [c, p, qu, j, inv] = await Promise.all([
      supabase.from("customers").select("*").order("name"),
      supabase.from("properties").select("customer_id, address"),
      supabase.from("quotes").select("customer_id, status"),
      supabase.from("jobs").select("customer_id, status"),
      supabase.from("invoices").select("customer_id, status, total, amount_paid"),
    ]);
    if (c.error) setMsg("Clients aren't set up in the database yet. Run the SQL files in supabase/.");
    setList(c.data || []);
    setExtra({ props: p.data || [], quotes: qu.data || [], jobs: j.data || [], invoices: inv.data || [] });
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  // "2 quotes · 1 job · $450 owed" for each client
  const summary = useMemo(() => {
    const by = {};
    const get = (id) => (by[id] = by[id] || { quotes: 0, jobs: 0, owed: 0, props: [] });
    for (const x of extra.props) if (x.customer_id) get(x.customer_id).props.push(x);
    for (const x of extra.quotes) if (x.customer_id && (x.status === "draft" || x.status === "sent")) get(x.customer_id).quotes++;
    for (const x of extra.jobs) if (x.customer_id && ACTIVE_JOB.includes(x.status)) get(x.customer_id).jobs++;
    for (const x of extra.invoices) {
      if (x.customer_id && ["sent", "partially_paid", "overdue"].includes(x.status)) get(x.customer_id).owed += invoiceBalance(x);
    }
    return by;
  }, [extra]);

  const shown = useMemo(
    () => (list || []).filter((c) => matches(q, c, ...((summary[c.id] && summary[c.id].props) || []))),
    [list, q, summary]
  );

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;

  async function add(form) {
    if (!cloud) {
      localInsert("customers", form);
    } else {
      let { error } = await supabase.from("customers").insert({ ...form, company_id: account.company.id, created_by: account.user.id });
      if (error && /company/.test(error.message || "")) {
        // 011_clients.sql not run yet: save without the company name
        const { company, ...rest } = form;
        ({ error } = await supabase.from("customers").insert({ ...rest, company_id: account.company.id, created_by: account.user.id }));
      }
      if (error) return error.message;
    }
    setAdding(false);
    await load();
    return null;
  }

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Clients</h1>
        {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={16} /> Add</button>}
      </header>
      {msg && <p className="auth-msg">{msg}</p>}

      <SearchBar value={q} onChange={setQ} />

      <section className="panel">
        <p className="muted small">{list.length === 0 ? "" : `${shown.length} of ${plural(list.length, "client")}`}</p>
        {list.length === 0 ? (
          <div className="empty-state">
            <b>No clients yet</b>
            <p className="muted small">Add your first client, or they&rsquo;ll be added automatically when you make a quote.</p>
            {canWrite && <button className="primary" onClick={() => setAdding(true)}>Add client</button>}
          </div>
        ) : (
          <ul className="clist">
            {shown.map((c, i) => {
              const s = summary[c.id] || { quotes: 0, jobs: 0, owed: 0, props: [] };
              const bits = [];
              if (s.quotes) bits.push(plural(s.quotes, "quote"));
              if (s.jobs) bits.push(plural(s.jobs, "job"));
              if (prices && s.owed > 0) bits.push(`${money(s.owed)} owed`);
              return (
                <li key={c.id} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                  <Link href={`/customers/${c.id}`}>
                    <div className="avatar">{(c.name || "?").slice(0, 1).toUpperCase()}</div>
                    <div className="grow">
                      <b>{c.name}</b>
                      {c.company && <span className="ccompany"><Building2 size={12} /> {c.company}</span>}
                      <span className="muted small">{[c.phone, c.address || (s.props[0] && s.props[0].address)].filter(Boolean).join(" · ") || "No details yet"}</span>
                      {bits.length > 0 && <span className={`csum ${s.owed > 0 && prices ? "owed" : ""}`}>{bits.join(" · ")}</span>}
                    </div>
                    <ChevronRight size={18} className="muted" />
                  </Link>
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted" style={{ padding: 12 }}>No clients match &ldquo;{q}&rdquo;.</li>}
          </ul>
        )}
      </section>

      {adding && <ClientForm title="Add client" onClose={() => setAdding(false)} onSave={add} />}
    </div>
  );
}

export function ClientForm({ title, initial, onClose, onSave }) {
  const [f, setF] = useState({
    name: "", company: "", phone: "", email: "", address: "", notes: "",
    ...(initial || {}),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const { name, company, phone, email, address, notes } = f;
    const problem = await onSave({ name: name.trim(), company: (company || "").trim(), phone, email, address, notes });
    if (problem) {
      setErr(problem);
      setBusy(false);
    }
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label={title}>
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{title}</h2>
        <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} required autoFocus /></label>
        <label className="field"><span>Company (optional)</span><input value={f.company || ""} onChange={set("company")} /></label>
        <div className="form-2">
          <label className="field"><span>Phone</span><input type="tel" value={f.phone || ""} onChange={set("phone")} /></label>
          <label className="field"><span>Email</span><input type="email" value={f.email || ""} onChange={set("email")} /></label>
        </div>
        <label className="field"><span>Billing address</span><input value={f.address || ""} onChange={set("address")} /></label>
        <label className="field"><span>Notes</span><textarea rows={3} value={f.notes || ""} onChange={set("notes")} /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy || !f.name.trim()}>{busy ? <Loader2 size={20} className="spin" /> : "Save client"}</button>
      </form>
    </div>
  );
}
