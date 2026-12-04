"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, X, Trash2, Shapes, RotateCcw, Check, Pencil } from "lucide-react";
import { loadPresets, savePresets, resetPresets, describeRepeat, STARTER_PRESETS } from "@/lib/planPresets";
import { REPEATS } from "@/lib/servicePlans";
import { moneyIn } from "@/lib/quoteMath";

const blankType = (service = "") => ({ id: "", service, name: "", repeat_unit: "week", repeat_every: 1, windows: [], season: null, billing: "per_visit", price: null, items: [{ description: "", price: "" }] });

// The company's plan types, grouped by the services it offers. Add, edit, delete, or go back to the starters.
export default function PlanTypes({ account, services, offered, onClose }) {
  const [list, setList] = useState(null);
  const [own, setOwn] = useState(false);
  const [edit, setEdit] = useState(null); // { index, type }
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadPresets(account).then((r) => { setList(r.list); setOwn(r.own); }); }, [account]);

  const svcLabel = (k) => (services.find((x) => x.key === k) || {}).label || (k ? k : "Any service");
  const groups = [...new Set([...offered, ...(list || []).map((p) => p.service)])].filter((k) => k !== undefined);
  async function persist(next) {
    setBusy(true);
    const er = await savePresets(account, next);
    setBusy(false);
    if (er) return setMsg(er);
    const r = await loadPresets(account);
    setList(r.list);
    setOwn(true);
    setMsg("Plan types saved.");
  }
  const t = edit && edit.type;
  const setT = (patch) => setEdit({ ...edit, type: { ...t, ...patch } });
  const rKey = t ? `${t.repeat_unit}:${t.repeat_every}` : "";

  return (
    <div className="dash-overlay" onClick={() => onClose(own ? list : null)}>
      <div className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Plan types">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={() => onClose(own ? list : null)} aria-label="Close"><X size={22} /></button>
        <h2><Shapes size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Plan types</h2>
        <p className="muted small">Ready-made plans for your services. They show up when you start a new plan, and on finished jobs.{own ? "" : " These are the starters; edit any of them to make the list your own."}</p>
        {msg && <p className="muted small">{msg}</p>}
        {!list ? <Loader2 className="spin" /> : !edit ? (
          <div className="pl-scroll">
            {groups.map((g) => {
              const items = list.map((p, i) => ({ p, i })).filter(({ p }) => p.service === g);
              return (
                <div key={g || "any"} className="pt-group">
                  <div className="sec-head"><b>{svcLabel(g)}</b><button className="qb-mini" onClick={() => setEdit({ index: -1, type: blankType(g) })}><Plus size={13} /> Add</button></div>
                  {items.length === 0 ? <small className="muted">No plan types yet.</small> : (
                    <ul className="jp-list">
                      {items.map(({ p, i }) => (
                        <li key={p.id || i}>
                          <button className="grow pl-main" onClick={() => setEdit({ index: i, type: JSON.parse(JSON.stringify(p)) })}>
                            <b>{p.name}</b><small className="muted">{describeRepeat(p)}{p.season ? ` · season ${p.season.from} to ${p.season.to}` : ""}{p.price != null || (p.items || []).length ? ` · ${moneyIn(p.price != null ? p.price : (p.items || []).reduce((s2, x) => s2 + (Number(x.price) || 0), 0), "CAD")}` : ""}</small>
                          </button>
                          <button className="icon-plain" onClick={() => setEdit({ index: i, type: JSON.parse(JSON.stringify(p)) })} aria-label={`Edit ${p.name}`}><Pencil size={15} /></button>
                          <button className="icon-plain qdel" onClick={() => window.confirm(`Delete "${p.name}"? Plans already made from it stay as they are.`) && persist(list.filter((_, j) => j !== i))} aria-label={`Delete ${p.name}`}><Trash2 size={15} /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
            <div className="row-actions" style={{ justifyContent: "flex-start" }}>
              <button className="qb-mini" onClick={() => setEdit({ index: -1, type: blankType("") })}><Plus size={13} /> Plan type for another service</button>
              {own && <button className="qb-mini" onClick={async () => { if (!window.confirm("Go back to the starter plan types? Your own types will be removed.")) return; await resetPresets(account); setList(STARTER_PRESETS); setOwn(false); setMsg("Back to the starter list."); }}><RotateCcw size={13} /> Starter list</button>}
            </div>
          </div>
        ) : (
          <form className="pl-scroll" onSubmit={(e) => {
            e.preventDefault();
            const clean = { ...t, items: (t.items || []).filter((x) => x.description && x.description.trim()).map((x) => ({ description: x.description.trim(), price: Number(x.price) || 0 })), windows: t.repeat_unit === "year" ? (t.windows || []).filter((w) => w.from && w.to) : [], price: t.billing === "monthly" ? Number(t.price) || 0 : null };
            const next = edit.index >= 0 ? list.map((p, j) => (j === edit.index ? clean : p)) : [...list, clean];
            setEdit(null);
            persist(next);
          }}>
            <label className="field"><span>Service</span>
              <select className="qb-select" value={t.service} onChange={(e) => setT({ service: e.target.value })}>
                <option value="">Any service</option>{services.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select></label>
            <label className="field"><span>Name</span><input value={t.name} onChange={(e) => setT({ name: e.target.value })} placeholder="e.g. Quarterly window cleaning" required maxLength={80} autoFocus /></label>
            <label className="field"><span>How often</span>
              <select className="qb-select" value={rKey} onChange={(e) => { const [u, n] = e.target.value.split(":"); setT({ repeat_unit: u, repeat_every: Number(n), windows: u === "year" && !(t.windows || []).length ? [{ label: "", from: "", to: "" }] : t.windows }); }}>
                {REPEATS.map(([u, n, l]) => <option key={`${u}:${n}`} value={`${u}:${n}`}>{l}</option>)}
              </select></label>
            {t.repeat_unit === "year" ? (
              <div className="field"><span>Season windows</span>
                {(t.windows || []).map((w, i) => (
                  <div key={i} className="pl-win">
                    <input value={w.label} onChange={(e) => setT({ windows: t.windows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} placeholder="e.g. Fall" aria-label="Window name" />
                    <input type="date" value={w.from ? `2026-${w.from}` : ""} onChange={(e) => setT({ windows: t.windows.map((x, j) => (j === i ? { ...x, from: e.target.value.slice(5) } : x)) })} aria-label="From" />
                    <input type="date" value={w.to ? `2026-${w.to}` : ""} onChange={(e) => setT({ windows: t.windows.map((x, j) => (j === i ? { ...x, to: e.target.value.slice(5) } : x)) })} aria-label="To" />
                    <button type="button" className="icon-plain" onClick={() => setT({ windows: t.windows.filter((_, j) => j !== i) })} aria-label="Remove window"><X size={15} /></button>
                  </div>
                ))}
                <button type="button" className="add-more" onClick={() => setT({ windows: [...(t.windows || []), { label: "", from: "", to: "" }] })}><Plus size={15} /> Add a window</button>
              </div>
            ) : (
              <div className="field"><span>Season <em className="opt">optional, e.g. May 1 to Oct 31 for mowing</em></span>
                <div className="pl-win two">
                  <input type="date" value={t.season && t.season.from ? `2026-${t.season.from}` : ""} onChange={(e) => setT({ season: e.target.value ? { ...(t.season || {}), from: e.target.value.slice(5) } : null })} aria-label="Season starts" />
                  <input type="date" value={t.season && t.season.to ? `2026-${t.season.to}` : ""} onChange={(e) => setT({ season: { ...(t.season || {}), to: e.target.value.slice(5) } })} aria-label="Season ends" />
                </div>
              </div>
            )}
            <label className="field"><span>Invoices</span>
              <select className="qb-select" value={t.billing} onChange={(e) => setT({ billing: e.target.value })}>
                <option value="per_visit">Draft invoice after each visit</option><option value="monthly">Draft invoice each month (flat price)</option><option value="none">No automatic invoices</option>
              </select></label>
            {t.billing === "monthly" ? (
              <label className="field"><span>Price per month (before HST)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={t.price ?? ""} onChange={(e) => setT({ price: e.target.value })} /></label>
            ) : (
              <div className="field"><span>Each visit includes</span>
                {(t.items || []).map((it, i) => (
                  <div key={i} className="pl-item">
                    <input value={it.description} onChange={(e) => setT({ items: t.items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} placeholder="e.g. Exterior window cleaning" />
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={it.price} onChange={(e) => setT({ items: t.items.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)) })} placeholder="$" aria-label="Price" />
                    <button type="button" className="icon-plain" onClick={() => setT({ items: t.items.filter((_, j) => j !== i) })} aria-label="Remove"><X size={15} /></button>
                  </div>
                ))}
                <button type="button" className="add-more" onClick={() => setT({ items: [...(t.items || []), { description: "", price: "" }] })}><Plus size={15} /> Add a line</button>
              </div>
            )}
            <div className="row-actions">
              <button type="button" className="ghost-sm" onClick={() => setEdit(null)}>Back</button>
              <button className="primary-sm" disabled={busy || !t.name.trim()}>{busy ? <Loader2 size={15} className="spin" /> : <><Check size={15} /> Save plan type</>}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
