"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CloudRain, X, Loader2, ChevronLeft, ChevronRight, MessageSquare, Mail, Check, AlertTriangle, Send, Undo2, ArrowRight, CalendarDays, Inbox, CalendarClock,
} from "lucide-react";
import { addDays, span } from "@/lib/calendarMath";
import { nextDryDay, wet } from "@/lib/scheduling";
import {
  planRain, jobsOn, runningThrough, offDaysOf, nextWorkDay, groupByClient, fillRain, reach, shortDay, clock12, DAY_LETTERS, DAY_NAMES, RAIN_TEXT, RAIN_TEXT_NONE,
} from "@/lib/rainMath";
import { loadRainWindow, loadClients, saveRainDelay, recordRain, saveOffDays } from "@/lib/rainDelay";
import { smsHref, mailHref } from "@/lib/sales";
import { sendEmail } from "@/lib/email";

const UNDO_SECONDS = 10;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Rain delay: pick the day, choose where the jobs go, text the clients, save it all at once (with undo).
export default function RainDelay({ account, startDay, today, forecast, svcLabel, team, cal, ready, onClose, onSaved, onUndo }) {
  const company = account && account.company;
  const [stage, setStage] = useState(1);
  const [day, setDay] = useState(startDay && startDay >= today ? startDay : today);
  const [pickDate, setPickDate] = useState(false);
  const [jobs, setJobs] = useState(null);
  const [err, setErr] = useState("");
  const [picked, setPicked] = useState(new Set());
  const [mode, setMode] = useState("push");
  const [offDays, setOffDays] = useState(() => offDaysOf(cal));
  const [to, setTo] = useState("");
  const [text, setText] = useState(RAIN_TEXT);
  const [edited, setEdited] = useState(false);
  const [subject, setSubject] = useState(`Rain delay from ${(company && company.name) || "us"}`);
  const [clients, setClients] = useState(null);
  const [use, setUse] = useState({});
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { batch, moved, walk: [{ group, channel }], sent: Set }
  const [left, setLeft] = useState(0);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine !== false);
  const timer = useRef(null);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(timer.current); };
  }, []);

  // load the day (and the 3 months after it, for bumping)
  useEffect(() => {
    let live = true;
    setJobs(null); setErr("");
    loadRainWindow(day).then((r) => {
      if (!live) return;
      if (r.error) setErr(r.error);
      setJobs(r.jobs || []);
      setPicked(new Set(jobsOn(r.jobs || [], day).map((j) => j.id)));
    });
    setTo((t) => (t && t > day ? t : forecast ? nextDryDay(forecast, day, addDays) : nextWorkDay(day, offDays)));
    return () => { live = false; };
  }, [day]); // eslint-disable-line react-hooks/exhaustive-deps

  // the message follows the option until it's been edited
  useEffect(() => { if (!edited) setText(mode === "none" ? RAIN_TEXT_NONE : RAIN_TEXT); }, [mode, edited]);

  const dayJobs = useMemo(() => (jobs ? jobsOn(jobs, day) : []), [jobs, day]);
  const through = useMemo(() => (jobs ? runningThrough(jobs, day) : []), [jobs, day]);
  const plan = useMemo(() => (jobs ? planRain({ jobs, day, picked, mode, to, offDays }) : { moves: [], clashes: {} }), [jobs, day, picked, mode, to, offDays]);
  const groups = useMemo(() => groupByClient(plan.moves), [plan]);
  const crewName = (id) => ((team.find((t) => t.id === id) || {}).full_name || "").split(" ")[0];
  const crewOf = (j) => (j.crew_ids || []).map(crewName).filter(Boolean).join(", ");

  // clients for the texts
  useEffect(() => {
    if (stage !== 3) return;
    let live = true;
    loadClients(groups.map((g) => g.customer_id)).then((cs) => {
      if (!live) return;
      setClients(cs);
      setUse((u) => {
        const next = {};
        for (const g of groups) {
          const r = reach(cs[g.customer_id]);
          next[g.customer_id] = u[g.customer_id] || { sms: r.sms, email: !r.sms && r.email };
        }
        return next;
      });
    });
    return () => { live = false; };
  }, [stage, groups]);

  const toggle = (id) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleOff = (d) => {
    const n = offDays.includes(d) ? offDays.filter((x) => x !== d) : [...offDays, d].sort();
    if (n.length >= 7) return;
    setOffDays(n);
    saveOffDays(account, n);
  };
  const msgFor = (g) => fillRain(text, { group: g, client: clients && clients[g.customer_id], company, svcLabel });
  const chosen = groups.filter((g) => use[g.customer_id] && (use[g.customer_id].sms || use[g.customer_id].email));
  const nText = chosen.filter((g) => use[g.customer_id].sms).length;
  const nEmail = chosen.filter((g) => use[g.customer_id].email).length;
  const sendFor = (g, channel) => {
    const c = (clients && clients[g.customer_id]) || {};
    const body = msgFor(g);
    return channel === "sms"
      ? { channel: "sms", to: c.phone, body, jobs: g.moves.map((m) => m.job.id) }
      : { channel: "email", to: c.email, subject, body: `${(company && company.name) || ""}\n\n${body}`.trim(), jobs: g.moves.map((m) => m.job.id) };
  };

  async function save() {
    if (!plan.moves.length) return;
    setBusy(true); setErr("");
    const textsQueued = !!(ready && ready.sms);
    const queued = textsQueued ? chosen.filter((g) => use[g.customer_id].sms).map((g) => sendFor(g, "sms")) : [];
    const { result, error } = await saveRainDelay(plan.moves, queued, "queue");
    if (error) { setBusy(false); setErr(error); return; }
    const batch = result.batch;
    // emails straight from the app when email is connected
    const emailedNow = new Set();
    if (ready && ready.email) {
      const sends = [];
      for (const g of chosen.filter((x) => use[x.customer_id].email)) {
        const s = sendFor(g, "email");
        const r = await sendEmail({ to: s.to, subject, text: msgFor(g) });
        if (!r.error) { sends.push(s); emailedNow.add(g.customer_id); }
      }
      if (sends.length) await recordRain(batch, sends, "device");
    }
    // the rest go out from the phone, one by one
    const walk = [];
    for (const g of chosen) {
      if (use[g.customer_id].sms && !textsQueued) walk.push({ group: g, channel: "sms" });
      if (use[g.customer_id].email && !emailedNow.has(g.customer_id)) walk.push({ group: g, channel: "email" });
    }
    setBusy(false);
    setDone({ batch, moved: result.moved, walk, sent: new Set(), texted: queued.length, emailed: emailedNow.size });
    onSaved && onSaved(batch, plan.moves.length);
    setLeft(UNDO_SECONDS);
    clearInterval(timer.current);
    timer.current = setInterval(() => setLeft((n) => { if (n <= 1) { clearInterval(timer.current); return 0; } return n - 1; }), 1000);
  }
  async function undo() {
    setBusy(true);
    const er = await onUndo(done.batch);
    setBusy(false);
    if (er) { setErr(er); return; }
    onClose();
  }
  function opened(i) {
    const it = done.walk[i];
    setDone((d) => ({ ...d, sent: new Set([...d.sent, i]) }));
    recordRain(done.batch, [sendFor(it.group, it.channel)], "device").then((er) => er && setErr(er));
  }

  const title = <h2><CloudRain size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Rain delay</h2>;
  const dayChip = (d, label) => <button type="button" className={day === d && !pickDate ? "on" : ""} onClick={() => { setPickDate(false); setDay(d); }}>{label}</button>;
  const f = forecast && forecast[day];

  return (
    <div className="dash-overlay" onClick={done ? undefined : onClose}>
      <div className="dash-sheet glass rd-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Rain delay">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        {title}
        {!done && <ol className="rd-steps" aria-label="Steps">{["Day", "Move to", "Message"].map((s, i) => <li key={s} className={stage === i + 1 ? "on" : stage > i + 1 ? "past" : ""}>{s}</li>)}</ol>}
        {!online && !done && <p className="auth-msg">You&rsquo;re offline. Moving jobs needs a connection, so connect and try again. Nothing has changed yet.</p>}

        {/* ---------- 1: the day ---------- */}
        {!done && stage === 1 && (
          <>
            <div className="segx rd-days" role="tablist">
              {dayChip(today, "Today")}
              {dayChip(addDays(today, 1), "Tomorrow")}
              <button type="button" className={pickDate || (day !== today && day !== addDays(today, 1)) ? "on" : ""} onClick={() => setPickDate(true)}><CalendarDays size={14} /> Pick a date</button>
            </div>
            {(pickDate || (day !== today && day !== addDays(today, 1))) && (
              <label className="field"><span>Day</span><input type="date" value={day} min={today} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
            )}
            <p className="muted small rd-when">{DAY_NAMES[new Date(`${day}T12:00:00`).getDay()]}, {shortDay(day).split(" ").slice(1).join(" ")}{f ? ` · ${f.rain}% rain${f.mm ? ` · ${f.mm} mm` : ""}` : ""}{f && wet(f) ? " 🌧" : ""}</p>
            {!jobs ? <div className="center-pad"><Loader2 className="spin" /></div> : !dayJobs.length ? (
              <p className="muted center-pad">Nothing booked that day.</p>
            ) : (
              <>
                <p className="muted small">Untick any job that&rsquo;s still going ahead (indoor work, for example).</p>
                <ul className="jp-list rd-jobs">
                  {dayJobs.map((j) => (
                    <li key={j.id}>
                      <label className="rd-job">
                        <input type="checkbox" checked={picked.has(j.id)} onChange={() => toggle(j.id)} />
                        <span className="grow"><b>{j.customer_name || "Job"}</b>
                          <small className="muted">{[j.start_time ? clock12(j.start_time) : "No time", svcLabel(j.service), crewOf(j)].filter(Boolean).join(" · ")}</small>
                          {j.address && <small className="muted rd-addr">{j.address}</small>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {through.length > 0 && <p className="muted small">{plural(through.length, "multi-day job")} started earlier and run{through.length === 1 ? "s" : ""} through this day ({through.map((j) => j.customer_name).join(", ")}). Drag {through.length === 1 ? "it" : "them"} yourself if needed.</p>}
            <div className="cf-actions">
              <button className="abtn" disabled={!picked.size} onClick={() => setStage(2)}>Next: where they go <ChevronRight size={18} /></button>
            </div>
          </>
        )}

        {/* ---------- 2: where they move ---------- */}
        {!done && stage === 2 && (
          <>
            <div className="rd-opts" role="radiogroup">
              <label className={`rd-opt${mode === "push" ? " on" : ""}`}>
                <input type="radio" name="rdm" checked={mode === "push"} onChange={() => setMode("push")} />
                <span className="grow"><b><CalendarClock size={15} /> Push everything forward one work day</b>
                  <small className="muted">Jobs already booked after them move down the line so nobody&rsquo;s double-booked. Times and crew stay the same.</small></span>
              </label>
              {mode === "push" && (
                <div className="rd-off">
                  <span className="muted small">Days off (skipped)</span>
                  <div className="rd-dow">{DAY_LETTERS.map((l, i) => <button type="button" key={i} className={offDays.includes(i) ? "on" : ""} aria-pressed={offDays.includes(i)} aria-label={DAY_NAMES[i]} onClick={() => toggleOff(i)}>{l}</button>)}</div>
                </div>
              )}
              <label className={`rd-opt${mode === "one" ? " on" : ""}`}>
                <input type="radio" name="rdm" checked={mode === "one"} onChange={() => setMode("one")} />
                <span className="grow"><b><CalendarDays size={15} /> Move all to one day</b><small className="muted">Keeps their times.</small></span>
              </label>
              {mode === "one" && (
                <div className="rd-off">
                  <label className="field"><span>New day</span><input type="date" value={to} min={addDays(day, 1)} onChange={(e) => setTo(e.target.value)} /></label>
                  {forecast && forecast[to] && <small className="muted">{forecast[to].rain}% chance of rain that day{forecast[to].mm ? ` (${forecast[to].mm} mm)` : ""}.</small>}
                </div>
              )}
              <label className={`rd-opt${mode === "none" ? " on" : ""}`}>
                <input type="radio" name="rdm" checked={mode === "none"} onChange={() => setMode("none")} />
                <span className="grow"><b><Inbox size={15} /> Leave unscheduled</b><small className="muted">They go to the To book list for you to drag back on.</small></span>
              </label>
            </div>

            <h3 className="card-label rd-h">{plural(plan.moves.length, "job")} will move</h3>
            <ul className="jp-list rd-preview">
              {plan.moves.map((m) => (
                <li key={m.job.id}>
                  <span className="grow"><span className="rd-nm"><b>{m.job.customer_name || "Job"}</b>{m.bumped && <em className="rd-bump">Bumped</em>}</span>
                    <small className="muted">{shortDay(m.job.scheduled_on)} <ArrowRight size={12} style={{ verticalAlign: -2 }} /> {m.to ? `${shortDay(m.to)}${span({ ...m.job, ...m.patch }).days > 1 ? ` – ${shortDay(span({ ...m.job, ...m.patch }).end)}` : ""}` : "To book"}{m.patch.start_time && m.to ? ` · ${clock12(m.patch.start_time)}` : ""}{crewOf(m.job) ? ` · ${crewOf(m.job)}` : ""}</small>
                    {plan.clashes[m.job.id] && <small className="rd-warn"><AlertTriangle size={13} /> Crew also booked on {plan.clashes[m.job.id].slice(0, 2).map((o) => o.customer_name).join(", ")}{plan.clashes[m.job.id].length > 2 ? "…" : ""}</small>}
                  </span>
                </li>
              ))}
            </ul>
            {Object.keys(plan.clashes).length > 0 && <p className="muted small">You can still go ahead. The warnings are just so you know.</p>}
            <div className="cf-actions">
              <button className="ghost-sm" onClick={() => setStage(1)}><ChevronLeft size={16} /> Back</button>
              <button className="abtn" disabled={!plan.moves.length} onClick={() => { setAt(0); setStage(3); }}>Next: message clients <ChevronRight size={18} /></button>
            </div>
          </>
        )}

        {/* ---------- 3: the message ---------- */}
        {!done && stage === 3 && (
          <>
            {!groups.length ? <p className="muted">None of these jobs are linked to a client, so there&rsquo;s no one to text.</p> : !clients ? <div className="center-pad"><Loader2 className="spin" /></div> : (
              <>
                <label className="field"><span>Message</span>
                  <textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }} spellCheck />
                </label>
                <small className="muted rd-tokens">The {"{}"} parts fill in for each client.{edited && <> <button type="button" className="link small" onClick={() => setEdited(false)}>Reset</button></>}</small>

                <div className="rd-prev">
                  <div className="rd-prev-head">
                    <button className="icon-plain" disabled={at === 0} onClick={() => setAt(at - 1)} aria-label="Previous client"><ChevronLeft size={20} /></button>
                    <b className="grow">{(clients[groups[at].customer_id] || {}).name || groups[at].name}<small className="muted"> · {at + 1} of {groups.length}</small></b>
                    <button className="icon-plain" disabled={at >= groups.length - 1} onClick={() => setAt(at + 1)} aria-label="Next client"><ChevronRight size={20} /></button>
                  </div>
                  <p className="rd-bubble">{msgFor(groups[at])}</p>
                </div>

                <ul className="jp-list rd-who">
                  {groups.map((g, i) => {
                    const c = clients[g.customer_id];
                    const r = reach(c);
                    const u = use[g.customer_id] || {};
                    return (
                      <li key={g.customer_id} className={i === at ? "on" : ""}>
                        <button type="button" className="rd-name" onClick={() => setAt(i)}>{(c && c.name) || g.name}{g.moves.length > 1 && <small className="muted"> · {g.moves.length} jobs, one message</small>}</button>
                        <label className={`cf-ch${r.sms ? "" : " off"}`}>
                          <input type="checkbox" checked={!!u.sms} disabled={!r.sms} onChange={(e) => setUse({ ...use, [g.customer_id]: { ...u, sms: e.target.checked } })} />
                          <MessageSquare size={15} /><span className="grow">Text</span>{!r.sms && <small className="muted">{r.smsWhy}</small>}
                          {!r.sms && r.smsWhy === "No phone on file" && c && <Link className="link small" href={`/customers/${c.id}`}>Add</Link>}
                        </label>
                        <label className={`cf-ch${r.email ? "" : " off"}`}>
                          <input type="checkbox" checked={!!u.email} disabled={!r.email} onChange={(e) => setUse({ ...use, [g.customer_id]: { ...u, email: e.target.checked } })} />
                          <Mail size={15} /><span className="grow">Email</span>{!r.email && <small className="muted">{r.emailWhy}</small>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
                {nEmail > 0 && <label className="field"><span>Email subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>}
                <p className="muted small">
                  {nText > 0 && (ready && ready.sms ? `${plural(nText, "text")} go${nText === 1 ? "es" : ""} out a minute after you save. ` : "After saving, your phone’s Messages app opens for each client with the text filled in. ")}
                  {nEmail > 0 && (ready && ready.email ? "Emails send straight from the app." : "Emails open in your Mail app, one by one.")}
                </p>
              </>
            )}
            {plan.moves.length - groups.reduce((n, g) => n + g.moves.length, 0) > 0 && <p className="muted small">{plural(plan.moves.length - groups.reduce((n, g) => n + g.moves.length, 0), "job")} with no client linked will just move.</p>}
            <div className="cf-actions">
              <button className="ghost-sm" onClick={() => setStage(2)} disabled={busy}><ChevronLeft size={16} /> Back</button>
              <button className="abtn" disabled={busy || !online || !plan.moves.length} onClick={save}>
                {busy ? <Loader2 size={18} className="spin" /> : <Check size={18} />} {chosen.length ? (ready && ready.sms && nText ? `Move jobs and send to all (${chosen.length})` : "Move jobs and text clients") : `Move ${plural(plan.moves.length, "job")}`}
              </button>
            </div>
          </>
        )}

        {/* ---------- done ---------- */}
        {done && (
          <>
            <p className="rd-done"><Check size={18} /> Moved {plural(done.moved, "job")}.{done.texted ? ` ${plural(done.texted, "text")} on the way.` : ""}{done.emailed ? ` ${plural(done.emailed, "email")} sent.` : ""}</p>
            {left > 0 && (
              <div className="cal-undo rd-undo" role="status">
                <span className="grow">Changed your mind? {left}s{done.texted ? ". Texts that already went out can't be unsent." : ""}</span>
                <button onClick={undo} disabled={busy}><Undo2 size={15} /> Undo</button>
              </div>
            )}
            {done.walk.length > 0 && (() => {
              const next = done.walk.findIndex((_, i) => !done.sent.has(i));
              return (
                <>
                  {next >= 0 ? (() => {
                    const it = done.walk[next];
                    const c = (clients && clients[it.group.customer_id]) || {};
                    const first = String(c.name || it.group.name || "client").split(" ")[0];
                    const s = sendFor(it.group, it.channel);
                    const label = `${done.sent.size ? "Next: " : ""}${it.channel === "sms" ? "Text" : "Email"} ${first} (${next + 1} of ${done.walk.length})`;
                    return (
                      <a className="abtn rd-walk" href={it.channel === "sms" ? smsHref(s.to, s.body) : mailHref(s.to, subject, s.body)} onClick={() => opened(next)}>
                        {it.channel === "sms" ? <MessageSquare size={18} /> : <Mail size={18} />} {label}
                      </a>
                    );
                  })() : <p className="muted">Everyone&rsquo;s been messaged.</p>}
                  <ul className="jp-list rd-walklist">
                    {done.walk.map((it, i) => (
                      <li key={i} className={done.sent.has(i) ? "sent" : ""}>
                        {it.channel === "sms" ? <MessageSquare size={14} /> : <Mail size={14} />}
                        <span className="grow">{((clients && clients[it.group.customer_id]) || {}).name || it.group.name}</span>
                        {done.sent.has(i) ? <Check size={16} className="cf-done" /> : <small className="muted">Not yet</small>}
                      </li>
                    ))}
                  </ul>
                </>
              );
            })()}
            <div className="cf-actions"><button className={done.walk.length && done.sent.size < done.walk.length ? "ghost-sm" : "abtn"} onClick={onClose}>{done.walk.length && done.sent.size < done.walk.length ? "Finish later" : <><Send size={16} /> Done</>}</button></div>
          </>
        )}
        {err && <p className="auth-msg">{err}</p>}
      </div>
    </div>
  );
}
