"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, ShieldCheck, Search, Users, Building2, TrendingUp, Activity, ExternalLink, RefreshCw, Code2, Crown, Mail } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount } from "@/components/AppShell";
import { PLANS } from "@/lib/plans";
import { SERVICE_BY_KEY } from "@/lib/services";

const DAY = 864e5;
function ago(ts) {
  if (!ts) return "Never";
  const d = Date.now() - new Date(ts).getTime();
  if (d < 60e3) return "Just now";
  if (d < 3600e3) return `${Math.round(d / 60e3)} min ago`;
  if (d < DAY) return `${Math.round(d / 3600e3)} h ago`;
  if (d < 30 * DAY) return `${Math.round(d / DAY)} d ago`;
  return new Date(ts).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}
const activity = (ts) => {
  if (!ts) return "cold";
  const d = Date.now() - new Date(ts).getTime();
  return d < 2 * DAY ? "hot" : d < 7 * DAY ? "warm" : "cold";
};

export default function AdminPage() {
  const account = useAccount();
  const [allowed, setAllowed] = useState(null);
  const [data, setData] = useState(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("new");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  async function load() {
    setErr("");
    const { data: d, error } = await supabase.rpc("admin_overview");
    if (error) setErr(/admin_overview|schema cache/.test(error.message) ? "The admin panel needs its database update (048)." : error.message);
    else setData(d);
  }

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    supabase.rpc("is_platform_admin").then(({ data: ok }) => {
      setAllowed(!!ok);
      if (ok) load();
    });
  }, [account]);

  const companies = (data && data.companies) || [];
  const stats = useMemo(() => {
    const now = Date.now();
    const real = companies.filter((c) => !c.is_founder);
    return {
      total: real.length,
      week: real.filter((c) => now - new Date(c.created_at) < 7 * DAY).length,
      month: real.filter((c) => now - new Date(c.created_at) < 30 * DAY).length,
      active: real.filter((c) => c.last_active && now - new Date(c.last_active) < 7 * DAY).length,
      plans: PLANS.map((p) => [p.label, real.filter((c) => c.plan === p.key && !c.dev_mode).length]),
      clients: real.reduce((s, c) => s + Number(c.clients || 0), 0),
      bookings: real.reduce((s, c) => s + Number(c.online_bookings || 0), 0),
    };
  }, [companies]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = companies.filter((c) => !term || [c.name, c.owner_name, c.owner_email, c.booking_slug].some((v) => (v || "").toLowerCase().includes(term)));
    if (filter === "active") list = list.filter((c) => activity(c.last_active) !== "cold");
    if (filter === "inactive") list = list.filter((c) => activity(c.last_active) === "cold");
    if (filter === "paid") list = list.filter((c) => c.plan !== "starter" && !c.dev_mode);
    if (filter === "founders") list = list.filter((c) => c.is_founder || c.dev_mode);
    const by = { new: (a, b) => new Date(b.created_at) - new Date(a.created_at), active: (a, b) => new Date(b.last_active || 0) - new Date(a.last_active || 0), clients: (a, b) => b.clients - a.clients, name: (a, b) => a.name.localeCompare(b.name) };
    return [...list].sort(by[sort]);
  }, [companies, q, filter, sort]);

  async function setCompany(c, patch) {
    setBusy(c.id);
    const next = { plan: c.plan, dev: c.dev_mode, ...patch };
    const { error } = await supabase.rpc("admin_set_company", { p_company: c.id, p_plan: next.plan, p_dev: next.dev });
    if (error) setErr(error.message);
    else setData((d) => ({ ...d, companies: d.companies.map((x) => (x.id === c.id ? { ...x, plan: next.plan, dev_mode: next.dev } : x)) }));
    setBusy("");
  }

  if (!account || allowed === null) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!allowed) {
    return (
      <div className="page">
        <section className="panel empty-state" style={{ marginTop: 40 }}>
          <ShieldCheck size={32} />
          <b>This page is for the Crewly team</b>
          <p className="muted small">You don&rsquo;t have access.</p>
          <Link href="/dashboard" className="primary">Back to dashboard</Link>
        </section>
      </div>
    );
  }

  return (
    <div className="page adm">
      <header className="page-top">
        <h1 className="grow"><ShieldCheck size={26} className="adm-shield" /> Crewly admin</h1>
        <button className="icon-btn" onClick={() => { setData(null); load(); }} aria-label="Refresh"><RefreshCw size={17} /></button>
      </header>
      <p className="muted small adm-sub">Only you and Brock can see this. Founder accounts aren&rsquo;t counted in the totals.</p>
      {err && <p className="auth-msg">{err}</p>}

      {!data ? <div className="auth"><Loader2 className="spin" /></div> : (
        <>
          <div className="adm-stats">
            <div className="adm-stat a1"><Building2 size={18} /><b>{stats.total}</b><span>businesses</span></div>
            <div className="adm-stat a2"><TrendingUp size={18} /><b>{stats.week}</b><span>new this week</span><em>{stats.month} this month</em></div>
            <div className="adm-stat a3"><Activity size={18} /><b>{stats.active}</b><span>active this week</span></div>
            <div className="adm-stat a4"><Users size={18} /><b>{stats.clients.toLocaleString()}</b><span>clients in Crewly</span><em>{stats.bookings} online bookings</em></div>
          </div>
          <div className="adm-plans">
            {stats.plans.map(([label, n]) => <span key={label}><b>{n}</b> {label}</span>)}
          </div>

          <label className="search-box adm-search">
            <Search size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search business, owner, email or link" />
          </label>
          <div className="adm-tools">
            <div className="segx">
              {[["all", "All"], ["active", "Active"], ["inactive", "Gone quiet"], ["paid", "Paid plans"], ["founders", "Ours"]].map(([k, l]) => (
                <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>
              ))}
            </div>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="new">Newest</option>
              <option value="active">Last active</option>
              <option value="clients">Most clients</option>
              <option value="name">Name A–Z</option>
            </select>
          </div>

          <p className="muted small">{shown.length} of {companies.length}</p>
          <ul className="adm-list">
            {shown.map((c) => (
              <li key={c.id} className="adm-co">
                <div className="adm-co-top">
                  <div className="avatar">{(c.name || "?").slice(0, 1).toUpperCase()}</div>
                  <div className="grow adm-co-name">
                    <b>{c.name} {c.is_founder && <span className="adm-tag founder"><Crown size={11} /> Founder</span>} {c.dev_mode && <span className="adm-tag dev"><Code2 size={11} /> Dev</span>}</b>
                    <span className="muted small">{c.owner_name || "No owner"}{c.owner_email ? <> · <a href={`mailto:${c.owner_email}`}><Mail size={11} /> {c.owner_email}</a></> : ""}</span>
                  </div>
                  <span className={`adm-dot ${activity(c.last_active)}`} title={`Last active ${ago(c.last_active)}`} />
                </div>
                <div className="adm-nums">
                  <span><b>{c.clients}</b> clients</span>
                  <span><b>{c.jobs}</b> jobs</span>
                  <span><b>{c.quotes}</b> quotes</span>
                  <span><b>{c.invoices}</b> invoices</span>
                  <span><b>{c.pins}</b> pins</span>
                  <span><b>{c.members}</b> team</span>
                </div>
                <div className="adm-meta">
                  <span>Joined {new Date(c.created_at).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}</span>
                  <span>Active {ago(c.last_active)}</span>
                  {(c.services || []).length > 0 && <span>{c.services.map((s) => (SERVICE_BY_KEY[s] ? SERVICE_BY_KEY[s].label : s)).join(", ")}</span>}
                </div>
                <div className="adm-ctrl">
                  <select value={c.plan || "starter"} disabled={busy === c.id} onChange={(e) => setCompany(c, { plan: e.target.value })} aria-label="Plan">
                    {PLANS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                  <label className="adm-dev"><input type="checkbox" checked={!!c.dev_mode} disabled={busy === c.id} onChange={(e) => setCompany(c, { dev: e.target.checked })} /> Developer mode</label>
                  {busy === c.id && <Loader2 size={16} className="spin" />}
                  {c.booking_slug && <a className="adm-link" href={`/book/${c.booking_slug}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Booking link</a>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
