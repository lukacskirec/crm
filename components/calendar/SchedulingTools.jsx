"use client";

import { useEffect, useState } from "react";
import { CloudRain, Route, Loader2, X, ExternalLink, Droplets, CalendarPlus, Check } from "lucide-react";
import { routeOrder, mapsLink, nextDryDay, wet, SEASONAL, sprinklerClients, createSeasonalJobs } from "@/lib/scheduling";
import { formatJobTime } from "@/components/SchedulePage";
import { span } from "@/lib/calendarMath";

const nice = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });

// Day view tools: the day's weather, "rain day" (move everything), and the best driving order.
export function DayTools({ day, jobs, forecast, manager, addDays, onMoveAll }) {
  const [sheet, setSheet] = useState(null);
  const [to, setTo] = useState("");
  const f = forecast && forecast[day];
  const movable = jobs.filter((j) => j.scheduled_on === day && span(j).days === 1 && j.status !== "done");
  const route = routeOrder(jobs.filter((j) => j.status !== "done"));
  const link = mapsLink(route.order);
  return (
    <div className="dt">
      {f && (
        <span className={`dt-wx${wet(f) ? " wet" : ""}`}><Droplets size={14} /> {f.rain}% rain{f.mm ? ` · ${f.mm} mm` : ""} · {f.high}°</span>
      )}
      {manager && movable.length > 0 && (
        <button className={`ghost-sm${f && wet(f) ? " warn" : ""}`} onClick={() => { setTo(nextDryDay(forecast, day, addDays)); setSheet("rain"); }}><CloudRain size={15} /> Rain day</button>
      )}
      {jobs.length > 1 && <button className="ghost-sm" onClick={() => setSheet("route")}><Route size={15} /> Best route</button>}

      {sheet === "rain" && (
        <div className="dash-overlay" onClick={() => setSheet(null)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Rain day">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setSheet(null)} aria-label="Close"><X size={22} /></button>
            <h2><CloudRain size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Rain day</h2>
            <p className="muted">Move {movable.length} job{movable.length === 1 ? "" : "s"} from {nice(day)} to:</p>
            <label className="field"><span>New day</span><input type="date" value={to} min={addDays(day, 1)} onChange={(e) => setTo(e.target.value)} /></label>
            {forecast && forecast[to] && <p className="muted small">{forecast[to].rain}% chance of rain that day{forecast[to].mm ? ` (${forecast[to].mm} mm)` : ""}.</p>}
            <ul className="jp-list">{movable.map((j) => <li key={j.id}><span className="grow">{j.customer_name}<small className="muted">{j.start_time ? ` · ${formatJobTime(j.start_time)}` : ""}</small></span></li>)}</ul>
            <p className="muted small">Multi-day jobs aren&rsquo;t moved; drag those yourself. Clients get a &ldquo;moved&rdquo; message once texting and email are connected.</p>
            <button className="abtn" disabled={!to || to <= day} onClick={() => { setSheet(null); onMoveAll(movable, to); }}><Check size={18} /> Move to {to ? nice(to) : "…"}</button>
          </div>
        </div>
      )}

      {sheet === "route" && (
        <div className="dash-overlay" onClick={() => setSheet(null)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Best route">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setSheet(null)} aria-label="Close"><X size={22} /></button>
            <h2><Route size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Best route</h2>
            {route.order.length ? (
              <>
                <p className="muted small">Starts at the earliest job, then always the closest next stop. About {route.km} km of driving.</p>
                <ol className="dt-route">{route.order.map((j) => <li key={j.id}><b>{j.customer_name}</b><small className="muted">{[j.start_time ? formatJobTime(j.start_time) : "", j.address].filter(Boolean).join(" · ")}</small></li>)}</ol>
              </>
            ) : <p className="muted">None of these jobs are on the map yet. Open the dashboard map once so their addresses get looked up.</p>}
            {route.unplaced.length > 0 && <p className="muted small">Not on the map yet: {route.unplaced.map((j) => j.customer_name).join(", ")}.</p>}
            {link && <a className="abtn" href={link} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Open in Google Maps</a>}
          </div>
        </div>
      )}
    </div>
  );
}

// Header button: create every sprinkler client's spring start-up or fall winterization in one go.
export function SeasonalVisits({ account, memory, onCreated }) {
  const [open, setOpen] = useState(false);
  const [visit, setVisit] = useState(SEASONAL[new Date().getMonth() >= 6 ? 1 : 0]);
  const [year, setYear] = useState(new Date().getMonth() >= 10 ? new Date().getFullYear() + 1 : new Date().getFullYear());
  const [list, setList] = useState(null);
  const [pick, setPick] = useState({});
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!open) return;
    setList(null);
    sprinklerClients(visit, year).then((r) => {
      setMsg(r.error || "");
      setList(r.list);
      setPick(Object.fromEntries(r.list.filter((c) => !c.already).map((c) => [c.id, true])));
    });
    const m = (memory || []).find((x) => x.name.toLowerCase() === visit.item.toLowerCase());
    setPrice(m && m.price !== "" && m.price != null ? String(m.price) : "");
  }, [open, visit, year, memory]);
  const chosen = (list || []).filter((c) => pick[c.id]);
  return (
    <>
      <button className="ghost-sm" onClick={() => setOpen(true)}><CalendarPlus size={15} /> Seasonal</button>
      {open && (
        <div className="dash-overlay" onClick={() => setOpen(false)}>
          <div className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Seasonal sprinkler visits">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setOpen(false)} aria-label="Close"><X size={22} /></button>
            <h2>Seasonal sprinkler visits</h2>
            <div className="segx">{SEASONAL.map((v) => <button key={v.key} className={visit.key === v.key ? "on" : ""} onClick={() => setVisit(v)}>{v.label}</button>)}</div>
            <div className="form-2" style={{ marginTop: 8 }}>
              <label className="field"><span>Season</span><input type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || year)} /></label>
              <label className="field"><span>Price each (before HST)</span><input type="number" inputMode="decimal" min="0" step="1" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Set price" /></label>
            </div>
            <p className="muted small">Everyone who&rsquo;s had sprinkler work with you. Anyone who already has a {visit.label.toLowerCase()} for {year} is left unticked.</p>
            {msg && <p className="auth-msg">{msg}</p>}
            {!list ? <Loader2 className="spin" /> : list.length === 0 ? <p className="muted">No sprinkler clients found yet.</p> : (
              <>
                <div className="row-actions" style={{ justifyContent: "flex-start" }}>
                  <button className="qb-mini" onClick={() => setPick(Object.fromEntries(list.map((c) => [c.id, true])))}>Tick all</button>
                  <button className="qb-mini" onClick={() => setPick({})}>Untick all</button>
                </div>
                <ul className="qb-lib">
                  {list.map((c) => (
                    <li key={c.id}>
                      <label className="dt-pick"><input type="checkbox" checked={!!pick[c.id]} onChange={(e) => setPick({ ...pick, [c.id]: e.target.checked })} />
                        <span className="grow"><b>{c.name}</b><span className="muted small">{[c.address, c.already ? `already has one for ${year}` : `last sprinkler job ${c.last}`].filter(Boolean).join(" · ")}</span></span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <button className="abtn" disabled={busy || !chosen.length} onClick={async () => {
              setBusy(true);
              const er = await createSeasonalJobs(account, visit, chosen, price);
              setBusy(false);
              if (er) return setMsg(er);
              setOpen(false);
              onCreated(chosen.length, visit.label);
            }}>{busy ? <Loader2 size={18} className="spin" /> : <><CalendarPlus size={18} /> Create {chosen.length} {visit.label.toLowerCase()}{chosen.length === 1 ? "" : "s"}</>}</button>
            <small className="muted">They go to &ldquo;To book&rdquo;. Drag them onto days, and each client gets a &ldquo;booked&rdquo; message once texting is connected.</small>
          </div>
        </div>
      )}
    </>
  );
}
