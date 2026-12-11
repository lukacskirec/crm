"use client";

// Dashboard → Financial summary. A: the money you've been paid, with a 12-month trend and Owed / Spent / Profit.
// B: progress to a yearly goal. C: where every dollar went. Month / Quarter / Year.
import { useEffect, useState } from "react";
import { Coins, ChevronDown, ArrowUpRight, ArrowDownRight, TrendingUp, Target, PieChart, Pencil, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { EXPENSE_CATEGORIES } from "@/lib/dashboard";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CAT_COLOR = { labour: "#f97316", materials: "#eab308", fuel: "#a78bfa", equipment: "#60a5fa", insurance: "#f472b6", other: "#94a3b8" };
const sum = (a, from, to) => a.slice(from, to + 1).reduce((x, y) => x + (Number(y) || 0), 0);
const short = (n) => {
  const v = Math.abs(n);
  const s = v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
  return `${n < 0 ? "−" : ""}$${s}`;
};
const VIEWS = [["trend", TrendingUp, "Trend"], ["goal", Target, "Goal"], ["split", PieChart, "Where it went"]];

// the numbers for a period: paid, spent, by category, and the same stretch last year
export function periodNumbers(stats, period, now = new Date()) {
  const yr = now.getFullYear();
  const m = now.getMonth();
  const y = (stats && stats.profit && stats.profit.years[yr]) || { revMonths: Array(12).fill(0), expMonths: Array(12).fill(0), catMonths: {} };
  const ly = (stats && stats.profit && stats.profit.years[yr - 1]) || null;
  const from = period === "month" ? m : period === "quarter" ? m - (m % 3) : 0;
  // last year up to the same day: whole months before this one, plus the same share of this month
  const dayShare = now.getDate() / new Date(yr, m + 1, 0).getDate();
  const lastSame = ly ? sum(ly.revMonths, from, m - 1) + (ly.revMonths[m] || 0) * dayShare : 0;
  const paid = sum(y.revMonths, from, m);
  const spent = sum(y.expMonths, from, m);
  const cats = EXPENSE_CATEGORIES.map((c) => ({ ...c, value: y.catMonths && y.catMonths[c.key] ? sum(y.catMonths[c.key], from, m) : 0 })).filter((c) => c.value > 0);
  return {
    paid, spent, profit: paid - spent, margin: paid > 0 ? Math.round(((paid - spent) / paid) * 100) : null,
    change: ly && lastSame > 0 ? Math.round(((paid - lastSame) / lastSame) * 100) : null,
    months: y.revMonths, lastMonths: ly ? ly.revMonths : null, from, to: m, cats,
    label: period === "month" ? MONTHS[m] : period === "quarter" ? `Q${Math.floor(m / 3) + 1}` : String(yr),
  };
}

function Bars({ months, last, from, to }) {
  const max = Math.max(1, ...months, ...(last || []));
  return (
    <div className="fs-bars" role="img" aria-label={`Paid each month: ${months.map((v, i) => `${MONTHS[i]} ${short(v)}`).join(", ")}`}>
      {months.map((v, i) => (
        <span key={i} className={`fs-bar${i >= from && i <= to ? " in" : ""}${i > to ? " future" : ""}`} title={`${MONTHS[i]}: ${short(v)}${last ? ` (last year ${short(last[i])})` : ""}`}>
          <b style={{ height: `${Math.max(i > to ? 0 : 3, (v / max) * 100)}%` }} />
          <small>{MONTHS[i][0]}</small>
        </span>
      ))}
    </div>
  );
}

function Goal({ account, n, CountUp, reduce }) {
  const yr = new Date().getFullYear();
  const [goal, setGoal] = useState(null);
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState("");
  useEffect(() => {
    if (!account || !account.company || !supabase) { setGoal(0); return; }
    supabase.from("company_settings").select("finance").eq("company_id", account.company.id).maybeSingle()
      .then(({ data }) => { const g = data && data.finance && data.finance.revenueGoal && data.finance.revenueGoal[yr]; setGoal(Number(g) || 0); });
  }, [account, yr]);
  async function save() {
    const v = Math.round(Number(String(val).replace(/[^\d.]/g, "")) || 0);
    setGoal(v); setEdit(false);
    const { data } = await supabase.from("company_settings").select("finance").eq("company_id", account.company.id).maybeSingle();
    const finance = (data && data.finance) || {};
    await supabase.from("company_settings").upsert({ company_id: account.company.id, finance: { ...finance, revenueGoal: { ...(finance.revenueGoal || {}), [yr]: v } } }, { onConflict: "company_id" });
  }
  if (goal === null) return <div className="fs-goal" />;
  const now = new Date();
  const start = new Date(yr, 0, 1);
  const dayOfYear = Math.max(1, Math.round((now - start) / 86400000));
  const pace = Math.round((n.yearPaid / dayOfYear) * 365);
  const pct = goal ? Math.min(100, Math.round((n.yearPaid / goal) * 100)) : 0;
  const monthsLeft = 12 - now.getMonth();
  const need = goal ? Math.max(0, (goal - n.yearPaid) / monthsLeft) : 0;
  const r = 40; const c = 2 * Math.PI * r;
  if (!goal || edit) {
    return (
      <div className="fs-goal-set" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <Target size={22} />
        <p>What do you want to bring in this year?</p>
        <div className="fs-goal-in"><span>$</span><input inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value)} placeholder={String(Math.max(10000, Math.round(pace / 5000) * 5000) || 50000)} aria-label="Yearly goal" />
          <button className="primary-sm" onClick={save} disabled={!val}><Check size={15} /> Set</button></div>
      </div>
    );
  }
  return (
    <div className="fs-goal">
      <svg width="104" height="104" viewBox="0 0 104 104" role="img" aria-label={`${pct}% of the ${short(goal)} goal`}>
        <circle cx="52" cy="52" r={r} className="fs-ring-bg" />
        <circle cx="52" cy="52" r={r} className="fs-ring" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 52 52)" />
        <text x="52" y="58" textAnchor="middle" className="fs-ring-txt">{pct}%</text>
      </svg>
      <div className="fs-goal-txt">
        <span className="fs-label">Paid of {short(goal)} goal</span>
        <b className="fs-big2"><CountUp value={n.yearPaid} format={short} reduce={reduce} /></b>
        <span className="fs-sub">{pct >= 100 ? "Goal reached!" : `On pace for ${short(pace)} · need ${short(need)} a month`}</span>
        <button className="fs-edit" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setVal(String(goal)); setEdit(true); }}><Pencil size={12} /> Change goal</button>
      </div>
    </div>
  );
}

