"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloudOff, RefreshCw, Loader2, AlertTriangle, Check, X, Clock, RotateCcw, Trash2, Sparkles } from "lucide-react";
import {
  isOffline, markNet, warmPack, readPack, flushOutbox, listOutbox, outboxCount, retryItem, discardItem,
  OUTBOX_EVENT, NET_EVENT, PACK_EVENT, CLOCK_EVENT,
} from "@/lib/offline";
import { readQueue as clockQueue } from "@/lib/timeclock";

const BUILD = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
const hhmm = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const syncedLabel = (t) => {
  if (!t) return "Not saved on this phone yet";
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return `Last synced ${today ? hhmm(t) : `${d.toLocaleDateString("en-CA", { month: "short", day: "numeric" })}, ${hhmm(t)}`}`;
};

// true while there's no signal (or the signal is too weak to get anything through)
export function useOffline() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const upd = () => setOff(isOffline());
    upd();
    const on = () => { markNet(true); upd(); };
    const off_ = () => { markNet(false); upd(); };
    window.addEventListener("online", on);
    window.addEventListener("offline", off_);
    window.addEventListener(NET_EVENT, upd);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off_); window.removeEventListener(NET_EVENT, upd); };
  }, []);
  return off;
}

// { waiting, failed } changes saved on this phone, live
export function useOutboxCount() {
  const [c, setC] = useState({ waiting: 0, failed: 0 });
  useEffect(() => {
    let live = true;
    const upd = () => outboxCount().then((x) => live && setC(x)).catch(() => {});
    upd();
    window.addEventListener(OUTBOX_EVENT, upd);
    window.addEventListener(CLOCK_EVENT, upd);
    return () => { live = false; window.removeEventListener(OUTBOX_EVENT, upd); window.removeEventListener(CLOCK_EVENT, upd); };
  }, []);
  return c;
}

// when this phone's saved copy was last refreshed
export function usePackTime(account) {
  const [t, setT] = useState(null);
  useEffect(() => {
    let live = true;
    readPack(account).then((p) => live && setT(p ? p.savedAt : null));
    const upd = (e) => setT((e && e.detail && e.detail.savedAt) || Date.now());
    window.addEventListener(PACK_EVENT, upd);
    return () => { live = false; window.removeEventListener(PACK_EVENT, upd); };
  }, [account]);
  return t;
}

