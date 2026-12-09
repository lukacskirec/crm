"use client";

import { useEffect, useState } from "react";
import { Loader2, Check, BellRing, BellOff } from "lucide-react";
import { loadRemindPage, saveRemindPrefs, CLIENT_TIMES } from "@/lib/followups";

// The page a client opens from "Change how we remind you": pick when to get appointment reminders, or stop them.
export default function RemindPage({ code }) {
  const [page, setPage] = useState(undefined);
  const [times, setTimes] = useState([]);
  const [mode, setMode] = useState("default");
  const [stopAll, setStopAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    loadRemindPage(code).then(({ page: p, error }) => {
      if (error || !p) { setPage(null); return; }
      setPage(p);
      const pr = p.prefs || {};
      setMode(pr.mode || "default");
      setTimes(Array.isArray(pr.times) ? pr.times : []);
      setStopAll(!!p.no_auto);
    });
  }, [code]);

  async function save() {
    setBusy(true); setMsg("");
    const er = await saveRemindPrefs(code, { mode: stopAll ? "none" : mode, times, stop_all: stopAll });
    setBusy(false);
    setMsg(er || "Saved. Thanks!");
  }

  if (page === undefined) return <div className="rp"><Loader2 className="spin" /></div>;
  if (!page) return <div className="rp"><div className="rp-card glass"><h1>Reminders</h1><p className="muted">This link has expired. Text or call us to change your reminders.</p></div></div>;
  const toggle = (k) => { setMode("custom"); setTimes(times.includes(k) ? times.filter((x) => x !== k) : [...times, k]); };
  return (
    <div className="rp">
      <div className="rp-card glass">
        <p className="rp-co">{page.company}</p>
        <h1>Hi {page.first || "there"}, when should we remind you?</h1>
        {page.next && page.next.date && <p className="muted">Your next visit: {new Date(`${page.next.date}T12:00:00`).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}{page.next.time ? ` at ${new Date(`2000-01-01T${page.next.time}`).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}` : ""}</p>}
        <div className={`rp-opts${stopAll ? " off" : ""}`}>
          <label className="rp-opt"><input type="radio" name="m" checked={mode === "default" && !stopAll} onChange={() => { setMode("default"); setStopAll(false); }} /> <span><b>Whatever {page.company} usually does</b></span></label>
          <label className="rp-opt"><input type="radio" name="m" checked={mode === "custom" && !stopAll} onChange={() => { setMode("custom"); setStopAll(false); }} /> <span><b>Let me pick</b></span></label>
          {mode === "custom" && !stopAll && (
            <div className="rp-times">{CLIENT_TIMES.map(([k, l]) => <button type="button" key={k} className={times.includes(k) ? "on" : ""} onClick={() => toggle(k)}>{times.includes(k) && <Check size={15} />} {l}</button>)}</div>
          )}
          <label className="rp-opt"><input type="radio" name="m" checked={mode === "none" && !stopAll} onChange={() => { setMode("none"); setStopAll(false); }} /> <span><b><BellOff size={15} /> No appointment reminders</b></span></label>
        </div>
        <label className="toggle-row big"><input type="checkbox" checked={stopAll} onChange={(e) => setStopAll(e.target.checked)} /> Stop all automatic messages from {page.company}</label>
        {msg && <p className={/Saved/.test(msg) ? "rp-ok" : "auth-msg"}>{msg}</p>}
        <button className="abtn" disabled={busy || (mode === "custom" && !stopAll && !times.length)} onClick={save}>{busy ? <Loader2 className="spin" size={18} /> : <BellRing size={18} />} Save</button>
      </div>
    </div>
  );
}