function Split({ n }) {
  const kept = Math.max(0, n.profit);
  const parts = [{ key: "kept", label: "You keep", value: kept, color: "#22c55e" }, ...n.cats.slice().sort((a, b) => b.value - a.value).map((c) => ({ key: c.key, label: c.label, value: c.value, color: CAT_COLOR[c.key] || "#94a3b8" }))];
  const total = Math.max(n.paid, parts.reduce((a, p) => a + p.value, 0), 1);
  if (!n.paid && !n.spent) return <p className="fs-sub fs-empty">No money in or out for {n.label} yet.</p>;
  return (
    <div className="fs-split">
      <span className="fs-label">Out of {short(n.paid)} paid in {n.label}</span>
      <div className="fs-stack">{parts.filter((p) => p.value > 0).map((p) => <i key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.label}: ${short(p.value)}`} />)}</div>
      <ul>{parts.filter((p) => p.value > 0).map((p) => <li key={p.key}><i style={{ background: p.color }} />{p.label}<b>{short(p.value)}</b></li>)}</ul>
      {n.profit < 0 && <p className="fs-sub fs-warn">You spent {short(-n.profit)} more than you were paid in {n.label}.</p>}
    </div>
  );
}

export default function FinanceSummary({ size, wide, collapsed, stats, onToggle, reduce, account, CountUp, formatMoney, stop }) {
  const [period, setPeriod] = useState(() => { try { return localStorage.getItem("fs_period") || "year"; } catch { return "year"; } });
  const [view, setView] = useState(() => { try { return localStorage.getItem("fs_view") || "trend"; } catch { return "trend"; } });
  const pick = (k, v, set) => { set(v); try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  const n = stats ? periodNumbers(stats, period) : null;
  if (n) n.yearPaid = stats.revenueYear;
  const big = size !== "medium" || wide;
  return (
    <div className={`fw fs fw-${size} ${wide ? "fw-wide" : ""} ${collapsed ? "fw-collapsed" : ""}`}>
      <div className="pw-head">
        <Coins size={16} />
        <span className="pw-title">{wide ? "Financial summary" : "Money"}</span>
        <span className="grow" />
        {!collapsed && <div className="fs-views" {...stop}>
          {VIEWS.map(([k, Icon, l]) => <button key={k} className={view === k ? "on" : ""} onClick={(e) => { e.stopPropagation(); pick("fs_view", k, setView); }} aria-label={l} title={l}><Icon size={14} /></button>)}
        </div>}
        {!collapsed && <div className="fs-seg" {...stop}>
          {[["month", "Month"], ["quarter", "Qtr"], ["year", "Year"]].map(([k, l]) => <button key={k} className={period === k ? "on" : ""} onClick={(e) => { e.stopPropagation(); pick("fs_period", k, setPeriod); }}>{l}</button>)}
        </div>}
        <button className="pw-toggle w-ctl" {...stop} onClick={(e) => { e.stopPropagation(); onToggle(); }} aria-label={collapsed ? "Show money" : "Hide money"} aria-expanded={!collapsed}><ChevronDown size={20} /></button>
      </div>
      {!n ? <div className="stat-value">—</div> : collapsed ? (
        <p className="fw-line">Paid <b>{formatMoney(stats.revenueYear)}</b> · Owed <b>{formatMoney(stats.owed)}</b></p>
      ) : (
        <div className={`fs-body pw-details fs-${view}`}>
          {view === "trend" && <>
            <div className="fs-hero">
              <div className="fs-hero-num">
                <span className="fs-label">Paid in {n.label}</span>
                <div className="fs-line1">
                  <b className="fs-big"><CountUp value={n.paid} format={formatMoney} reduce={reduce} /></b>
                  {n.change != null && <span className={`fs-chip ${n.change >= 0 ? "up" : "down"}`}>{n.change >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(n.change)}% vs last year</span>}
                </div>
              </div>
              <Bars months={n.months} last={big ? n.lastMonths : null} from={n.from} to={n.to} />
            </div>
          </>}
          {view === "goal" && <Goal account={account} n={n} CountUp={CountUp} reduce={reduce} />}
          {view === "split" && <Split n={n} />}
          {big && <div className="fs-tiles">
            <div className="fs-tile"><span className="fs-label">Owed to you</span><b>{short(stats.owed)}</b>{stats.overdueCount ? <em className="fs-chip down">{stats.overdueCount} overdue</em> : <small>{stats.owedCount || 0} unpaid</small>}</div>
            <div className="fs-tile"><span className="fs-label">Spent</span><b>{short(n.spent)}</b><small>{n.cats.slice().sort((a, b) => b.value - a.value).slice(0, 2).map((c) => c.label.toLowerCase()).join(", ") || "expenses"}</small></div>
            <div className="fs-tile"><span className="fs-label">Profit</span><b className={n.profit >= 0 ? "pos" : "neg"}>{short(n.profit)}</b><small>{n.margin != null ? `${n.margin}% margin` : "—"}</small></div>
          </div>}
        </div>
      )}
    </div>
  );
}
