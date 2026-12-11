"use client";

import { useEffect, useState } from "react";
import { Loader2, ScanFace, Smartphone, Trash2, LogOut, ShieldCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { forgetOffline } from "@/lib/offline";
import { setupMsg } from "@/lib/dbUpdates";
import { LOCK_MODES, lockMode, setLockMode, lockReady, lockRequired, passkeysSupported, registerPasskey, deviceName, myDevices, removeDevice, thisDeviceId, setFaceHere } from "@/lib/applock";

// Settings → Account → Security: when the app locks, Face ID on this device, devices, sign out everywhere.
export default function SecuritySettings({ account }) {
  const [ready, setReady] = useState(null);
  const [required, setRequired] = useState(false);
  const [mode, setMode] = useState("always");
  const [canFace, setCanFace] = useState(false);
  const [devices, setDevices] = useState([]);
  const [here, setHere] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  async function refresh() {
    setDevices(await myDevices());
    setHere(thisDeviceId());
  }
  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    (async () => {
      const ok = await lockReady();
      setReady(ok);
      if (!ok) return;
      const req = await lockRequired(account);
      setRequired(req);
      setMode(lockMode(req));
      setCanFace(await passkeysSupported());
      refresh();
    })();
  }, [account]);
  if (!account || account.mode !== "cloud") return null;
  if (ready === null) return <section className="panel"><Loader2 className="spin" /></section>;
  if (!ready) return <section className="panel"><h2>Security</h2><p className="muted small">App lock with Face ID: {setupMsg("037")}</p></section>;

  const faceHere = !!here && devices.some((d) => d.id === here);
  async function turnOn() {
    setBusy("on"); setMsg("");
    const r = await registerPasskey(deviceName());
    setBusy("");
    if (r.error) setMsg(r.error); else { setMsg("Face ID unlock is on for this device."); refresh(); }
  }
  async function remove(d) {
    setBusy(d.id); setMsg("");
    const er = await removeDevice(d.id);
    setBusy("");
    if (er) return setMsg(er);
    if (d.id === here) setFaceHere(null);
    setMsg(`${d.device_name} can no longer unlock with Face ID.`);
    refresh();
  }
  async function signOutEverywhere() {
    if (!window.confirm("Sign out of Crewly on every phone and computer, including this one?")) return;
    await supabase.auth.signOut({ scope: "global" });
    await forgetOffline(); // this phone's offline copy goes too
    window.location.href = "/login";
  }

  return (
    <section className="panel sec-set">
      <h2 className="sec-title"><ShieldCheck size={18} /> Security</h2>
      <label className="field"><span>Ask for Face ID or password</span>
        <select className="qb-select" value={mode} onChange={(e) => { setMode(e.target.value); setLockMode(e.target.value); setMsg("Saved for this device."); }}>
          {LOCK_MODES.map((m) => <option key={m.key} value={m.key} disabled={required && m.key === "never"}>{m.label}</option>)}
        </select>
      </label>
      {required && <p className="muted small">Your company requires the app lock, so &ldquo;Never&rdquo; isn&rsquo;t available.</p>}

      <div className="sec-row">
        <ScanFace size={20} />
        <div className="grow"><b>Face ID unlock on this device</b>
          <small className="muted">{!canFace ? "This phone or browser can't do Face ID / fingerprint unlock. You'll use your password." : faceHere ? "On. Unlock with Face ID, Touch ID or fingerprint." : "Off. You'll unlock with your password."}</small></div>
        {canFace && (faceHere
          ? <button className="ghost-sm" disabled={!!busy} onClick={() => remove(devices.find((d) => d.id === here))}>Turn off</button>
          : <button className="primary-sm" disabled={!!busy} onClick={turnOn}>{busy === "on" ? <Loader2 size={15} className="spin" /> : null} Turn on</button>)}
      </div>

      {devices.length > 0 && (
        <>
          <h3 className="plan-sub">Devices with Face ID unlock</h3>
          <ul className="sec-devs">
            {devices.map((d) => (
              <li key={d.id}>
                <Smartphone size={18} />
                <div className="grow"><b>{d.device_name}{d.id === here ? " (this device)" : ""}</b>
                  <small className="muted">Added {new Date(d.created_at).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}{d.last_used_at ? ` · last used ${new Date(d.last_used_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : ""}</small></div>
                <button className="icon-plain" disabled={!!busy} onClick={() => remove(d)} aria-label={`Remove ${d.device_name}`}>{busy === d.id ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />}</button>
              </li>
            ))}
          </ul>
          <p className="muted small">Lost a phone? Remove it here and it can&rsquo;t unlock with Face ID any more.</p>
        </>
      )}
      {msg && <p className="muted small">{msg}</p>}
      <button className="ghost sec-out" onClick={signOutEverywhere}><LogOut size={16} /> Sign out everywhere</button>
    </section>
  );
}
