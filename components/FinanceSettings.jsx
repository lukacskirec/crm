"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, PiggyBank, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { moneyIn } from "@/lib/quoteMath";
import { loadFinanceSetup } from "@/lib/profit";
import { dailyOverheadAt, dailyRate } from "@/lib/profitMath";
import { loadQuoteSettings } from "@/lib/quoteBuilder";

const money = (n) => moneyIn(n, "CAD");
const OH_CATS = [["vehicle", "Vehicle payment"], ["insurance", "Insurance"], ["rent", "Rent / yard"], ["software", "Software"], ["equipment", "Equipment financing"], ["phone", "Phone / internet"], ["office", "Office"], ["other", "Other"]];
const BASIS = [["revenue", "Revenue"], ["gross_profit", "Gross profit"], ["profit_before_commission", "Job profit before commission"]];
const METHODS = [["days", "Days worked", "Each work day gets that day's overhead, shared between the jobs worked that day."], ["hours", "Labour hours", "Each month's overhead is shared by labour hours on each job."], ["revenue", "Revenue", "Each month's overhead is shared by each job's revenue."]];

// Owners and managers: recurring overhead, how it's shared to jobs, commissions, and staff cost rates.
export default function FinanceSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [s, setS] = useState(null);
  const [team, setTeam] = useState([]);
  const [names, setNames] = useState([]);
  const [oh, setOh] = useState(null);
  const [rule, setRule] = useState(null);
  const [rates, setRates] = useState({});
  const [msg, setMsg] = useState("");

  async function load() {
    const setup = await loadFinanceSetup(account);
    if (setup.error) setMsg(setup.error);
    setS(setup);
    setRates(Object.fromEntries(Object.entries(setup.rates).map(([k, v]) => [k, String(v)])));
  }
  useEffect(() => {
    if (!allowed) return;
    load();
    supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).order("full_name").then(({ data }) => setTeam(data || []));
    loadQuoteSettings(account).then((q) => setNames(q.salespeople || []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);
  if (!allowed) return null;

  const done = async (p, ok) => { const { error } = await p; if (error) return setMsg(error.message); setMsg(ok); load(); };
  const today = new Date().toISOString().slice(0, 10);
  const daily = s ? dailyOverheadAt(s.overhead, today) : 0;

  async function setFinance(patch, ok) {
    const { data } = await supabase.from("company_settings").select("finance").eq("company_id", account.company.id).maybeSingle();
    await done(supabase.from("company_settings").upsert({ company_id: account.company.id, finance: { ...((data && data.finance) || {}), ...patch }, updated_at: new Date().toISOString() }, { onConflict: "company_id" }), ok);
  }
  const setMethod = (m) => setFinance({ method: m }, "Overhead sharing saved.");
  async function saveRate(uid) {
    await done(supabase.from("employee_rates").upsert({ company_id: account.company.id, user_id: uid, hourly_cost: Number(rates[uid]) || 0, updated_at: new Date().toISOString() }, { onConflict: "company_id,user_id" }), "Rate saved.");
  }

  return (
    <section className="panel" id="finances">
      <h2><PiggyBank size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Finances</h2>
      {!s ? <Loader2 className="spin" size={18} /> : (
        <>
          {/* overhead */}
          <div className="field"><span>Recurring overhead</span>
            <p className="muted small">Truck payments, insurance, rent, software, equipment financing. These are shared out to jobs, and counted once in company totals.</p>
            {s.overhead.length > 0 && (
              <ul className="tag-rows">
                {s.overhead.map((o) => (
                  <li key={o.id}>
                    <span><b>{o.name}</b> <small className="muted">{money(o.amount)} / {o.frequency.replace("ly", "")}{o.ends_on ? ` · until ${o.ends_on}` : ""} · {money(dailyRate(o))}/day</small></span>
                    <button className="icon-plain" onClick={() => done(supabase.from("overhead_items").delete().eq("id", o.id), "Removed.")} aria-label={`Remove ${o.name}`}><Trash2 size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            <p className="fs-daily">Daily overhead today: <b>{money(daily)}</b> · about {money(daily * 365 / 12)} a month</p>
            {!oh ? <button className="add-more" onClick={() => setOh({ name: "", category: "vehicle", amount: "", frequency: "monthly", starts_on: today, ends_on: "" })}><Plus size={15} /> Add overhead</button> : (
              <div className="jp-labform">
                <input placeholder="Name (e.g. F-150 payment)" value={oh.name} onChange={(e) => setOh({ ...oh, name: e.target.value })} />
                <div className="form-2">
                  <select className="qb-select" value={oh.category} onChange={(e) => setOh({ ...oh, category: e.target.value })}>{OH_CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  <select className="qb-select" value={oh.frequency} onChange={(e) => setOh({ ...oh, frequency: e.target.value })}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select>
                </div>
                <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Amount" value={oh.amount} onChange={(e) => setOh({ ...oh, amount: e.target.value })} />
                <div className="form-2">
                  <label className="field" style={{ margin: 0 }}><span>Starts</span><input type="date" value={oh.starts_on} onChange={(e) => setOh({ ...oh, starts_on: e.target.value })} /></label>
                  <label className="field" style={{ margin: 0 }}><span>Ends (optional)</span><input type="date" value={oh.ends_on} onChange={(e) => setOh({ ...oh, ends_on: e.target.value })} /></label>
                </div>
                <div className="row-actions">
                  <button className="ghost-sm" onClick={() => setOh(null)}>Cancel</button>
                  <button className="primary-sm" disabled={!oh.name.trim() || !(Number(oh.amount) >= 0) || oh.amount === ""}
                    onClick={async () => { await done(supabase.from("overhead_items").insert({ company_id: account.company.id, name: oh.name.trim(), category: oh.category, amount: Number(oh.amount), frequency: oh.frequency, starts_on: oh.starts_on, ends_on: oh.ends_on || null }), "Overhead added."); setOh(null); }}>Add</button>
                </div>
              </div>
            )}
          </div>

          <div className="field"><span>Share overhead to jobs by</span>
            <div className="fs-methods">
              {METHODS.map(([k, l, hint]) => (
                <button type="button" key={k} className={s.method === k ? "on" : ""} onClick={() => setMethod(k)}>
                  <b>{s.method === k && <Check size={14} />} {l}</b><span>{hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field"><span>Finalize job profit automatically</span>
            <div className="lead-chips">
              {[[0, "Off"], [3, "3 days"], [7, "7 days"], [14, "14 days"]].map(([d, l]) => (
                <button type="button" key={d} className={(s.autoFinalizeDays || 0) === d ? "on" : ""} onClick={() => setFinance({ autoFinalizeDays: d }, d ? `Jobs finalize by themselves ${d} days after they're completed.` : "Auto-finalize is off.")}>{l}</button>
              ))}
            </div>
            <small className="muted">After a job has been Completed this long and has no expenses waiting for approval, its profit and commission lock in by themselves. Off means you tap Finalize on each job.</small>
          </div>

          <div className="field"><span>Mileage rate (personal vehicles)</span>
            <div className="form-2">
              <label className="field" style={{ margin: 0 }}><span>First 5,000 km in a year ($/km)</span>
                <input type="number" inputMode="decimal" min="0" step="0.01" defaultValue={s.kmRate1} onBlur={(e) => Number(e.target.value) !== s.kmRate1 && setFinance({ kmRate1: Number(e.target.value) || 0 }, "Mileage rate saved.")} /></label>
              <label className="field" style={{ margin: 0 }}><span>After 5,000 km ($/km)</span>
                <input type="number" inputMode="decimal" min="0" step="0.01" defaultValue={s.kmRate2} onBlur={(e) => Number(e.target.value) !== s.kmRate2 && setFinance({ kmRate2: Number(e.target.value) || 0 }, "Mileage rate saved.")} /></label>
            </div>
            <small className="muted">CRA&rsquo;s 2026 rates are $0.73 and $0.67. Applies to trips logged from now on.</small>
          </div>

          {/* commissions */}
          <div className="field"><span>Salesperson commissions</span>
            {s.rules.length === 0 ? <small className="muted">No commissions set up.</small> : (
              <ul className="tag-rows">
                {s.rules.map((r) => (
                  <li key={r.id}>
                    <span><b>{r.salesperson_id ? (team.find((t) => t.id === r.salesperson_id) || {}).full_name || "Teammate" : r.salesperson_name}</b> <small className="muted">{Number(r.percent)}% of {BASIS.find((b) => b[0] === r.basis)[1].toLowerCase()}</small></span>
                    <button className="icon-plain" onClick={() => done(supabase.from("commission_rules").delete().eq("id", r.id), "Removed.")} aria-label="Remove commission"><Trash2 size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            {!rule ? <button className="add-more" onClick={() => setRule({ who: "", basis: "revenue", percent: "" })}><Plus size={15} /> Add commission</button> : (
              <div className="jp-labform">
                <select className="qb-select" value={rule.who} onChange={(e) => setRule({ ...rule, who: e.target.value })}>
                  <option value="">Who?</option>
                  {team.map((t) => <option key={t.id} value={`id:${t.id}`}>{t.full_name || "Teammate"}</option>)}
                  {names.map((n) => <option key={n} value={`name:${n}`}>{n} (not on the app)</option>)}
                </select>
                <select className="qb-select" value={rule.basis} onChange={(e) => setRule({ ...rule, basis: e.target.value })}>{BASIS.map(([k, l]) => <option key={k} value={k}>% of {l.toLowerCase()}</option>)}</select>
                <input type="number" inputMode="decimal" min="0" max="100" step="0.5" placeholder="Percent" value={rule.percent} onChange={(e) => setRule({ ...rule, percent: e.target.value })} />
                <div className="row-actions">
                  <button className="ghost-sm" onClick={() => setRule(null)}>Cancel</button>
                  <button className="primary-sm" disabled={!rule.who || !(Number(rule.percent) > 0)} onClick={async () => {
                    const [kind, v] = [rule.who.slice(0, rule.who.indexOf(":")), rule.who.slice(rule.who.indexOf(":") + 1)];
                    await done(supabase.from("commission_rules").insert({ company_id: account.company.id, salesperson_id: kind === "id" ? v : null, salesperson_name: kind === "name" ? v : ((team.find((t) => t.id === v) || {}).full_name || ""), basis: rule.basis, percent: Number(rule.percent) }), "Commission added.");
                    setRule(null);
                  }}>Add</button>
                </div>
              </div>
            )}
            <small className="muted">Commission goes to the salesperson on the job&rsquo;s quote, and is locked in when you finalize the job&rsquo;s profit.</small>
          </div>

          {/* staff cost */}
          <div className="field"><span>What each person costs per hour</span>
            <small className="muted">Wage plus extras (CPP, EI, WSIB, vacation). Used for labour on jobs. Only owners and managers see this.</small>
            <ul className="tag-rows">
              {team.map((t) => (
                <li key={t.id}>
                  <span>{t.full_name || "Teammate"} <small className="muted">{t.role}</small></span>
                  <span className="fs-rate">$<input type="number" inputMode="decimal" min="0" step="0.5" value={rates[t.id] ?? ""} placeholder="0" onChange={(e) => setRates({ ...rates, [t.id]: e.target.value })} aria-label={`Hourly cost for ${t.full_name}`} />/h
                    <button className="ghost-sm" onClick={() => saveRate(t.id)}>Save</button></span>
                </li>
              ))}
            </ul>
          </div>
          {msg && <p className="muted small">{msg}</p>}
        </>
      )}
    </section>
  );
}