// Registers the service worker for this deploy (/sw.js?v=<build>). A new one waits until the app says "refresh".
let swReg = null;
export function registerServiceWorker(onUpdate) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(BUILD)}`).then((reg) => {
    swReg = reg;
    const watch = (w) => w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) onUpdate && onUpdate(); });
    if (reg.waiting) reg.waiting.postMessage({ type: "skip-waiting" }); // an older worker stuck waiting
    reg.update().catch(() => {});
    reg.addEventListener("updatefound", () => watch(reg.installing));
  }).catch(() => {});
}
function applyUpdate() {
  const w = swReg && swReg.waiting;
  if (w) {
    let done = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!done) { done = true; window.location.reload(); } });
    w.postMessage({ type: "skip-waiting" });
    setTimeout(() => { if (!done) window.location.reload(); }, 2500);
  } else window.location.reload();
}

// Mounted once in the app shell: keeps the saved copy fresh, sends the outbox when signal is back,
// and shows the offline bar, the waiting list, "All synced" and "Update ready".
export default function OfflineManager({ account }) {
  const offline = useOffline();
  const count = useOutboxCount();
  const packTime = usePackTime(account);
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState("");
  const [update, setUpdate] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const lastWarm = useRef(0);
  const cloud = !!(account && account.mode === "cloud" && account.user && account.company);

  useEffect(() => { registerServiceWorker(() => setUpdate(true)); }, []);

  const sync = useCallback(async () => {
    if (!cloud || isOffline()) return;
    setSyncing(true);
    const r = await flushOutbox().catch(() => ({}));
    setSyncing(false);
    const left = await outboxCount();
    if (r && r.synced && !left.waiting && !left.failed) { setToast("All synced"); setTimeout(() => setToast(""), 2600); }
    if (Date.now() - lastWarm.current > 120000 && !isOffline()) { lastWarm.current = Date.now(); warmPack(account).catch(() => {}); }
  }, [account, cloud]);

  // on open, when signal comes back, when the app comes back to the front, and every 30 s while anything waits
  useEffect(() => {
    if (!cloud) return;
    lastWarm.current = Date.now();
    if (!isOffline()) warmPack(account).catch(() => {});
    sync();
    const onBack = () => { if (document.visibilityState === "visible") { sync(); checkBuild(); } };
    const onNet = () => { if (!isOffline()) sync(); };
    window.addEventListener("online", onNet);
    window.addEventListener(NET_EVENT, onNet);
    document.addEventListener("visibilitychange", onBack);
    const t = setInterval(async () => {
      const c = await outboxCount();
      if (c.waiting) {
        if (isOffline()) { // weak signal: see if anything gets through now
          try { const r = await fetch("/api/build", { cache: "no-store" }); if (r.ok) markNet(true); } catch { /* still nothing */ }
        }
        if (!isOffline()) sync();
      }
    }, 30000);
    return () => { window.removeEventListener("online", onNet); window.removeEventListener(NET_EVENT, onNet); document.removeEventListener("visibilitychange", onBack); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, account && account.user && account.user.id]);

  // a new deploy while the app sat open: offer a refresh
  const checkBuild = useCallback(async () => {
    if (BUILD === "dev" || isOffline()) return;
    try {
      const r = await fetch("/api/build", { cache: "no-store" });
      const j = await r.json();
      if (j && j.build && j.build !== "dev" && j.build !== BUILD) setUpdate(true);
    } catch { /* no signal */ }
  }, []);
  useEffect(() => { const t = setInterval(checkBuild, 15 * 60000); checkBuild(); return () => clearInterval(t); }, [checkBuild]);

  if (!cloud) return null;
  const n = count.waiting;
  const showBar = offline || count.failed > 0 || (n > 0 && syncing);

  return (
    <>
      {showBar && (
        <div className={`off-bar${offline ? "" : count.failed ? " bad" : " sync"}`} role="status" aria-live="polite">
          {offline ? <CloudOff size={16} /> : count.failed ? <AlertTriangle size={16} /> : <Loader2 size={16} className="spin" />}
          <span className="off-text">
            <span>{offline ? <><b>Offline</b> – your work is saved and will sync</> : count.failed ? <><b>{count.failed} couldn&rsquo;t sync</b> – tap to see why</> : <>Syncing {n}&hellip;</>}</span>
            {offline && <small>{syncedLabel(packTime)}</small>}
          </span>
          {(n > 0 || count.failed > 0) && (
            <button className="off-count" onClick={() => setSheet(true)} aria-label="See what's waiting to sync">
              {count.failed > 0 && !offline ? "Review" : `${n} waiting`}
            </button>
          )}
        </div>
      )}
      {toast && <div className="off-toast" role="status"><Check size={16} /> {toast}</div>}
      {update && (
        <button className="off-update" onClick={applyUpdate}>
          <Sparkles size={16} /> Update ready – tap to refresh
          <span className="off-update-x" role="button" aria-label="Later" onClick={(e) => { e.stopPropagation(); setUpdate(false); }}><X size={15} /></span>
        </button>
      )}
      {sheet && createPortal(<OutboxSheet offline={offline} onClose={() => setSheet(false)} onSync={sync} />, document.body)}
    </>
  );
}

// What's waiting on this phone, and what couldn't sync (with the reason, Retry, Discard)
function OutboxSheet({ offline, onClose, onSync }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    const list = await listOutbox();
    const clock = clockQueue().map((ev) => ({
      id: `clock-${ev.id}`, clock: true, status: "waiting", at: ev.at,
      label: { in: "Clocked in", out: "Clocked out", break: "Started a break", resume: "Ended a break", job: "Switched jobs" }[ev.kind] || "Time clock",
    }));
    setItems([...clock, ...list].sort((a, b) => String(a.at).localeCompare(String(b.at))));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(OUTBOX_EVENT, load);
    window.addEventListener(CLOCK_EVENT, load);
    return () => { window.removeEventListener(OUTBOX_EVENT, load); window.removeEventListener(CLOCK_EVENT, load); };
  }, [load]);
  const waiting = (items || []).filter((i) => i.status !== "failed");
  const failed = (items || []).filter((i) => i.status === "failed");

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass off-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Waiting to sync">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{offline ? "Saved on this phone" : "Sync"}</h2>
        <p className="muted small">{offline ? "No signal right now. These send by themselves, in order, as soon as you're back in signal." : "These are sending now."}</p>
        {!items ? <Loader2 className="spin" /> : (
          <>
            {failed.length > 0 && (
              <>
                <h3 className="off-h">Couldn&rsquo;t sync</h3>
                <ul className="off-list">
                  {failed.map((i) => (
                    <li key={i.id} className="bad">
                      <AlertTriangle size={17} />
                      <span className="grow"><b>{i.label}</b><small>{i.error}</small><small>{hhmm(i.at)}</small></span>
                      <button className="ghost-sm" disabled={!!busy || offline} onClick={async () => { setBusy(i.id); await retryItem(i.id); setBusy(""); }}>
                        {busy === i.id ? <Loader2 size={15} className="spin" /> : <RotateCcw size={15} />} Retry
                      </button>
                      <button className="ghost-sm danger" disabled={!!busy} onClick={async () => { if (window.confirm(`Throw away "${i.label}"? It won't be saved anywhere.`)) await discardItem(i.id); }}>
                        <Trash2 size={15} /> Discard
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3 className="off-h">Waiting ({waiting.length})</h3>
            {waiting.length === 0 ? <p className="muted small">Nothing waiting. Everything&rsquo;s synced.</p> : (
              <ul className="off-list">
                {waiting.map((i) => (
                  <li key={i.id}><Clock size={17} /><span className="grow"><b>{i.label}</b><small>{hhmm(i.at)}</small></span></li>
                ))}
              </ul>
            )}
            {!offline && waiting.length > 0 && <button className="primary" onClick={onSync}><RefreshCw size={17} /> Sync now</button>}
          </>
        )}
      </div>
    </div>
  );
}
