"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Loader2, Send, Camera, ImagePlus, X, Pin, PinOff, Trash2, Copy, AlertCircle, CheckCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager } from "@/components/AppShell";
import { crewColor } from "@/lib/calendar";
import {
  loadMembers, loadMessages, loadPinned, loadReads, markRead, deleteMessage, pinMessage, photoUrls, newClientId, readQueue, enqueue, flushQueue,
  photoToDataUrl, findMentions, mentionParts, firstName, dayLabel, sameDay, timeLabel, canDelete,
} from "@/lib/teamChat";
import { copyText } from "@/lib/copy";
import ChatTabs from "@/components/chat/ChatTabs";

const LONG_PRESS = 450;
const nearBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
const toBottom = (smooth) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: smooth ? "smooth" : "auto" });

export default function TeamChat() {
  const account = useAccount();
  const cloud = account && account.mode === "cloud" && account.user && account.company;
  const me = cloud ? account.user.id : null;
  const role = account && account.profile ? account.profile.role : null;
  const manager = isManager(account);
  const [members, setMembers] = useState([]);
  const [msgs, setMsgs] = useState(null);
  const [more, setMore] = useState(false);
  const [loadingOld, setLoadingOld] = useState(false);
  const [pinned, setPinned] = useState(null);
  const [reads, setReads] = useState({});
  const [urls, setUrls] = useState({});
  const [pending, setPending] = useState([]);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState(null); // data URL waiting to send
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [mention, setMention] = useState(null); // { q, start }
  const [menu, setMenu] = useState(null); // message long-pressed
  const [viewer, setViewer] = useState(null);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine !== false);
  const [kb, setKb] = useState(0);
  const box = useRef(null);
  const camRef = useRef(null);
  const libRef = useRef(null);
  const topRef = useRef(null);
  const press = useRef(null);
  const keepPos = useRef(null);
  const firstLoad = useRef(true);

  const byId = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m])), [members]);
  const nameOf = (id) => (byId[id] && byId[id].full_name) || "Former teammate";

  // ---------- loading ----------
  const refreshPending = () => setPending(readQueue());
  const loadAll = useCallback(async () => {
    const [mem, r, pin, rd] = await Promise.all([loadMembers(), loadMessages(), loadPinned(), loadReads()]);
    setMembers(mem);
    if (r.error) { setErr(r.error); setMsgs([]); return; }
    setMsgs(r.list); setMore(r.more); setPinned(pin); setReads(rd);
  }, []);
  useEffect(() => { if (cloud) { loadAll(); refreshPending(); } }, [cloud, loadAll]);

  // photo links for whatever is on screen
  useEffect(() => {
    if (!msgs) return;
    const need = [...msgs, pinned].filter(Boolean).map((m) => m.photo_path).filter((p) => p && !urls[p]);
    if (need.length) photoUrls(need).then((u) => setUrls((x) => ({ ...x, ...u })));
  }, [msgs, pinned]); // eslint-disable-line react-hooks/exhaustive-deps

  // first load lands at the newest message; older pages keep your place
  useLayoutEffect(() => {
    if (!msgs) return;
    if (keepPos.current != null) {
      window.scrollTo(0, document.documentElement.scrollHeight - keepPos.current);
      keepPos.current = null;
    } else if (firstLoad.current && msgs.length) {
      firstLoad.current = false;
      toBottom(false);
    }
  }, [msgs]);

  // read it: on open, when something new arrives while you're looking, and when you come back to the app
  useEffect(() => {
    if (!cloud || !msgs) return;
    if (document.visibilityState === "visible") markRead();
    const onVis = () => { if (document.visibilityState === "visible") { markRead(); flush(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [cloud, msgs && msgs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- live updates ----------
  useEffect(() => {
    if (!cloud) return;
    const ch = supabase.channel(`team-chat-${account.company.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "team_messages", filter: `company_id=eq.${account.company.id}` }, (p) => {
        const row = p.new;
        if (!row || !row.id) return;
        const stick = nearBottom();
        setMsgs((list) => {
          const l = list || [];
          const i = l.findIndex((m) => m.id === row.id);
          if (i >= 0) { const n = l.slice(); n[i] = { ...l[i], ...row }; return n; }
          if (p.eventType !== "INSERT") return l;
          return [...l, row].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
        });
        if (row.client_id) setPending((q) => q.filter((x) => x.client_id !== row.client_id));
        if (row.pinned) setPinned(row); else setPinned((cur) => (cur && cur.id === row.id ? null : cur));
        if (p.eventType === "INSERT" && (stick || row.sender === me)) requestAnimationFrame(() => toBottom(true));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "team_chat_reads", filter: `company_id=eq.${account.company.id}` }, (p) => {
        if (p.new && p.new.user_id) setReads((r) => ({ ...r, [p.new.user_id]: p.new.last_read_at }));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [cloud]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- offline ----------
  const flush = useCallback(async () => {
    if (!cloud) return;
    const r = await flushQueue(account);
    if (r.sent) {
      // don't wait on the live update to show what was just sent
      const latest = await loadMessages();
      if (!latest.error) setMsgs((l) => { const have = new Set((l || []).map((m) => m.id)); return [...(l || []), ...latest.list.filter((m) => !have.has(m.id))].sort((a, b) => (a.created_at < b.created_at ? -1 : 1)); });
    }
    refreshPending();
    if (r.error) setErr(r.error);
    else if (r.sent) setErr("");
  }, [cloud, account]);
  useEffect(() => {
    const on = () => { setOnline(true); flush(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    flush();
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [flush]);

  // keep the typing bar above the iPhone keyboard
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => setKb(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);

  // older messages when you scroll to the top
  useEffect(() => {
    const el = topRef.current;
    if (!el || !more) return;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting || loadingOld || !msgs || !msgs.length) return;
      setLoadingOld(true);
      const r = await loadMessages(msgs[0].created_at);
      keepPos.current = document.documentElement.scrollHeight - window.scrollY;
      setMsgs((l) => [...r.list.filter((m) => !(l || []).some((x) => x.id === m.id)), ...(l || [])]);
      setMore(r.more);
      setLoadingOld(false);
    }, { rootMargin: "200px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, msgs, loadingOld]);

  // ---------- typing and sending ----------
  function onType(e) {
    const v = e.target.value;
    setText(v);
    const caret = e.target.selectionStart || v.length;
    const m = /(^|\s)@(\w*)$/.exec(v.slice(0, caret));
    setMention(m ? { q: m[2].toLowerCase(), start: caret - m[2].length - 1 } : null);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(140, e.target.scrollHeight)}px`;
  }
  const suggestions = mention ? members.filter((m) => m.id !== me && firstName(m.full_name) && firstName(m.full_name).toLowerCase().startsWith(mention.q)).slice(0, 6) : [];
  function pickMention(m) {
    const f = firstName(m.full_name);
    const caret = box.current ? box.current.selectionStart || text.length : text.length;
    const next = `${text.slice(0, mention.start)}@${f} ${text.slice(caret)}`;
    setText(next); setMention(null);
    requestAnimationFrame(() => { if (box.current) { box.current.focus(); const p = mention.start + f.length + 2; box.current.setSelectionRange(p, p); } });
  }
  async function pickPhoto(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setBusyPhoto(true);
    try { setPhoto(await photoToDataUrl(f)); } catch { setErr("Couldn't read that photo."); }
    setBusyPhoto(false);
  }
  async function send() {
    const body = text.trim();
    if (!body && !photo) return;
    const item = { client_id: newClientId(), body, mentions: findMentions(body, members.filter((m) => m.id !== me)), photo, created_at: new Date().toISOString() };
    enqueue(item);
    setText(""); setPhoto(null); setMention(null);
    if (box.current) box.current.style.height = "";
    refreshPending();
    requestAnimationFrame(() => toBottom(true));
    await flush();
  }

  // ---------- long press ----------
  const startPress = (m) => (e) => {
    if (m.deleted_at || (e.button != null && e.button !== 0)) return;
    const x = e.clientX; const y = e.clientY;
    press.current = { t: setTimeout(() => { press.current = null; if (navigator.vibrate) navigator.vibrate(10); setMenu(m); }, LONG_PRESS), x, y };
  };
  const movePress = (e) => { if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) endPress(); };
  const endPress = () => { if (press.current) { clearTimeout(press.current.t); press.current = null; } };

  async function act(kind) {
    const m = menu;
    setMenu(null);
    if (kind === "copy") { await copyText(m.body || ""); return; }
    const er = kind === "delete" ? await deleteMessage(m.id) : await pinMessage(m.id, kind === "pin");
    if (er) { setErr(er); return; }
    if (kind === "delete") setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, deleted_at: new Date().toISOString(), body: "", photo_path: null, pinned: false } : x)));
    if (kind === "pin") setPinned({ ...m, pinned: true });
    if (kind === "unpin" || (kind === "delete" && pinned && pinned.id === m.id)) setPinned(null);
  }

  // ---------- render ----------
  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!cloud) return <div className="page"><h1>Team chat</h1><p className="auth-msg">Sign in to chat with your team.</p></div>;

  const shown = msgs || [];
  const lastReal = [...shown].reverse().find((m) => !m.deleted_at);
  const seenBy = lastReal ? members.filter((p) => p.id !== lastReal.sender && reads[p.id] && reads[p.id] >= lastReal.created_at).map((p) => firstName(p.full_name)) : [];
  const Body = ({ m, mine }) => (
    <>{mentionParts(m.body || "", members).map((p, i) => (p.mention
      ? <b key={i} className={`chat-at${p.mention === firstName(byId[me] && byId[me].full_name).toLowerCase() && !mine ? " me" : ""}`}>{p.text}</b>
      : <span key={i}>{p.text}</span>))}</>
  );

  return (
    <div className="page chat-page" style={{ "--kb": `${kb}px` }}>
      <header className="page-top chat-top">
        <h1 className="grow">Team chat</h1>
        <span className="muted small">{members.length ? `${members.length} ${members.length === 1 ? "person" : "people"}` : ""}</span>
      </header>
      {role !== "crew" && <ChatTabs on="chat" />}

      {pinned && (
        <div className="chat-pin glass" role="note">
          <Pin size={15} />
          <span className="grow"><b>{firstName(nameOf(pinned.sender))}:</b> {pinned.body || (pinned.photo_path ? "📷 Photo" : "")}</span>
          {manager && <button className="icon-plain" onClick={async () => { const er = await pinMessage(pinned.id, false); if (er) setErr(er); else setPinned(null); }} aria-label="Unpin"><X size={16} /></button>}
        </div>
      )}
      {!online && <p className="chat-off"><AlertCircle size={14} /> You&rsquo;re offline. Messages send when you&rsquo;re back online.</p>}
      {err && <p className="auth-msg" onClick={() => setErr("")}>{err}</p>}

      <div className="chat-list" aria-live="polite">
        <div ref={topRef} />
        {loadingOld && <div className="center-pad"><Loader2 className="spin" size={18} /></div>}
        {!msgs ? <div className="center-pad"><Loader2 className="spin" /></div>
          : !shown.length && !pending.length ? <p className="muted center-pad chat-empty">No messages yet. Say hi to the team 👋</p> : null}
        {shown.map((m, i) => {
          const prev = shown[i - 1];
          const mine = m.sender === me;
          const newDay = !prev || !sameDay(prev.created_at, m.created_at);
          const grouped = !newDay && prev && prev.sender === m.sender && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60000;
          const next = shown[i + 1];
          const lastInRun = !next || next.sender !== m.sender || !sameDay(next.created_at, m.created_at) || new Date(next.created_at) - new Date(m.created_at) >= 5 * 60000;
          const color = crewColor(members, m.sender);
          return (
            <div key={m.id}>
              {newDay && <div className="chat-day"><span>{dayLabel(m.created_at)}</span></div>}
              <div className={`chat-row${mine ? " mine" : ""}${grouped ? " grouped" : ""}`}>
                {!mine && <i className="chat-dot" style={{ "--dot": color, visibility: lastInRun ? "visible" : "hidden" }} aria-hidden>{(nameOf(m.sender) || "?").slice(0, 1).toUpperCase()}</i>}
                <div className="chat-col">
                  {!mine && !grouped && <small className="chat-name" style={{ color }}>{nameOf(m.sender)}</small>}
                  {m.deleted_at ? <div className="chat-bubble deleted">Message deleted</div> : (
                    <div className={`chat-bubble${m.photo_path && !m.body ? " photo-only" : ""}${m.mentions && m.mentions.includes(me) ? " mentioned" : ""}`}
                      onPointerDown={startPress(m)} onPointerMove={movePress} onPointerUp={endPress} onPointerCancel={endPress} onPointerLeave={endPress}
                      onContextMenu={(e) => { e.preventDefault(); endPress(); setMenu(m); }}>
                      {m.photo_path && (urls[m.photo_path]
                        ? <button type="button" className="chat-photo" onClick={() => setViewer(urls[m.photo_path])}><img src={urls[m.photo_path]} alt="Photo" loading="lazy" onLoad={(e) => { if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - e.currentTarget.offsetHeight - 200) toBottom(false); }} /></button>
                        : <span className="chat-photo loading"><Loader2 className="spin" size={18} /></span>)}
                      {m.body && <span className="chat-text"><Body m={m} mine={mine} /></span>}
                      {m.pinned && <Pin size={12} className="chat-pinmark" aria-label="Pinned" />}
                    </div>
                  )}
                  {lastInRun && <small className="chat-time">{timeLabel(m.created_at)}</small>}
                  {lastReal && m.id === lastReal.id && seenBy.length > 0 && <small className="chat-seen"><CheckCheck size={13} /> Seen by {seenBy.length > 4 ? `${seenBy.slice(0, 4).join(", ")} +${seenBy.length - 4}` : seenBy.join(", ")}</small>}
                </div>
              </div>
            </div>
          );
        })}
        {pending.map((p) => (
          <div key={p.client_id} className="chat-row mine">
            <div className="chat-col">
              <div className="chat-bubble sending">
                {p.photo && <span className="chat-photo"><img src={p.photo} alt="Photo" /></span>}
                {p.body && <span className="chat-text">{p.body}</span>}
              </div>
              <small className="chat-time">{online ? "Sending…" : "Waiting for connection…"}</small>
            </div>
          </div>
        ))}
      </div>

      <div className={`chat-bar glass${kb ? " kb" : ""}`}>
        {suggestions.length > 0 && (
          <ul className="chat-mentions glass" role="listbox" aria-label="Mention a teammate">
            {suggestions.map((m) => (
              <li key={m.id}><button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => pickMention(m)}>
                <i className="chat-dot" style={{ "--dot": crewColor(members, m.id) }}>{(m.full_name || "?").slice(0, 1).toUpperCase()}</i>{m.full_name}
              </button></li>
            ))}
          </ul>
        )}
        {photo && (
          <div className="chat-attach"><img src={photo} alt="Photo to send" /><button className="icon-plain" onClick={() => setPhoto(null)} aria-label="Remove photo"><X size={16} /></button></div>
        )}
        <div className="chat-input">
          <button type="button" className="icon-plain" onClick={() => camRef.current && camRef.current.click()} aria-label="Take a photo" disabled={busyPhoto}><Camera size={21} /></button>
          <button type="button" className="icon-plain" onClick={() => libRef.current && libRef.current.click()} aria-label="Choose a photo" disabled={busyPhoto}>{busyPhoto ? <Loader2 size={21} className="spin" /> : <ImagePlus size={21} />}</button>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={pickPhoto} />
          <input ref={libRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
          <textarea ref={box} rows={1} value={text} onChange={onType} placeholder="Message the team" aria-label="Message"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !("ontouchstart" in window)) { e.preventDefault(); send(); } if (e.key === "Escape") setMention(null); }} />
          <button type="button" className="chat-send" onClick={send} disabled={!text.trim() && !photo} aria-label="Send"><Send size={18} /></button>
        </div>
      </div>

      {menu && (
        <div className="dash-overlay" onClick={() => setMenu(null)}>
          <div className="dash-sheet glass chat-menu" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Message options">
            <div className="grab" />
            <p className="chat-menu-q">{menu.body ? (menu.body.length > 120 ? `${menu.body.slice(0, 120)}…` : menu.body) : "📷 Photo"}</p>
            {menu.body && <button className="chat-act" onClick={() => act("copy")}><Copy size={18} /> Copy</button>}
            {manager && (menu.pinned || (pinned && pinned.id === menu.id)
              ? <button className="chat-act" onClick={() => act("unpin")}><PinOff size={18} /> Unpin</button>
              : <button className="chat-act" onClick={() => act("pin")}><Pin size={18} /> Pin to the top</button>)}
            {canDelete(menu, me, role) && <button className="chat-act danger" onClick={() => act("delete")}><Trash2 size={18} /> Delete for everyone</button>}
            {!canDelete(menu, me, role) && menu.sender === me && <p className="muted small">You can delete a message for 15 minutes after sending it.</p>}
            <button className="chat-act" onClick={() => setMenu(null)}>Cancel</button>
          </div>
        </div>
      )}
      {viewer && (
        <div className="chat-viewer" onClick={() => setViewer(null)} role="dialog" aria-label="Photo">
          <button className="icon-plain chat-viewer-x" aria-label="Close"><X size={26} /></button>
          <img src={viewer} alt="Photo" />
        </div>
      )}
    </div>
  );
}
