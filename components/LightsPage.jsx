"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Loader2, Plus, X, Search, CalendarPlus, CalendarCheck, Package, Ruler, Repeat, Lightbulb, Check, ChevronLeft, ChevronRight, Phone, MapPin, Wand2, Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { loadPricing, money } from "@/lib/pricing";
import {
  STATUS, MEASURES, COLORS, currentSeason, seasonLabel, loadSeason, loadStorage, saveRow, addHouse, priceFromBook, scheduleJob, rebook,
} from "@/lib/lights";
import { celebrate } from "@/lib/celebrate";

const fmtDay = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) : "No date");

function Bulbs() {
  // the little string of lights across the top
  return (
    <div className="hl-bulbs" aria-hidden="true">
      {Array.from({ length: 18 }).map((_, i) => <i key={i} style={{ animationDelay: `${(i % 6) * 0.25}s` }} />)}
    </div>
  );
}

function HouseSheet({ account, row, svc, onClose, onChange }) {
  const [r, setR] = useState(row);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const c = r.customers || {};
  const m = r.measure || {};
  const st = r.storage || {};

  async function save(patch) {
    const next = { ...r, ...patch };
    setR(next);
    onChange(next);
    const err = await saveRow(r, patch);
    if (err) setMsg(err);
  }
  const setM = (k, v) => save({ measure: { ...m, [k]: v } });
  const setS = (k, v) => save({ storage: { ...st, [k]: v } });

  async function cal(kind) {
    setBusy(kind);
    setMsg("");
    const res = await scheduleJob(account, r, kind);
    setBusy("");
    if (res.error) return setMsg(res.error);
    const idField = kind === "install" ? "install_job_id" : "takedown_job_id";
    const next = { ...r, [idField]: res.id };
    setR(next);
    onChange(next);
    setMsg(res.moved ? "Moved on the calendar" : "Added to the calendar");
  }
  async function remove() {
    if (!confirmDel) return setConfirmDel(true);
    await supabase.from("holiday_lights").delete().eq("id", r.id);
    onChange(null, r.id);
    onClose();
  }
  const bookPrice = priceFromBook(svc, m);

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass hl-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={c.name}>
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{c.name}</h2>
        <p className="muted small hl-contact">
          {c.address && <a href={`https://maps.google.com/?q=${encodeURIComponent(c.address)}`} target="_blank" rel="noreferrer"><MapPin size={13} /> {c.address}</a>}
          {c.phone && <a href={`tel:${c.phone}`}><Phone size={13} /> {c.phone}</a>}
        </p>

        <div className="hl-status">
          {["planned", "installed", "taken_down"].map((k) => (
            <button key={k} className={r.status === k ? "on" : ""} style={{ "--h": STATUS[k].hue }} onClick={() => { save({ status: k }); if (k === "installed") celebrate({ sound: false }); }}>{STATUS[k].label}</button>
          ))}
        </div>

        <p className="pr-h"><CalendarCheck size={14} /> Dates</p>
        <div className="hl-dates">
          <div>
            <label className="field"><span>Install</span><input type="date" value={r.install_on || ""} onChange={(e) => save({ install_on: e.target.value || null })} /></label>
            <button className={`hl-cal ${r.install_job_id ? "on" : ""}`} onClick={() => cal("install")} disabled={busy === "install"}>
              {busy === "install" ? <Loader2 size={14} className="spin" /> : r.install_job_id ? <Check size={14} /> : <CalendarPlus size={14} />} {r.install_job_id ? "On calendar · update" : "Put on calendar"}
            </button>
          </div>
          <div>
            <label className="field"><span>Takedown</span><input type="date" value={r.takedown_on || ""} onChange={(e) => save({ takedown_on: e.target.value || null })} /></label>
            <button className={`hl-cal ${r.takedown_job_id ? "on" : ""}`} onClick={() => cal("takedown")} disabled={busy === "takedown"}>
              {busy === "takedown" ? <Loader2 size={14} className="spin" /> : r.takedown_job_id ? <Check size={14} /> : <CalendarPlus size={14} />} {r.takedown_job_id ? "On calendar · update" : "Put on calendar"}
            </button>
          </div>
        </div>

        <p className="pr-h"><Ruler size={14} /> House measurements <em className="hl-hint">saved for next year</em></p>
        <div className="hl-measure">
          {MEASURES.map((f) => (
            <label key={f.key}><span>{f.label}</span>
              <input type="number" inputMode="numeric" min="0" value={m[f.key] ?? ""} placeholder="0" onChange={(e) => setM(f.key, e.target.value === "" ? "" : Number(e.target.value))} />
              {f.unit && <em>{f.unit}</em>}
            </label>
          ))}
        </div>

        <div className="hl-price">
          <label className="field"><span>Price</span>
            <label className="pr-num"><span>$</span><input type="number" inputMode="decimal" min="0" value={r.price ?? ""} placeholder="0" onChange={(e) => save({ price: e.target.value === "" ? null : Number(e.target.value) })} /></label>
          </label>
          {bookPrice != null && bookPrice > 0 && Number(r.price) !== bookPrice && (
            <button className="ghost slim" onClick={() => save({ price: bookPrice })}><Wand2 size={14} /> Use price book: {money(bookPrice)}</button>
          )}
        </div>

        <p className="pr-h"><Package size={14} /> Their lights</p>
        <label className="toggle-row big"><input type="checkbox" checked={!!st.stored} onChange={(e) => setS("stored", e.target.checked)} /> We store their lights</label>
        {st.stored && (
          <div className="hl-store">
            <label className="field"><span>Bin / tote</span><input value={st.bin || ""} placeholder="e.g. B-14" onChange={(e) => setS("bin", e.target.value)} /></label>
            <label className="field"><span>Shelf / spot</span><input value={st.shelf || ""} placeholder="e.g. Garage rack 2" onChange={(e) => setS("shelf", e.target.value)} /></label>
            <label className="field"><span>Strands</span><input type="number" inputMode="numeric" min="0" value={st.strands ?? ""} onChange={(e) => setS("strands", e.target.value === "" ? "" : Number(e.target.value))} /></label>
          </div>
        )}
        <div className="hl-colors">
          {COLORS.map((col) => {
            const on = (st.colors || []).includes(col);
            return <button key={col} className={on ? "on" : ""} onClick={() => setS("colors", on ? st.colors.filter((x) => x !== col) : [...(st.colors || []), col])}>{col}</button>;
          })}
        </div>

        <label className="field" style={{ marginTop: 12 }}><span>Notes</span><textarea rows={2} value={r.notes || ""} placeholder="Outlet on the garage, timer on 5pm–11pm…" onChange={(e) => save({ notes: e.target.value })} /></label>
        {msg && <p className="muted small">{msg}</p>}
        <button className={`danger-btn wide ${confirmDel ? "armed" : ""}`} onClick={remove}><Trash2 size={15} /> {confirmDel ? "Tap again to remove from this season" : "Remove from this season"}</button>
      </div>
    </div>
  );
}

