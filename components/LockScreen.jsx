"use client";

import { useEffect, useRef, useState } from "react";
import { ScanFace, Loader2, KeyRound, LogOut, Lock, CloudOff } from "lucide-react";
import { signOutSafely } from "@/lib/offline";
import CrewlyLogo from "@/components/CrewlyLogo";
import { LOCK_MODES, lockMode, setLockMode, faceOnHere, unlockWithPasskey, unlockWithPassword, registerPasskey, deviceName, markAskedAboutFace } from "@/lib/applock";

// Shown instead of the app until it's unlocked. Nothing behind it has loaded.
export function LockScreen({ account, onUnlock, required = false }) {
  const [when, setWhen] = useState(() => lockMode(required));
  const [face, setFace] = useState(faceOnHere());
  const [pw, setPw] = useState(!faceOnHere());
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const tried = useRef(false);
  const first = String((account.profile && account.profile.full_name) || "").split(" ")[0];

  async function tryFace() {
    setBusy("face"); setErr("");
    const r = await unlockWithPasskey();
    setBusy("");
    if (r.ok) return onUnlock();
    if (!faceOnHere()) { setFace(false); setPw(true); }
    if (!r.cancelled) setErr(r.error); else setErr("");
  }
  // prompt Face ID straight away when the lock opens (some phones need a tap first; the button is there)
  useEffect(() => { if (face && !tried.current) { tried.current = true; tryFace(); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function tryPassword(e) {
    e.preventDefault();
    setBusy("pw"); setErr("");
    const r = await unlockWithPassword(account.user.email, password);
    setBusy("");
    if (r.ok) { setPassword(""); onUnlock(); } else setErr(r.error);
  }

  return (
    <div className="lock-screen">
      <div className="lock-card">
        <div className="lock-logo"><CrewlyLogo size={52} /></div>
        <p className="lock-co">{(account.company && account.company.name) || "Crewly"}</p>
        <h1>Welcome back{first ? `, ${first}` : ""}</h1>
        <p className="lock-sub"><Lock size={13} /> Locked to keep your clients and numbers private.</p>
        {typeof navigator !== "undefined" && navigator.onLine === false && <p className="lock-sub"><CloudOff size={13} /> No signal. Unlocking is checked on this phone.</p>}
        {face && (
          <button className="lock-face" onClick={tryFace} disabled={!!busy}>
            {busy === "face" ? <Loader2 size={22} className="spin" /> : <ScanFace size={22} />} Unlock with Face ID
          </button>
        )}
        {pw ? (
          <form className="lock-pw" onSubmit={tryPassword}>
            <label className="field"><span>Password for {account.user.email}</span>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={!face} /></label>
            <button className="primary" disabled={!!busy || !password}>{busy === "pw" ? <Loader2 size={18} className="spin" /> : <KeyRound size={18} />} Unlock</button>
          </form>
        ) : (
          <button className="link-btn lock-link" onClick={() => { setPw(true); setErr(""); }}>Use password instead</button>
        )}
        {err && <p className="auth-msg">{err}</p>}
        <label className="lock-when">Ask for my password
          <select data-act="lock-when" value={when} onChange={(e) => { setWhen(e.target.value); setLockMode(e.target.value); }}>
            {LOCK_MODES.filter((m) => !(required && m.key === "never")).map((m) => <option key={m.key} value={m.key}>{m.key === "never" ? "Never on this device" : m.label.replace(/^After/, "after").replace(/^Every/, "every")}</option>)}
          </select>
        </label>
        <button className="link-btn lock-link" onClick={async () => { if (await signOutSafely()) window.location.href = "/login"; }}><LogOut size={14} /> Sign in as someone else</button>
      </div>
    </div>
  );
}

// After signing in on a phone that can do it: "Use Face ID to unlock Crewly on this phone?"
export function FacePrompt({ onDone }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function turnOn() {
    setBusy(true); setErr("");
    const r = await registerPasskey(deviceName());
    setBusy(false);
    if (r.ok) { markAskedAboutFace(); onDone(true); } else setErr(r.error);
  }
  return (
    <div className="dash-overlay" onClick={() => { markAskedAboutFace(); onDone(false); }}>
      <div className="dash-sheet glass lock-ask" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Turn on Face ID">
        <div className="grab" />
        <div className="lock-ask-ico"><ScanFace size={34} /></div>
        <h2>Use Face ID to unlock Crewly on this phone?</h2>
        <p className="muted small">Your clients, quotes and money stay private if someone else picks up your phone. Your face never leaves your phone; Crewly only gets a yes/no.</p>
        {err && <p className="auth-msg">{err}</p>}
        <button className="abtn" onClick={turnOn} disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <ScanFace size={18} />} Turn on</button>
        <button className="link-btn lock-link" onClick={() => { markAskedAboutFace(); onDone(false); }}>Not now</button>
        <p className="muted small" style={{ textAlign: "center" }}>You can change this any time in Settings → Account.</p>
      </div>
    </div>
  );
}
