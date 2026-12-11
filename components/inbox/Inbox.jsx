"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Loader2, Search, X, ArrowLeft, Phone, Archive, ArchiveRestore, MailOpen, Mail, UserPlus, Link2, CalendarDays, MessageCircle, Copy, Check, ShieldOff, ChevronRight, PhoneMissed, Sparkles, Siren,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager } from "@/components/AppShell";
import ClientMessages from "@/components/ClientMessages";
import { AiBar } from "@/components/inbox/AiBar";
import ReviewAlertCard from "@/components/inbox/ReviewAlertCard";
import NewLeadsCard from "@/components/inbox/NewLeadsCard";
import { textingReady } from "@/lib/sms";
import { ACTIVE_JOB } from "@/lib/clients";
import { copyText } from "@/lib/copy";
import {
  loadInbox, markThread, archiveThread, linkNumber, loadNumberThread, searchClients, createClient, loadSmsNumber, saveSmsNumber, webhookUrl,
  prettyPhone, toE164, whenShort, filterThreads, preview, INBOX_READ,
} from "@/lib/inbox";

const FILTERS = [["all", "All"], ["unread", "Unread"], ["reply", "Needs reply"], ["missed", "Missed calls"], ["optout", "Opted out"], ["archived", "Archived"]];
const SWIPE = 216; // px of actions behind a row
const nice = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });

