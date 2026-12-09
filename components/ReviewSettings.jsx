"use client";

// Settings → Reviews: automatic review requests after a job is done, and the private feedback that comes back.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Star, ExternalLink, Phone, MessageSquare, Check, Plus, Trash2, Undo2, AlertCircle, CheckCircle2 } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadReviewSettings, saveReviewSettings, loadReviewStats, loadFeedback, handleFeedback, googleLinkOk, linkOk, DELAYS, OTHER_SITES, REVIEW_DEFAULTS } from "@/lib/reviews";
import { loadServices } from "@/lib/quoteBuilder";
import { fill } from "@/lib/followups";
import { prettyPhone } from "@/lib/inbox";
import { SERVICE_BY_KEY } from "@/lib/services";

const smsHref = (phone) => `sms:${String(phone || "").replace(/[^\d+]/g, "")}`;
const telHref = (phone) => `tel:${String(phone || "").replace(/[^\d+]/g, "")}`;
const when = (d) => (d ? new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric" }) : "");

function Stars({ n, size = 15 }) {
  return <span className="rv-stars" aria-label={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={size} className={i <= n ? "on" : ""} />)}</span>;
}

export default function ReviewSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const params = useSearchParams();
  const [tab, setTab] = useState(params && params.get("tab") === "feedback" ? "feedback" : "setup");
  const [stats, setStats] = useState(null);
  useEffect(() => { if (allowed) loadReviewStats().then((r) => setStats(r.stats)); }, [allowed, tab]);
  if (!allowed) return <section className="panel"><p className="muted">Only owners and managers on a signed-in account can set up reviews.</p></section>;
  const att = (stats && stats.attention) || 0;
  return (
    <>
      <div className="seg rv-tabs">
        <button className={tab === "setup" ? "on" : ""} onClick={() => setTab("setup")}>Set up</button>
        <button className={tab === "feedback" ? "on" : ""} onClick={() => setTab("feedback")}>Feedback{att > 0 && <span className="rv-badge">{att}</span>}</button>
      </div>
      {stats && <Counts stats={stats} />}
      {tab === "setup" ? <Setup account={account} /> : <Feedback onChange={() => loadReviewStats().then((r) => setStats(r.stats))} />}
    </>
  );
}

function Counts({ stats }) {
  const [all, setAll] = useState(false);
  const s = (all ? stats.all : stats.month) || {};
  return (
    <section className="panel rv">
      <div className="rv-counts-head"><b>{all ? "All time" : "This month"}</b><button className="link rv-link" onClick={() => setAll(!all)}>{all ? "This month" : "All time"}</button></div>
      <div className="rv-counts">
        <div><b>{s.sent || 0}</b><small>sent</small></div>
        <div><b>{s.opened || 0}</b><small>opened</small></div>
        <div><b>{s.avg != null ? s.avg : "—"}</b><small>average stars</small></div>
        <div><b>{s.google || 0}</b><small>went to Google</small></div>
      </div>
    </section>
  );
}

