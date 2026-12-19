"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share, PlusSquare, X, Send, Smartphone, Laptop, Trash2, Check, Moon, Wrench } from "lucide-react";
import {
  pushState, pushReady, setupPush, enablePush, disablePush, sendTest, listDevices, removeDevice, deviceName, platform,
  TOPICS, DEFAULT_QUIET, loadPrefs, savePrefs,
} from "@/lib/push";
import { roleOf } from "@/lib/tours";

const ago = (iso) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const BLOCKED_HELP = {
  ios: "Open the iPhone Settings app → Notifications → Crewly → turn on Allow Notifications. Then come back here.",
  android: "Long-press the Crewly icon → App info → Notifications → Allow. Or in Chrome, tap the icon left of the address → Permissions → Notifications → Allow. Then come back here.",
  chrome: "Click the icon left of the address bar → Site settings → Notifications → Allow, then reload this page.",
  edge: "Click the lock left of the address bar → Permissions for this site → Notifications → Allow, then reload this page.",
  safari: "Safari → Settings → Websites → Notifications → set this site to Allow, then reload this page.",
  firefox: "Click the lock left of the address bar → clear Blocked next to Send notifications, then reload this page.",
  other: "Allow notifications for this site in your browser settings, then reload this page.",
};

// Settings → Notifications (and a small "turn them on" nudge on the dashboard when `nudge`).
export default function PushCard({ account, nudge }) {
  const [st, setSt] = useState(null);          // this device
  const [ready, setReady] = useState(null);    // is Crewly set up to send?
  const [busy, setBusy] = useState("");        // which button is working
  const [msg, setMsg] = useState(null);        // { kind: ok|err|info, text }
  const [hidden, setHidden] = useState(false);
  const [devices, setDevices] = useState([]);
  const role = roleOf(account);
  const boss = role === "owner" || role === "manager";
  const cloud = account && account.mode === "cloud";

  const refresh = useCallback(async () => {
    const [s, r] = await Promise.all([pushState(), pushReady()]);
    setSt(s); setReady(r);
    if (!nudge) setDevices(await listDevices());
  }, [nudge]);
  useEffect(() => {
    if (!cloud) return;
    refresh();
    if (nudge) try { setHidden(localStorage.getItem("crewly_push_nudge") === "1"); } catch { /* private mode */ }
    // came back from the Home Screen or from settings: check again
    const again = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => { document.removeEventListener("visibilitychange", again); window.removeEventListener("focus", again); };
  }, [cloud, nudge, refresh]);

  if (!cloud || !st || !ready) return null;
  const setUp = !!(ready.keys && ready.delivery);
  if (nudge && (hidden || st.on || st.blocked || (!st.ok && st.why !== "ios-install") || (!setUp && !boss) || ready.missing)) return null;

  async function doSetup() {
    setBusy("setup"); setMsg(null);
    const err = await setupPush();
    setBusy("");
    if (err) return setMsg({ kind: "err", text: err });
    setMsg({ kind: "ok", text: "Crewly can send notifications now. Turn them on for this device." });
    refresh();
  }
  async function on() {
    setBusy("on"); setMsg(null);
    const r = await enablePush(account);
    setBusy("");
    await refresh();
    if (r.ok) return setMsg({ kind: "ok", text: "On ✓ A test notification is on its way. It should arrive within a minute." });
    if (r.code === "blocked") return setMsg({ kind: "err", text: `Notifications are blocked. ${BLOCKED_HELP[platform()]}` });
    if (r.code === "not-setup") return setMsg({ kind: "err", text: boss ? "Crewly isn't set up to send notifications yet. Tap Set up notifications first." : "Crewly isn't set up to send notifications yet. Ask the owner to set them up in Settings → Notifications." });
    if (r.code === "ios-install") return setMsg({ kind: "info", text: "On iPhone, open Crewly from its Home Screen icon first (steps below)." });
    if (r.code === "unsupported") return setMsg({ kind: "err", text: "This browser can't do notifications. Try Chrome, Edge, Safari or the Home Screen app." });
    if (r.code === "timeout") return setMsg({ kind: "err", text: "That took too long and stopped. Check your connection and tap Turn on again." });
    setMsg({ kind: "err", text: `Couldn't turn them on: ${r.error || "something went wrong"}. Try again.` });
  }
  async function off() {
    setBusy("off"); setMsg(null);
    try { await disablePush(); } catch (e) { console.error(e); }
    setBusy("");
    await refresh();
    setMsg({ kind: "info", text: "Notifications are off on this device." });
  }
  async function test() {
    setBusy("test"); setMsg(null);
    const err = await sendTest();
    setBusy("");
    setMsg(err ? { kind: "err", text: err } : { kind: "ok", text: "Test sent. It should arrive within a minute." });
  }
  async function remove(d) {
    const isThis = st.endpoint && d.endpoint === st.endpoint;
    setBusy(`rm-${d.id}`);
    await removeDevice(d, isThis);
    setBusy("");
    refresh();
  }
  function hide() { setHidden(true); try { localStorage.setItem("crewly_push_nudge", "1"); } catch { /* private mode */ } }
  const spin = (k, Icon, size = 16) => (busy === k ? <Loader2 size={size} className="spin" /> : <Icon size={size} />);
  const where = /iPhone|Android|Mobile/.test(typeof navigator !== "undefined" ? navigator.userAgent : "") ? "phone" : "computer";

  let action;
  if (ready.missing) action = <p className="muted small" data-act="push-needs-db">Notifications need database update 068. Run it from Settings → Database updates.</p>;
  else if (!setUp) action = boss
    ? <button className="push-go" onClick={doSetup} disabled={!!busy} data-act="push-setup">{spin("setup", Wrench, 17)} Set up notifications for Crewly</button>
    : <p className="muted small" data-act="push-ask-owner">Notifications aren&rsquo;t set up for your company yet. Ask the owner to set them up in Settings → Notifications.</p>;
  else if (!st.ok && st.why === "ios-install") action = (
    <ol className="push-ios" data-act="push-ios">
      <li>In Safari, tap <Share size={14} /> <b>Share</b></li>
      <li>Tap <PlusSquare size={14} /> <b>Add to Home Screen</b>, then <b>Add</b></li>
      <li>Open Crewly from the new icon on your Home Screen</li>
      <li>Come back to Settings → Notifications and tap <b>Turn on notifications</b></li>
    </ol>
  );
  else if (!st.ok) action = <p className="muted small" data-act="push-unsupported">This browser can&rsquo;t do notifications. Try Chrome, Edge, Safari, or Crewly from your Home Screen.</p>;
  else if (st.blocked) action = <p className="muted small" data-act="push-blocked"><b>Notifications are blocked here.</b> {BLOCKED_HELP[platform()]}</p>;
  else if (st.on) action = (
    <div className="push-row">
      <button className="ghost slim" onClick={test} disabled={!!busy} data-act="push-test">{spin("test", Send, 15)} Send a test</button>
      <button className="ghost slim" onClick={off} disabled={!!busy} data-act="push-off">{spin("off", BellOff, 15)} Turn off on this {where}</button>
    </div>
  );
  else action = <button className="push-go" onClick={on} disabled={!!busy} data-act="push-on">{spin("on", Bell, 17)} {busy === "on" ? "Turning on…" : "Turn on notifications"}</button>;

  return (
    <>
      <section className={`panel push-card ${nudge ? "nudge" : ""} ${st.on ? "on" : ""}`} data-act="push-card">
        {nudge && <button className="icon-plain push-x" onClick={hide} aria-label="Not now"><X size={18} /></button>}
        <div className="push-head">
          <span className="push-bell">{st.on ? <BellRing size={22} /> : <Bell size={22} />}</span>
          <div>
            <h2>{st.on ? `Notifications are on for this ${where}` : !setUp && boss ? "Set up notifications" : "Get a buzz when money comes in"}</h2>
            <p className="muted small">New bookings, signed quotes, texts from clients and tomorrow&rsquo;s jobs pop up on this {where}, even when Crewly is closed.</p>
          </div>
        </div>
        {action}
        {msg && <p className={`small push-msg ${msg.kind}`} role="status" data-act="push-msg">{msg.text}</p>}
        {!nudge && setUp && (
          <p className="muted small" data-act="push-last">Last notification delivered: <b>{ready.last_ok ? ago(ready.last_ok) : "none yet"}</b></p>
        )}
        {!nudge && devices.length > 0 && (
          <div className="push-devices" data-act="push-devices">
            <span className="muted small">Devices with notifications on</span>
            <ul>
              {devices.map((d) => {
                const isThis = st.endpoint && d.endpoint === st.endpoint;
                const name = deviceName(d.user_agent);
                return (
                  <li key={d.id} data-act="push-device">
                    {/iPhone|iPad|Android/.test(name) ? <Smartphone size={17} /> : <Laptop size={17} />}
                    <span className="grow"><b>{name}</b>{isThis && <em className="push-this"> · this device</em>}<small className="muted"> · {d.last_ok_at ? `last one ${ago(d.last_ok_at)}` : `added ${ago(d.created_at)}`}</small></span>
                    <button className="icon-plain del" onClick={() => remove(d)} disabled={!!busy} aria-label={`Remove ${name}`} data-act="push-remove">{busy === `rm-${d.id}` ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />}</button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
      {!nudge && setUp && <NotifyPrefs account={account} boss={boss} />}
    </>
  );
}

// What I get notified about: a switch for each, a time for tomorrow's jobs, quiet hours.
function NotifyPrefs({ account, boss }) {
  const [prefs, setPrefs] = useState(null);
  const [state, setState] = useState("");
  const timer = useRef(null);
  useEffect(() => { loadPrefs().then((r) => setPrefs(r.prefs || {})); }, []);
  if (!prefs) return null;
  const isOn = (k) => !(prefs[k] && prefs[k].on === false);
  const quiet = { ...DEFAULT_QUIET, ...(prefs.quiet || {}) };
  function change(next) {
    setPrefs(next); setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => { const err = await savePrefs(account, next); setState(err ? `err:${err}` : "saved"); }, 500);
  }
  const set = (k, patch) => change({ ...prefs, [k]: { ...(prefs[k] || {}), on: isOn(k), ...patch } });
  return (
    <section className="panel notify-prefs" data-act="notify-prefs">
      <div className="sec-head"><h2 className="card-label">What you&rsquo;re notified about</h2>
        <span className="muted small" data-act="notify-saved">{state === "saving" ? "Saving…" : state === "saved" ? <><Check size={13} /> Saved</> : state.startsWith("err:") ? state.slice(4) : ""}</span></div>
      <ul className="notify-list">
        {TOPICS.filter((t) => !t.managers || boss).map((t) => (
          <li key={t.key}>
            <label className="notify-row">
              <span className="grow">{t.label}</span>
              {t.time && isOn(t.key) && (
                <input type="time" value={(prefs[t.key] && prefs[t.key].at) || "18:00"} onChange={(e) => set(t.key, { at: e.target.value })} onClick={(e) => e.stopPropagation()}
                  aria-label="Time for tomorrow's jobs" data-act="notify-at" className="notify-time" />
              )}
              <input type="checkbox" className="switch" checked={isOn(t.key)} onChange={(e) => set(t.key, { on: e.target.checked })} data-act={`notify-${t.key}`} />
            </label>
          </li>
        ))}
      </ul>
      <div className="notify-quiet">
        <label className="notify-row">
          <Moon size={16} />
          <span className="grow"><b>Quiet hours</b><small className="muted"> nothing comes through</small></span>
          <input type="checkbox" className="switch" checked={quiet.on} onChange={(e) => change({ ...prefs, quiet: { ...quiet, on: e.target.checked } })} data-act="notify-quiet" />
        </label>
        {quiet.on && (
          <div className="notify-quiet-body">
            <label>From <input type="time" value={quiet.from} onChange={(e) => change({ ...prefs, quiet: { ...quiet, from: e.target.value } })} data-act="notify-quiet-from" /></label>
            <label>to <input type="time" value={quiet.to} onChange={(e) => change({ ...prefs, quiet: { ...quiet, to: e.target.value } })} data-act="notify-quiet-to" /></label>
            <label className="notify-row tight">
              <input type="checkbox" checked={quiet.bookings} onChange={(e) => change({ ...prefs, quiet: { ...quiet, bookings: e.target.checked } })} data-act="notify-quiet-bookings" />
              <span>Still let new bookings through</span>
            </label>
          </div>
        )}
      </div>
    </section>
  );
}