export default function Inbox() {
  const account = useAccount();
  const router = useRouter();
  const params = useSearchParams();
  const open = params.get("t") || "";
  const cloud = account && account.mode === "cloud" && account.company;
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [f, setF] = useState("all");
  const [ready, setReady] = useState(null);
  const [menu, setMenu] = useState(null);
  const [wide, setWide] = useState(false);
  const qRef = useRef("");
  const timer = useRef(null);

  const load = useCallback(async () => {
    const r = await loadInbox(qRef.current);
    setErr(r.error || "");
    // "Wants to reschedule / rebook" from replies to automatic reminders (database update 050)
    const ids = r.list.filter((t) => t.customer_id).map((t) => t.customer_id);
    const { data: fl } = ids.length ? await supabase.from("customers").select("id, followup_flag").in("id", ids.slice(0, 300)).not("followup_flag", "is", null) : { data: [] };
    const flags = Object.fromEntries((fl || []).map((x) => [x.id, x.followup_flag]));
    setList(r.list.map((t) => (flags[t.customer_id] ? { ...t, flag: flags[t.customer_id] } : t)));
  }, []);
  useEffect(() => { if (cloud) { load(); textingReady(account).then(setReady); } }, [cloud]); // eslint-disable-line react-hooks/exhaustive-deps
  // search as you type (a little after you stop)
  useEffect(() => {
    qRef.current = q;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => cloud && load(), 300);
    return () => clearTimeout(timer.current);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  // live: a new text (or a status change) refreshes the list
  useEffect(() => {
    if (!cloud) return;
    let t = null;
    const ch = supabase.channel(`inbox-${account.company.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `company_id=eq.${account.company.id}` }, () => { clearTimeout(t); t = setTimeout(load, 250); })
      .subscribe();
    const onRead = () => load();
    window.addEventListener(INBOX_READ, onRead);
    return () => { clearTimeout(t); supabase.removeChannel(ch); window.removeEventListener(INBOX_READ, onRead); };
  }, [cloud]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 900px)");
    const set = () => setWide(mq.matches);
    set(); mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  const shown = useMemo(() => filterThreads(list || [], f), [list, f]);
  const counts = useMemo(() => ({ unread: filterThreads(list || [], "unread").length, reply: filterThreads(list || [], "reply").length }), [list]);
  const current = (list || []).find((t) => t.thread_key === open) || null;
  const go = (key) => router.push(key ? `/inbox?t=${encodeURIComponent(key)}` : "/inbox");

  async function act(kind, t) {
    setMenu(null);
    const er = kind === "read" ? await markThread(t.thread_key, true) : kind === "unread" ? await markThread(t.thread_key, false)
      : kind === "archive" ? await archiveThread(t.thread_key, true) : kind === "unarchive" ? await archiveThread(t.thread_key, false) : null;
    if (er) setErr(er);
    load();
  }

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><h1>Inbox</h1><p className="auth-msg">Sign in to see your texts.</p></div>;

  const listView = (
    <div className="ib-listcol">
      <header className="page-top ib-top">
        <h1 className="grow">Inbox</h1>
        {counts.unread > 0 && <span className="ib-unread-pill">{counts.unread} unread</span>}
      </header>
      {ready === false && <SetupCard account={account} />}
      <NewLeadsCard account={account} />
      <ReviewAlertCard account={account} />
      <label className="search-box ib-search">
        <Search size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names, numbers or messages" inputMode="search" aria-label="Search texts" />
        {q && <button className="icon-plain" onClick={() => setQ("")} aria-label="Clear search"><X size={16} /></button>}
      </label>
      <div className="ib-filters" role="tablist">
        {FILTERS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={f === k} className={f === k ? "on" : ""} onClick={() => setF(k)}>
            {l}{k === "unread" && counts.unread ? ` · ${counts.unread}` : ""}{k === "reply" && counts.reply ? ` · ${counts.reply}` : ""}
          </button>
        ))}
      </div>
      {err && <p className="auth-msg">{err}</p>}
      {!list ? <div className="center-pad"><Loader2 className="spin" /></div> : !shown.length ? (
        <p className="muted center-pad ib-empty">
          {q ? "Nothing matches that search." : f === "all" ? (ready === false ? "No texts yet. Once texting is connected, every conversation shows up here." : "No texts yet. When a client texts your business number, it shows up here.") : "Nothing here."}
        </p>
      ) : (
        <ul className="ib-list">
          {shown.map((t) => <Row key={t.thread_key} t={t} on={t.thread_key === open} onOpen={() => go(t.thread_key)} onMenu={() => setMenu(t)} onAct={(k) => act(k, t)} />)}
        </ul>
      )}
    </div>
  );

  const threadView = open ? (
    <Thread key={open} account={account} threadKey={open} summary={current} wide={wide} onBack={() => go("")} onChanged={load}
      onLinked={(id) => { load(); go(id); }} />
  ) : wide ? <div className="ib-pick muted"><MessageCircle size={28} /><p>Pick a conversation</p></div> : null;

  return (
    <div className={`page ib${wide ? " wide" : ""}${open && !wide ? " thread-open" : ""}`}>
      {wide ? <div className="ib-split">{listView}<div className="ib-threadcol">{threadView}</div></div> : open ? threadView : listView}
      {menu && (
        <div className="dash-overlay" onClick={() => setMenu(null)}>
          <div className="dash-sheet glass ib-menu" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Conversation options">
            <div className="grab" />
            <p className="ib-menu-who">{menu.name || prettyPhone(menu.phone)}</p>
            {menu.unread > 0 ? <button className="chat-act" onClick={() => act("read", menu)}><MailOpen size={18} /> Mark read</button>
              : <button className="chat-act" onClick={() => act("unread", menu)}><Mail size={18} /> Mark unread</button>}
            {menu.archived ? <button className="chat-act" onClick={() => act("unarchive", menu)}><ArchiveRestore size={18} /> Move back to Inbox</button>
              : <button className="chat-act" onClick={() => act("archive", menu)}><Archive size={18} /> Archive</button>}
            {menu.phone && <a className="chat-act" href={`tel:${String(menu.phone).replace(/[^\d+]/g, "")}`}><Phone size={18} /> Call</a>}
            <button className="chat-act" onClick={() => setMenu(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// one conversation in the list: tap to open, swipe left for actions, press and hold for the menu
function Row({ t, on, onOpen, onMenu, onAct }) {
  const [dx, setDx] = useState(0);
  const st = useRef(null);
  const down = (e) => {
    if (e.button != null && e.button !== 0) return;
    st.current = { x: e.clientX, y: e.clientY, base: dx, moved: false, swiping: false, press: setTimeout(() => { if (st.current && !st.current.moved) { st.current.pressed = true; if (navigator.vibrate) navigator.vibrate(10); onMenu(); } }, 480) };
  };
  const move = (e) => {
    const s = st.current;
    if (!s) return;
    const mx = e.clientX - s.x; const my = e.clientY - s.y;
    if (!s.moved && Math.hypot(mx, my) > 8) { s.moved = true; clearTimeout(s.press); s.swiping = Math.abs(mx) > Math.abs(my); }
    if (s.swiping) setDx(Math.max(-SWIPE, Math.min(0, s.base + mx)));
  };
  const up = () => {
    const s = st.current;
    st.current = null;
    if (!s) return;
    clearTimeout(s.press);
    if (s.pressed) return;
    if (s.swiping) { setDx(dx < -SWIPE / 3 ? -SWIPE : 0); return; }
    if (!s.moved) { if (dx) setDx(0); else onOpen(); }
  };
  const optedOut = t.sms_consent === "no";
  const name = t.name || (t.customer_id ? "Client" : "Unknown number");
  return (
    <li className={`ib-row${on ? " on" : ""}${t.unread ? " unread" : ""}`}>
      <div className={`ib-actions${dx ? " show" : ""}`} aria-hidden={dx === 0}>
        <button onClick={() => { setDx(0); onAct(t.unread ? "read" : "unread"); }}>{t.unread ? <MailOpen size={18} /> : <Mail size={18} />}<span>{t.unread ? "Read" : "Unread"}</span></button>
        <button onClick={() => { setDx(0); onAct(t.archived ? "unarchive" : "archive"); }}>{t.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />}<span>{t.archived ? "Restore" : "Archive"}</span></button>
        {t.phone ? <a href={`tel:${String(t.phone).replace(/[^\d+]/g, "")}`} onClick={() => setDx(0)}><Phone size={18} /><span>Call</span></a> : <span />}
      </div>
      <div className="ib-front" style={{ transform: `translateX(${dx}px)` }} role="button" tabIndex={0}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { if (st.current) clearTimeout(st.current.press); st.current = null; setDx(0); }}
        onContextMenu={(e) => { e.preventDefault(); onMenu(); }} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>
        <i className="ib-dot" aria-label={t.unread ? `${t.unread} unread` : undefined}>{t.unread ? <b>{t.unread > 9 ? "9+" : t.unread}</b> : null}</i>
        <div className="ib-main">
          <div className="ib-line1">
            <b className={t.customer_id ? "" : "ib-unknown"}>{name}</b>
            {optedOut && <em className="ib-tag stop"><ShieldOff size={11} /> Opted out</em>}
            {t.urgent && <em className="ib-tag stop"><Siren size={11} /> Urgent</em>}
            {!t.urgent && t.needs_call && <em className="ib-tag call"><Phone size={11} /> Needs a call</em>}
            {t.ai_on && <em className="ib-tag ai"><Sparkles size={11} /> AI</em>}
            {t.flag && <em className="ib-tag call">{t.flag === "reschedule" ? "Wants to reschedule" : "Wants to rebook"}</em>}
            {t.needs_reply && !t.unread && !optedOut && <em className="ib-tag">Needs reply</em>}
            <small className="ib-when">{whenShort(t.last_at)}</small>
          </div>
          {(!t.customer_id || t.missed_at) && <small className="muted ib-num">{!t.customer_id ? prettyPhone(t.phone) : ""}{!t.customer_id && t.missed_at ? " · " : ""}{t.missed_at ? <span className="ib-missed"><PhoneMissed size={12} /> Missed call · {whenShort(t.missed_at)}</span> : null}</small>}
          <p className="ib-prev">{preview(t)}</p>
        </div>
        <ChevronRight size={16} className="ib-chev" />
      </div>
    </li>
  );
}

// the open conversation
function Thread({ account, threadKey, summary, wide, onBack, onChanged, onLinked }) {
  const unknown = threadKey.startsWith("p:");
  const [client, setClient] = useState(undefined);
  const [jobs, setJobs] = useState([]);
  const [kb, setKb] = useState(0);
  const role = account.profile ? account.profile.role : null;
  const canWrite = ["owner", "manager", "rep"].includes(role);

  useEffect(() => {
    if (unknown) return;
    let live = true;
    Promise.all([
      supabase.from("customers").select("*").eq("id", threadKey).maybeSingle(),
      supabase.from("jobs").select("id, status, service, scheduled_on, start_time").eq("customer_id", threadKey).order("scheduled_on", { ascending: true, nullsFirst: false }).limit(50),
    ]).then(([c, j]) => { if (!live) return; setClient(c.data || null); setJobs(j.data || []); });
    return () => { live = false; };
  }, [threadKey, unknown]);
  useEffect(() => { markThread(threadKey, true).then(() => onChanged()); }, [threadKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // keep the reply box above the iPhone keyboard
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => setKb(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const next = jobs.find((j) => ACTIVE_JOB.includes(j.status) && j.scheduled_on && j.scheduled_on >= today);
  const phone = (client && client.phone) || (summary && summary.phone) || (unknown ? threadKey.slice(2) : "");
  const title = unknown ? "Unknown number" : client ? client.name : summary ? summary.name : "";

  return (
    <div className="ib-thread" style={{ "--kb": `${kb}px` }}>
      <header className="ib-thead glass">
        {!wide && <button className="icon-plain" onClick={onBack} aria-label="Back to inbox"><ArrowLeft size={22} /></button>}
        <div className="grow ib-thead-who">
          {unknown || !client ? <b>{title || <Loader2 size={16} className="spin" />}</b> : <Link href={`/customers/${client.id}`} className="ib-name-link"><b>{title}</b> <ChevronRight size={15} /></Link>}
          <small className="muted">{prettyPhone(phone)}{next ? ` · Next: ${nice(next.scheduled_on)}` : ""}</small>
        </div>
        {phone && <a className="icon-plain ib-call" href={`tel:${String(phone).replace(/[^\d+]/g, "")}`} aria-label="Call"><Phone size={20} /></a>}
      </header>
      {phone && <AiBar phone={phone} summary={summary} onChanged={onChanged} />}
      {next && !unknown && (
        <Link href={`/jobs/${next.id}`} className="ib-next"><CalendarDays size={15} /> Next job: {nice(next.scheduled_on)}{next.start_time ? ` · ${String(next.start_time).slice(0, 5)}` : ""}</Link>
      )}
      {unknown ? <UnknownThread account={account} phone10={threadKey.slice(2)} phone={phone} canWrite={canWrite} onLinked={onLinked} />
        : client === undefined ? <div className="center-pad"><Loader2 className="spin" /></div>
        : !client ? <p className="auth-msg">Couldn&rsquo;t open this client.</p>
        : <ClientMessages inbox account={account} client={client} jobs={jobs} canWrite={canWrite} onClientChange={(patch) => { setClient({ ...client, ...patch }); onChanged(); }} onRead={onChanged} />}
    </div>
  );
}

// texts from a number that isn't a client yet
function UnknownThread({ account, phone10, phone, canWrite, onLinked }) {
  const [msgs, setMsgs] = useState(null);
  const [mode, setMode] = useState(null); // "new" | "link"
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { loadNumberThread(phone10).then(setMsgs); }, [phone10]);
  useEffect(() => { if (mode === "link") searchClients(q).then(setFound); }, [q, mode]);
  const e164 = toE164(phone) || toE164(phone10) || phone;

  async function addNew() {
    if (!name.trim()) return;
    setBusy(true); setErr("");
    const c = await createClient(account, { name, phone: e164 });
    if (c.error) { setBusy(false); setErr(c.error); return; }
    const r = await linkNumber(e164, c.id);
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    onLinked(c.id);
  }
  async function linkTo(id) {
    setBusy(true); setErr("");
    const r = await linkNumber(e164, id);
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    onLinked(id);
  }

  return (
    <div className="cmsgs inbox">
      <section className="panel ib-who-card">
        <b>This number isn&rsquo;t a client yet</b>
        <span className="muted small">Add them (or link the number to a client you already have) to reply and keep everything together.</span>
        {canWrite ? (
          <div className="ib-who-btns">
            <button className={`ghost-sm${mode === "new" ? " on" : ""}`} onClick={() => setMode(mode === "new" ? null : "new")}><UserPlus size={15} /> Add as new client</button>
            <button className={`ghost-sm${mode === "link" ? " on" : ""}`} onClick={() => setMode(mode === "link" ? null : "link")}><Link2 size={15} /> Link to existing client</button>
          </div>
        ) : <span className="muted small">Ask an owner or manager to add them.</span>}
        {mode === "new" && (
          <div className="ib-who-form">
            <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name" autoFocus /></label>
            <p className="muted small">Phone: {prettyPhone(e164)}</p>
            <button className="primary-sm" disabled={busy || !name.trim()} onClick={addNew}>{busy ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />} Add client</button>
          </div>
        )}
        {mode === "link" && (
          <div className="ib-who-form">
            <label className="search-box"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" autoFocus aria-label="Search clients" /></label>
            <ul className="jp-list">
              {found.map((c) => (
                <li key={c.id}><button type="button" className="ib-pickc" disabled={busy} onClick={() => linkTo(c.id)}><b>{c.name}</b><small className="muted">{[c.phone && prettyPhone(c.phone), c.address].filter(Boolean).join(" · ")}</small></button></li>
              ))}
              {q.trim().length >= 2 && !found.length && <li className="muted small">No clients match.</li>}
            </ul>
          </div>
        )}
        {err && <p className="auth-msg">{err}</p>}
      </section>
      <section className="panel thread">
        {msgs === null ? <div className="center-pad"><Loader2 className="spin" /></div> : !msgs.length ? <p className="muted center-pad">No texts.</p> : msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.direction}`}>
            <p>{m.body}</p>
            <span className="bubble-meta">{new Date(m.created_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{m.ai ? " · ✨ assistant" : ""}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

// Twilio isn't connected: how to turn it on (keys only ever go into Supabase, never into the app)
function SetupCard({ account }) {
  const owner = isManager(account);
  const [open, setOpen] = useState(false);
  const [num, setNum] = useState("");
  const [saved, setSaved] = useState("");
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");
  const isOwner = account.profile && account.profile.role === "owner";
  useEffect(() => { if (open && isOwner) loadSmsNumber().then((p) => { setSaved(p); setNum(p); }); }, [open, isOwner]);
  async function save() {
    const p = toE164(num);
    if (!p) { setMsg("Enter the 10-digit Twilio number."); return; }
    const er = await saveSmsNumber(account, p);
    setMsg(er || "Saved. Texts to this number land in your Inbox.");
    if (!er) setSaved(p);
  }
  return (
    <section className="panel ib-setup">
      <div className="ib-setup-head">
        <MessageCircle size={20} />
        <div className="grow"><b>Connect texting to send and receive from one business number</b>
          <span className="muted small">Until then, replies open your phone&rsquo;s Messages app with the text filled in, and a copy is kept here.</span></div>
      </div>
      {owner ? (
        <>
          <button className="ghost-sm" onClick={() => setOpen(!open)}>{open ? "Hide steps" : "Show me how"}</button>
          {open && (
            <ol className="ib-steps">
              <li>Make an account at <b>twilio.com</b> and upgrade from the free trial.</li>
              <li>Buy a <b>Canadian</b> number with SMS (Phone Numbers → Buy a number).</li>
              <li>In <b>Supabase → Edge Functions → Secrets</b>, paste these yourself: <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code> and <code>TWILIO_FROM</code> (your new number, like +19055550100). Never type them into Crewly.</li>
              <li>In Twilio, open the number → Messaging → &ldquo;A message comes in&rdquo; → Webhook, POST, and paste:
                <span className="ib-hook"><code>{webhookUrl()}</code>
                  <button className="ghost-sm" onClick={async () => { if (await copyText(webhookUrl())) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}</button></span>
              </li>
              <li>Ask Lukacs to deploy <code>sms-send</code> and <code>sms-webhook</code> (the webhook with <code>--no-verify-jwt</code>).</li>
              {isOwner && (
                <li>Tell Crewly which number is yours, so texts from new people land here:
                  <span className="ib-numrow"><input value={num} onChange={(e) => setNum(e.target.value)} inputMode="tel" placeholder="905 555 0100" aria-label="Your Twilio number" />
                    <button className="primary-sm" onClick={save}>{saved && toE164(num) === saved ? <><Check size={14} /> Saved</> : "Save"}</button></span>
                  {msg && <small className="muted">{msg}</small>}
                </li>
              )}
            </ol>
          )}
        </>
      ) : <span className="muted small">Ask the owner to connect texting.</span>}
    </section>
  );
}