function AddHouse({ onPick, onClose, taken }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  useEffect(() => {
    supabase.from("customers").select("id, name, phone, address").order("name").limit(2000).then(({ data }) => setList(data || []));
  }, []);
  const shown = (list || []).filter((c) => !taken.has(c.id) && (!q || [c.name, c.address, c.phone].some((v) => (v || "").toLowerCase().includes(q.toLowerCase())))).slice(0, 50);
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add a house">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Add a house</h2>
        <label className="search-box"><Search size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your clients" /></label>
        {!list ? <Loader2 className="spin" /> : (
          <ul className="hl-pick">
            {shown.map((c) => (
              <li key={c.id}><button onClick={() => onPick(c)}><b>{c.name}</b><em>{c.address || c.phone || ""}</em><Plus size={18} /></button></li>
            ))}
            {shown.length === 0 && <li className="muted small">No clients match. <Link href="/customers?new=1">Add a new client</Link> first.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function LightsPage() {
  const account = useAccount();
  const [season, setSeason] = useState(currentSeason());
  const [rows, setRows] = useState(null);
  const [last, setLast] = useState([]);
  const [storage, setStorage] = useState([]);
  const [tab, setTab] = useState("houses");
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [svc, setSvc] = useState(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState(new Set());
  const [pct, setPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const canWrite = canWriteWork(account);

  async function load() {
    setErr("");
    const [a, b, s] = await Promise.all([loadSeason(season), loadSeason(season - 1), loadStorage()]);
    if (a.error) return setErr(/holiday_lights|schema cache/.test(a.error.message) ? "Holiday lighting needs its database update (049)." : a.error.message);
    setRows(a.rows);
    setLast(b.rows || []);
    setStorage(s.rows || []);
  }
  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    setRows(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, season]);
  useEffect(() => {
    if (account && account.mode === "cloud") loadPricing(account).then((p) => setSvc(p.services && p.services.holiday_lighting));
  }, [account]);

  const toRebook = useMemo(() => {
    const have = new Set((rows || []).map((r) => r.customer_id));
    return last.filter((r) => r.status !== "cancelled" && !have.has(r.customer_id));
  }, [rows, last]);
  useEffect(() => setPick(new Set(toRebook.map((r) => r.id))), [toRebook]);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (account.mode !== "cloud") return <div className="page"><section className="panel"><p className="muted">Sign in to use holiday lighting.</p></section></div>;

  const list = rows || [];
  const stats = {
    houses: list.filter((r) => r.status !== "cancelled").length,
    up: list.filter((r) => r.status === "installed").length,
    toInstall: list.filter((r) => r.status === "planned").length,
    down: list.filter((r) => r.status === "taken_down").length,
    revenue: list.filter((r) => r.status !== "cancelled").reduce((s, r) => s + (Number(r.price) || 0), 0),
    feet: list.reduce((s, r) => s + (Number((r.measure || {}).roofline_ft) || 0), 0),
  };
  const installs = list.filter((r) => r.status === "planned").sort((a, b) => (a.install_on || "9999").localeCompare(b.install_on || "9999"));
  const up = list.filter((r) => r.status === "installed").sort((a, b) => (a.takedown_on || "9999").localeCompare(b.takedown_on || "9999"));
  const done = list.filter((r) => r.status === "taken_down" || r.status === "cancelled");

  function updateRow(next, removedId) {
    setRows((rs) => (removedId ? rs.filter((x) => x.id !== removedId) : rs.map((x) => (x.id === next.id ? next : x))));
    if (next && open && open.id === next.id) setOpen(next);
  }
  async function add(c) {
    setAdding(false);
    const res = await addHouse(account, c, season);
    if (res.error) return setErr(res.error);
    setRows((rs) => [...rs, res.row]);
    setOpen(res.row);
  }
  async function doRebook() {
    setBusy(true);
    const chosen = toRebook.filter((r) => pick.has(r.id));
    const res = await rebook(account, chosen, season, pct);
    setBusy(false);
    if (res.error) return setErr(res.error);
    celebrate({ sound: false });
    await load();
    setTab("houses");
  }

  const Card = ({ r, when }) => {
    const c = r.customers || {};
    const m = r.measure || {};
    return (
      <li>
        <button className="hl-card" onClick={() => setOpen(r)}>
          <span className="hl-dot" style={{ background: STATUS[r.status].hue }} />
          <span className="hl-card-main">
            <b>{c.name || "Client"}</b>
            <em>{c.address || ""}</em>
            <small>
              {m.roofline_ft ? `${m.roofline_ft} ft` : "No measurements"}{m.trees ? ` · ${m.trees} trees` : ""}
              {(r.storage || {}).stored ? ` · stored${r.storage.bin ? ` in ${r.storage.bin}` : ""}` : ""}
            </small>
          </span>
          <span className="hl-card-side">
            <b>{fmtDay(when === "takedown" ? r.takedown_on : r.install_on)}</b>
            {r.price ? <em>{money(r.price)}</em> : null}
            {(when === "takedown" ? r.takedown_job_id : r.install_job_id) && <small><CalendarCheck size={11} /> on calendar</small>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="page hl">
      <div className="hl-hero">
        <Bulbs />
        <div className="hl-hero-top">
          <div>
            <h1><Lightbulb size={24} /> Holiday lights</h1>
            <div className="hl-season">
              <button onClick={() => setSeason(season - 1)} aria-label="Previous season"><ChevronLeft size={18} /></button>
              <b>{seasonLabel(season)} season</b>
              <button onClick={() => setSeason(season + 1)} aria-label="Next season"><ChevronRight size={18} /></button>
            </div>
          </div>
          {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={16} /> House</button>}
        </div>
        <div className="hl-stats">
          <div><b>{stats.houses}</b><span>houses</span></div>
          <div><b>{stats.toInstall}</b><span>to install</span></div>
          <div><b>{stats.up}</b><span>lights up</span></div>
          <div><b>{money(stats.revenue)}</b><span>{stats.feet ? `${stats.feet.toLocaleString()} ft of lights` : "booked"}</span></div>
        </div>
      </div>
      {err && <p className="auth-msg">{err}</p>}

      <div className="segx hl-tabs">
        <button className={tab === "houses" ? "on" : ""} onClick={() => setTab("houses")}>Houses</button>
        <button className={tab === "storage" ? "on" : ""} onClick={() => setTab("storage")}>Storage {storage.length ? `(${storage.length})` : ""}</button>
        <button className={tab === "rebook" ? "on" : ""} onClick={() => setTab("rebook")}>Rebook {toRebook.length ? `(${toRebook.length})` : ""}</button>
      </div>

      {rows === null && !err ? <div className="auth"><Loader2 className="spin" /></div> : tab === "houses" ? (
        list.length === 0 ? (
          <section className="panel empty-state">
            <Lightbulb size={30} />
            <b>No houses for {seasonLabel(season)} yet</b>
            <p className="muted small">Add the houses you&rsquo;re lighting up. {toRebook.length ? `Or rebook ${toRebook.length} from last season in one tap.` : ""}</p>
            {canWrite && <button className="primary" onClick={() => setAdding(true)}>Add a house</button>}
            {toRebook.length > 0 && <button className="ghost" onClick={() => setTab("rebook")}><Repeat size={15} /> Rebook last season</button>}
          </section>
        ) : (
          <>
            {installs.length > 0 && <section className="panel"><h2>To install <span className="muted">({installs.length})</span></h2><ul className="hl-list">{installs.map((r) => <Card key={r.id} r={r} when="install" />)}</ul></section>}
            {up.length > 0 && <section className="panel"><h2>Lights up · takedowns <span className="muted">({up.length})</span></h2><ul className="hl-list">{up.map((r) => <Card key={r.id} r={r} when="takedown" />)}</ul></section>}
            {done.length > 0 && <section className="panel"><h2>Done <span className="muted">({done.length})</span></h2><ul className="hl-list">{done.map((r) => <Card key={r.id} r={r} when="takedown" />)}</ul></section>}
          </>
        )
      ) : tab === "storage" ? (
        <section className="panel">
          <h2><Package size={18} style={{ verticalAlign: -3 }} /> Lights in storage</h2>
          <p className="muted small">Clients whose lights you&rsquo;re keeping, and where they are.</p>
          {storage.length === 0 ? <p className="muted">Nothing in storage. Tick &ldquo;We store their lights&rdquo; on a house.</p> : (
            <ul className="hl-storage">
              {[...storage].sort((a, b) => String(a.storage.bin || "zz").localeCompare(String(b.storage.bin || "zz"), undefined, { numeric: true })).map((r) => (
                <li key={r.id}>
                  <span className="hl-bin">{r.storage.bin || "?"}</span>
                  <span className="grow"><b>{(r.customers || {}).name}</b><em>{[r.storage.shelf, r.storage.strands && `${r.storage.strands} strands`, (r.storage.colors || []).join(", ")].filter(Boolean).join(" · ") || "No details"}</em></span>
                  <small className="muted">{seasonLabel(r.season)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="panel">
          <h2><Repeat size={18} style={{ verticalAlign: -3 }} /> Rebook last season</h2>
          <p className="muted small">Clients from {seasonLabel(season - 1)} who aren&rsquo;t booked for {seasonLabel(season)} yet. Rebooking copies their measurements, stored lights and price.</p>
          {toRebook.length === 0 ? <p className="muted">Everyone from last season is already booked. 🎄</p> : (
            <>
              <ul className="hl-rebook">
                {toRebook.map((r) => {
                  const on = pick.has(r.id);
                  return (
                    <li key={r.id}>
                      <button className={on ? "on" : ""} onClick={() => setPick((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })}>
                        <span className="bk-box">{on && <Check size={14} strokeWidth={3} />}</span>
                        <span className="grow"><b>{(r.customers || {}).name}</b><em>{(r.measure || {}).roofline_ft ? `${r.measure.roofline_ft} ft` : ""}</em></span>
                        {r.price ? <span>{money(r.price)} → <b>{money(Math.round(r.price * (1 + pct / 100)))}</b></span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <label className="field"><span>Price change for next season</span>
                <select value={pct} onChange={(e) => setPct(Number(e.target.value))}>
                  {[0, 3, 5, 8, 10, 15].map((n) => <option key={n} value={n}>{n === 0 ? "Same price" : `+${n}%`}</option>)}
                </select>
              </label>
              <button className="primary hl-go" disabled={!pick.size || busy} onClick={doRebook}>{busy ? <Loader2 size={18} className="spin" /> : `Rebook ${pick.size} client${pick.size === 1 ? "" : "s"} for ${seasonLabel(season)}`}</button>
            </>
          )}
        </section>
      )}

      {adding && <AddHouse onPick={add} onClose={() => setAdding(false)} taken={new Set(list.map((r) => r.customer_id))} />}
      {open && <HouseSheet key={open.id} account={account} row={open} svc={svc} onClose={() => setOpen(null)} onChange={updateRow} />}
    </div>
  );
}
