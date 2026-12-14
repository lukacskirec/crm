"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share, PlusSquare, X } from "lucide-react";
import { pushState, enablePush, disablePush } from "@/lib/push";

// Turn notifications on/off for this device. `nudge` = the dismissible dashboard version.
export default function PushCard({ account, nudge }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    pushState().then(setSt);
    if (nudge) try { setHidden(localStorage.getItem("crewly_push_nudge") === "1"); } catch {}
  }, [nudge]);

  if (!st || !account || account.mode !== "cloud") return null;
  if (nudge && (hidden || st.on || st.blocked || (!st.ok && st.why !== "ios-install"))) return null;

  async function on() {
    setBusy(true);
    setMsg("");
    const err = await enablePush(account);
    setBusy(false);
    if (err) return setMsg(err);
    setSt(await pushState());
    setMsg("On! A test notification is on its way (it can take a minute).");
  }
  async function off() {
    setBusy(true);
    await disablePush();
    setBusy(false);
    setSt(await pushState());
    setMsg("Notifications are off on this device.");
  }
  function hide() {
    setHidden(true);
    try { localStorage.setItem("crewly_push_nudge", "1"); } catch {}
  }

  return (
    <section className={`panel push-card ${nudge ? "nudge" : ""} ${st.on ? "on" : ""}`}>
      {nudge && <button className="icon-plain push-x" onClick={hide} aria-label="Not now"><X size={18} /></button>}
      <div className="push-head">
        <span className="push-bell">{st.on ? <BellRing size={22} /> : <Bell size={22} />}</span>
        <div>
          <h2>{st.on ? "Notifications are on" : "Get a buzz when money comes in"}</h2>
          <p className="muted small">New online bookings, signed quotes and texts from clients pop up on this {/iPhone|Android|Mobile/.test(typeof navigator !== "undefined" ? navigator.userAgent : "") ? "phone" : "computer"}, even when Crewly is closed.</p>
        </div>
      </div>
      {!st.ok && st.why === "ios-install" ? (
        <p className="push-ios">On iPhone, add Crewly to your Home Screen first: tap <Share size={14} /> then <PlusSquare size={14} /> <b>Add to Home Screen</b>, open it from there, and turn notifications on.</p>
      ) : !st.ok ? (
        <p className="muted small">This browser can&rsquo;t do notifications.</p>
      ) : st.blocked ? (
        <p className="muted small">Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.</p>
      ) : st.on ? (
        <button className="ghost slim" onClick={off} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <BellOff size={15} />} Turn off on this device</button>
      ) : (
        <button className="push-go" onClick={on} disabled={busy}>{busy ? <Loader2 size={17} className="spin" /> : <Bell size={17} />} Turn on notifications</button>
      )}
      {msg && <p className="muted small push-msg">{msg}</p>}
    </section>
  );
}
