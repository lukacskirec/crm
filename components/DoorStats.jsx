"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, DoorOpen, MessageCircle, Trophy, Percent, DollarSign, Flame, Clock, MapPin, Crown } from "lucide-react";
import { useAccount } from "@/components/AppShell";
import { loadDoorData, stats, PERIODS } from "@/lib/doorStats";
import { money } from "@/lib/pricing";

const MEDAL = ["#facc15", "#cbd5e1", "#f59e0b"];
const initials = (n) => (n || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const hourLabel = (h) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`);

function Count({ value, money: isMoney }) {
  // counts up when the number changes
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const from = 0;
    let raf;
    const tick = (t) => {
      const p = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(from + (value - from) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{isMoney ? money(Math.round(shown)) : Math.round(shown).toLocaleString()}</>;
}

export default function DoorStats() {
  const account = useAccount();
  const [data, setData] = useState(null);
  const [period, setPeriod] = useState("week");

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    loadDoorData(account).then(setData);
  }, [account]);

  const s = useMemo(() => (data ? stats(data.pins, data.team, period) : null), [data, period]);

  if (!account || (account.mode === "cloud" && !s)) return <div className="auth"><Loader2 className="spin" /></div>;
  if (account.mode !== "cloud") return <div className="page"><section className="panel"><p className="muted">Sign in to see door stats.</p></section></div>;

  const me = account.user && account.user.id;
  const top = s.people.slice(0, 3);
  const podium = [top[1], top[0], top[2]];
  const maxHour = Math.max(1, ...s.hours.map((h) => h.talks));
  const best = [...s.hours].sort((a, b) => b.sales - a.sales || b.talks - a.talks)[0];
  const maxDay = Math.max(1, ...s.days.map((d) => d.doors));
  const maxSales = Math.max(1, ...s.people.map((p) => p.sales));
  const workHours = s.hours.filter((h) => h.h >= 8 && h.h <= 21);

  return (
    <div className="page ds">
      <header className="page-top">
        <h1 className="grow">Door stats</h1>
        <Link href="/doors?heat=1" className="ghost slim ds-heat"><Flame size={15} /> Heat map</Link>
      </header>
      <div className="segx ds-periods">
        {PERIODS.map((p) => <button key={p.key} className={period === p.key ? "on" : ""} onClick={() => setPeriod(p.key)}>{p.label}</button>)}
      </div>

      <div className="ds-cards" key={period}>
        <div className="ds-card c1"><DoorOpen size={18} /><b><Count value={s.total.doors} /></b><span>doors knocked</span></div>
        <div className="ds-card c2"><MessageCircle size={18} /><b><Count value={s.total.talks} /></b><span>conversations</span></div>
        <div className="ds-card c3"><Trophy size={18} /><b><Count value={s.total.sales} /></b><span>sales</span></div>
        <div className="ds-card c4"><Percent size={18} /><b><Count value={s.total.close} />%</b><span>close rate</span></div>
        <div className="ds-card c5 wide"><DollarSign size={18} /><b><Count value={s.total.revenue} money /></b><span>sold at the door</span></div>
      </div>

      {s.people.length === 0 ? (
        <section className="panel empty-state">
          <MapPin size={28} />
          <b>No doors knocked {period === "today" ? "today" : "in this period"} yet</b>
          <p className="muted small">Every pin you drop on the door-to-door map counts here.</p>
          <Link href="/doors" className="primary">Open the map</Link>
        </section>
      ) : (
        <>
          <section className="panel ds-podium-wrap">
            <h2><Crown size={18} /> Leaderboard</h2>
            <div className="ds-podium">
              {podium.map((p, i) => {
                const place = i === 1 ? 1 : i === 0 ? 2 : 3;
                if (!p) return <div key={i} className="ds-step empty" />;
                return (
                  <div key={p.id} className={`ds-step p${place}`} style={{ animationDelay: `${place * 120}ms` }}>
                    <div className="ds-avatar" style={{ "--m": MEDAL[place - 1] }}>
                      {initials(p.name)}
                      <span className="ds-medal">{place}</span>
                    </div>
                    <b>{p.name.split(" ")[0]}{p.id === me ? " (you)" : ""}</b>
                    <em>{p.sales} sale{p.sales === 1 ? "" : "s"}</em>
                    <div className="ds-block"><span>{place}</span></div>
                  </div>
                );
              })}
            </div>
            <ol className="ds-rank">
              {s.people.map((p, i) => (
                <li key={p.id} className={p.id === me ? "me" : ""}>
                  <span className="ds-pos">{i + 1}</span>
                  <span className="ds-who"><b>{p.name}</b><em>{p.doors} doors · {p.talks} talks · {p.close}% close</em></span>
                  <span className="ds-bar"><i style={{ width: `${(p.sales / maxSales) * 100}%` }} /></span>
                  <span className="ds-num"><b>{p.sales}</b><em>{money(p.revenue)}</em></span>
                </li>
              ))}
            </ol>
          </section>

          <section className="panel">
            <h2><Clock size={18} /> When people say yes</h2>
            {best && best.sales > 0 && <p className="muted small">Most sales come around <b>{hourLabel(best.h)}m</b>. Knock then.</p>}
            <div className="ds-hours">
              {workHours.map((h) => (
                <div key={h.h} className={best && h.h === best.h && best.sales > 0 ? "best" : ""} title={`${h.talks} talks, ${h.sales} sales`}>
                  <span className="ds-col"><i className="t" style={{ height: `${(h.talks / maxHour) * 100}%` }} /><i className="s" style={{ height: `${(h.sales / maxHour) * 100}%` }} /></span>
                  <small>{hourLabel(h.h)}</small>
                </div>
              ))}
            </div>
            <p className="ds-legend"><i className="t" /> conversations <i className="s" /> sales</p>
          </section>

          <section className="panel">
            <h2>Last 14 days</h2>
            <div className="ds-days">
              {s.days.map((d) => (
                <div key={d.day.toISOString()} title={`${d.doors} doors, ${d.sales} sales`}>
                  <span className="ds-col"><i className="t" style={{ height: `${(d.doors / maxDay) * 100}%` }} /></span>
                  {d.sales > 0 && <b className="ds-dot">{d.sales}</b>}
                  <small>{d.day.toLocaleDateString("en-CA", { weekday: "narrow" })}</small>
                </div>
              ))}
            </div>
            <p className="ds-legend"><i className="t" /> doors knocked · green number = sales that day</p>
          </section>
        </>
      )}
    </div>
  );
}