function Setup({ account }) {
  const [s, setS] = useState(null);
  const [wasOn, setWasOn] = useState(false);
  const [ready, setReady] = useState(null);
  const [services, setServices] = useState([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    loadReviewSettings(account).then((r) => {
      if (r.error) { setMsg(r.error); return; }
      setS(r.s); setWasOn(!!r.s.on); setReady(r.ready);
    });
    loadServices(account).then((l) => setServices(l || []));
  }, [account]);
  const first = "Mary"; // sample client for the preview
  const preview = (t) => fill(t, { first, company: account.company.name || "your company", service: "spring start-up", link: `${typeof window !== "undefined" ? window.location.origin : ""}/review/…` });
  const googleOk = useMemo(() => s && googleLinkOk(s.google), [s]);
  if (!s) return <section className="panel">{msg ? <p className="auth-msg">{msg}</p> : <Loader2 className="spin" size={18} />}</section>;
  const set = (p) => setS({ ...s, ...p });
  const off = new Set(s.off_services || []);

  async function save() {
    if (s.on && !googleOk) { setMsg("Add your Google review link first (it should start with https://g.page/r/ or https://search.google.com/local/writereview)."); return; }
    const bad = (s.others || []).find((o) => o.url && !linkOk(o.url));
    if (bad) { setMsg(`The ${bad.name || "extra"} link doesn't look like a web address.`); return; }
    setBusy(true); setMsg("");
    const er = await saveReviewSettings(account, { ...s, others: (s.others || []).filter((o) => o.name && o.url) }, wasOn, ready);
    setBusy(false);
    if (er) { setMsg(er); return; }
    setWasOn(!!s.on);
    setMsg("Saved");
    setTimeout(() => setMsg(""), 2500);
  }

  return (
    <>
      <section className="panel rv">
        <h2>Your Google review link</h2>
        <label className="field"><span>Google review link</span><input inputMode="url" autoCapitalize="none" value={s.google} onChange={(e) => set({ google: e.target.value })} placeholder="https://g.page/r/…/review" /></label>
        {s.google && <p className={`rv-check ${googleOk ? "ok" : "no"}`}>{googleOk ? <><CheckCircle2 size={15} /> Looks like a Google review link. <a href={s.google} target="_blank" rel="noreferrer">Test it <ExternalLink size={13} /></a></> : <><AlertCircle size={15} /> That doesn&rsquo;t look like a Google review link.</>}</p>}
        <button className="link rv-link" onClick={() => setHelp(!help)}>{help ? "Hide" : "Find my link"}</button>
        {help && <ol className="rv-help">
          <li>On your phone or computer, open your Google Business Profile (search your business name on Google while signed in, or open the Google Business Profile app).</li>
          <li>Tap <b>Ask for reviews</b> (sometimes under <b>Read reviews</b> or <b>Customers</b>).</li>
          <li>Tap <b>Copy link</b> and paste it above. It usually starts with <b>https://g.page/r/</b>.</li>
        </ol>}
        <h3 className="rv-sub">Other review sites (optional)</h3>
        <p className="muted small">Shown as smaller buttons under the Google one.</p>
        {(s.others || []).map((o, i) => (
          <div key={i} className="rv-other">
            <select value={o.name} onChange={(e) => set({ others: s.others.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}>
              {[...new Set([...OTHER_SITES, o.name].filter(Boolean))].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <input inputMode="url" autoCapitalize="none" value={o.url} placeholder="https://…" onChange={(e) => set({ others: s.others.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
            <button className="icon-plain" aria-label="Remove" onClick={() => set({ others: s.others.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
        {(s.others || []).length < 3 && <button className="ghost slim" onClick={() => set({ others: [...(s.others || []), { name: OTHER_SITES.find((n) => !(s.others || []).some((o) => o.name === n)) || "Facebook", url: "" }] })}><Plus size={15} /> Add a site</button>}
      </section>

      <section className="panel rv">
        <h2>Automatic review requests</h2>
        <label className="toggle-row big"><input type="checkbox" checked={!!s.on} onChange={(e) => set({ on: e.target.checked })} /> Ask clients for a review when a job is marked done</label>
        {ready && !ready.sms && !ready.email && <p className="muted small rv-warn">Texting and email aren&rsquo;t connected yet, so requests will wait in <b>Automatic follow-ups → Coming up</b> for you to send from your phone.</p>}
        <label className="field"><span>Send it</span>
          <select value={s.delay_hours} onChange={(e) => set({ delay_hours: Number(e.target.value) })}>{DELAYS.map(([h, l]) => <option key={h} value={h}>{l} after the job is done</option>)}</select>
        </label>
        <p className="muted small">Only during your normal sending hours (Automatic follow-ups). Jobs marked done before you switch this on aren&rsquo;t asked.</p>
        <span className="rv-label">Ask after these services</span>
        <div className="rv-chips">
          {services.map((x) => <button key={x.key} className={off.has(x.key) ? "" : "on"} onClick={() => { const n = new Set(off); n.has(x.key) ? n.delete(x.key) : n.add(x.key); set({ off_services: [...n] }); }}>{!off.has(x.key) && <Check size={14} />} {x.label}</button>)}
        </div>
        <label className="toggle-row big"><input type="checkbox" checked={(s.gap_months ?? 6) > 0} onChange={(e) => set({ gap_months: e.target.checked ? 6 : 0 })} /> Don&rsquo;t ask the same client again for 6 months</label>
      </section>

      <section className="panel rv">
        <h2>The message</h2>
        <label className="field"><span>Text (or email if they have no mobile)</span><textarea rows={3} value={s.text} onChange={(e) => set({ text: e.target.value })} /></label>
        <p className="ms-bubble">{preview(s.text)}</p>
        <p className="muted small">{"{first}"} their first name · {"{company}"} your business · {"{service}"} the job · {"{link}"} their review page (added if you leave it out)</p>
        <label className="toggle-row big"><input type="checkbox" checked={s.remind !== false} onChange={(e) => set({ remind: e.target.checked })} /> One reminder 3 days later if they didn&rsquo;t open it</label>
        {s.remind !== false && <><label className="field"><span>Reminder</span><textarea rows={3} value={s.remind_text} onChange={(e) => set({ remind_text: e.target.value })} /></label><p className="ms-bubble">{preview(s.remind_text)}</p></>}
        <button className="ghost slim" onClick={() => set({ text: REVIEW_DEFAULTS.text, remind_text: REVIEW_DEFAULTS.remind_text })}>Reset wording</button>
      </section>

      <section className="panel rv">
        <h2>When someone isn&rsquo;t happy</h2>
        <p className="muted small">1–3 stars or &ldquo;call me&rdquo; puts a red badge on Settings → Reviews and a card in your Inbox.</p>
        <label className="toggle-row big"><input type="checkbox" checked={!!s.alert_text} onChange={(e) => set({ alert_text: e.target.checked })} /> Also text me</label>
        {s.alert_text && <label className="field"><span>My mobile</span><input inputMode="tel" value={s.alert_phone} onChange={(e) => set({ alert_phone: e.target.value })} placeholder="905-555-0100" /></label>}
        <p className="muted small">Everyone who opens the page can still tap the Google button, whatever they rate. That keeps you within Google&rsquo;s review rules. Never offer discounts or gifts for reviews.</p>
      </section>

      {msg && <p className={msg === "Saved" ? "auth-msg ok" : "auth-msg"}>{msg}</p>}
      <button className="primary rv-save" onClick={save} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : null} Save</button>
    </>
  );
}

function Feedback({ onChange }) {
  const [filter, setFilter] = useState("attention");
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [noting, setNoting] = useState(null);
  const [note, setNote] = useState("");
  const load = () => loadFeedback(filter).then((r) => { setList(r.list); setErr(r.error || ""); });
  useEffect(() => { setList(null); load(); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function done(r, undo) {
    const er = await handleFeedback(r.id, undo ? "" : note, undo);
    if (er) { setErr(er); return; }
    setNoting(null); setNote("");
    load(); onChange && onChange();
  }

  return (
    <section className="panel rv">
      <div className="seg rv-filter">
        {[["attention", "Needs attention"], ["all", "All"], ["five", "5 stars"]].map(([k, l]) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {err && <p className="auth-msg">{err}</p>}
      {!list ? <Loader2 className="spin" size={18} /> : !list.length ? (
        <p className="muted rv-empty">{filter === "attention" ? "Nothing needs your attention." : "No responses yet. They show up here when clients tap the stars."}</p>
      ) : (
        <ul className="rv-list">
          {list.map((r) => {
            const phone = r.call_phone || (r.client && r.client.phone) || "";
            const bad = (r.stars <= 3 || r.wants_call) && !r.handled_at;
            return (
              <li key={r.id} className={bad ? "bad" : ""}>
                <div className="rv-top"><Stars n={r.stars} /><span className="grow"><b>{(r.client && r.client.name) || "Client"}</b></span><small className="muted">{when(r.rated_at)}</small></div>
                <small className="muted">{r.service ? `${(SERVICE_BY_KEY[r.service] && SERVICE_BY_KEY[r.service].label) || r.service.replace(/_/g, " ")} · ` : ""}{r.job && r.job.scheduled_on ? `job on ${when(`${r.job.scheduled_on}T12:00`)}` : ""}</small>
                {r.comment && <p className="rv-comment">&ldquo;{r.comment}&rdquo;</p>}
                <div className="rv-tags">
                  {r.wants_call && <em className="rv-tag call">Wants a call</em>}
                  {r.clicked_google_at && <em className="rv-tag g">Clicked Google</em>}
                  {r.clicked_other && <em className="rv-tag">Clicked {r.clicked_other}</em>}
                  {r.handled_at && <em className="rv-tag ok">Handled {when(r.handled_at)}{r.handled_note ? `: ${r.handled_note}` : ""}</em>}
                </div>
                <div className="rv-acts">
                  {phone && <a className="ghost slim" href={telHref(phone)}><Phone size={15} /> Call</a>}
                  {phone && <a className="ghost slim" href={smsHref(phone)}><MessageSquare size={15} /> Text</a>}
                  {r.handled_at
                    ? <button className="ghost slim" onClick={() => done(r, true)}><Undo2 size={15} /> Not handled</button>
                    : noting === r.id
                      ? <span className="rv-note"><input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you did (optional)" /><button className="primary-sm" onClick={() => done(r)}>Done</button></span>
                      : <button className="ghost slim" onClick={() => { setNoting(r.id); setNote(""); }}><Check size={15} /> Mark handled</button>}
                </div>
                {phone && r.wants_call && <small className="muted">Call them at {prettyPhone(phone)}</small>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
