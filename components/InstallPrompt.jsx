"use client";

import { useEffect, useState } from "react";
import { Download, Share, PlusSquare, X } from "lucide-react";
import CrewlyLogo from "@/components/CrewlyLogo";

const DISMISS_KEY = "crewly_install_dismissed";

// Registers the service worker and offers "Install Crewly" (Android/desktop button, iPhone steps).
export default function InstallPrompt() {
  const [deferred, setDeferred] = useState(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    let dismissed = false;
    try {
      dismissed = Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < 14 * 864e5;
    } catch {}
    if (standalone || dismissed) return;

    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    const timer = isIos ? setTimeout(() => { setIos(true); setShow(true); }, 4000) : null;

    const onPrompt = (e) => {
      e.preventDefault();
      setDeferred(e);
      setShow(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", () => setShow(false));
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, []);

  function dismiss() {
    setShow(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
  }

  async function install() {
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    if (outcome === "accepted") setShow(false);
    else dismiss();
  }

  if (!show) return null;
  return (
    <div className="inst" role="dialog" aria-label="Install Crewly">
      <CrewlyLogo size={44} />
      <div className="inst-text">
        <b>Install Crewly</b>
        {ios ? (
          <span>Tap <Share size={14} /> then <PlusSquare size={14} /> <em>Add to Home Screen</em></span>
        ) : (
          <span>Full screen, on your home screen, opens in a tap.</span>
        )}
      </div>
      {!ios && <button className="inst-go" onClick={install}><Download size={16} /> Install</button>}
      <button className="icon-plain inst-x" onClick={dismiss} aria-label="Not now"><X size={18} /></button>
    </div>
  );
}
