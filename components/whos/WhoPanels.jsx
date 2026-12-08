"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import WhoList from "@/components/whos/WhoList";
import { useTeamClock } from "@/components/whos/useTeamClock";

const reduced = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz = () => { try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* not supported */ } };

// Drag with a finger or mouse: calls move(dy) while dragging and end(dy, velocity px/ms) on release.
function useDrag(move, end) {
  const s = useRef(null);
  return {
    onPointerDown(e) {
      if (e.button != null && e.button !== 0) return;
      s.current = { y: e.clientY, t: performance.now(), lastY: e.clientY, lastT: performance.now(), moved: false };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
    },
    onPointerMove(e) {
      if (!s.current) return;
      const dy = e.clientY - s.current.y;
      if (Math.abs(dy) > 4) s.current.moved = true;
      s.current.v = (e.clientY - s.current.lastY) / Math.max(1, performance.now() - s.current.lastT);
      s.current.lastY = e.clientY; s.current.lastT = performance.now();
      move(dy);
    },
    onPointerUp(e) {
      if (!s.current) return;
      const dy = e.clientY - s.current.y;
      const moved = s.current.moved;
      const v = s.current.v || 0;
      s.current = null;
      end(dy, v, moved);
    },
    onPointerCancel() { if (s.current) { s.current = null; end(0, 0, false); } },
  };
}

// Bottom sheet (tap the dashboard card). Swipe down on the top part, tap outside, or Close.
export function WhoSheet({ data, startWith, onClose, account }) {
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useDrag((d) => { setDragging(true); setDy(Math.max(0, d)); }, (d, v) => { setDragging(false); if (d > 110 || v > 0.6) onClose(); else setDy(0); });
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="dash-overlay who-overlay" onClick={onClose}>
      <div className="dash-sheet glass who-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Who's working"
        style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: dragging ? "none" : undefined }}>
        <div className="who-drag" {...drag}>
          <div className="grab" />
          <div className="who-title"><h2>Who&rsquo;s working</h2><button className="icon-plain" onClick={onClose} onPointerDown={(e) => e.stopPropagation()} aria-label="Close"><X size={20} /></button></div>
        </div>
        <WhoList data={data} startWith={startWith} onNavigate={onClose} account={account} />
      </div>
    </div>,
    document.body,
  );
}

// Pull-down from the top, like the iPhone's Notification Centre. Mounted once in the app shell.
export function WhoPulldown({ data, account }) {
  const panel = useRef(null);
  const [h, setH] = useState(520);
  const [pos, setPos] = useState(0);        // 0 closed … 1 open
  const [dragging, setDragging] = useState(false);
  const open = pos === 1;

  useEffect(() => {
    const measure = () => panel.current && setH(panel.current.offsetHeight || 520);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [data.rows.length]);
  useEffect(() => {
    if (!open) return;
    const k = (e) => { if (e.key === "Escape") setPos(0); };
    window.addEventListener("keydown", k);
    document.documentElement.classList.add("who-open");
    return () => { window.removeEventListener("keydown", k); document.documentElement.classList.remove("who-open"); };
  }, [open]);

  // don't start over typing, another sheet, or the menu
  const blocked = () => {
    const a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable)) return true;
    return !!document.querySelector(".dash-overlay, .side.open, .lock-screen");
  };
  const snap = (to) => { setDragging(false); setPos(to); if (to === 1) buzz(); };

  const pull = useDrag(
    (d) => { if (open || blocked()) return; setDragging(true); setPos(Math.max(0, Math.min(1, d / h))); },
    (d, v, moved) => {
      if (open) return;
      if (!moved) { if (!blocked()) snap(1); return; }          // a tap opens it too
      if (blocked()) return snap(0);
      snap(d > h / 3 || v > 0.6 ? 1 : 0);
    },
  );
  const push = useDrag(
    (d) => { setDragging(true); setPos(Math.max(0, Math.min(1, 1 + d / h))); },
    (d, v, moved) => { if (!moved) return snap(0); snap(d < -h / 4 || v < -0.6 ? 0 : 1); },
  );

  const slide = !reduced();
  const style = slide
    ? { transform: `translateY(${(pos - 1) * 100}%)`, transition: dragging ? "none" : undefined }
    : { transform: "none", opacity: pos, transition: dragging ? "none" : undefined };

  return (
    <>
      <button className={`who-pull${data.working ? " on" : ""}`} aria-label={`Show who's working: ${data.working} working`} aria-expanded={open} {...pull}>
        <span className="who-pull-bar" />
        {data.working > 0 && <span className="who-pull-n"><i className="tc-dot in" /> {data.working}</span>}
      </button>
      <button className="who-desk ghost-sm" onClick={() => setPos(open ? 0 : 1)} aria-expanded={open}>
        <i className={`tc-dot ${data.working ? "in" : "out"}`} /> Who&rsquo;s working ({data.working})
      </button>
      {pos > 0 && <div className="who-scrim" style={{ opacity: pos }} onClick={() => snap(0)} aria-hidden />}
      <div ref={panel} className={`who-top glass${pos > 0 ? " shown" : ""}`} style={style} role="dialog" aria-modal={open} aria-hidden={pos === 0} aria-label="Who's working">
        <div className="who-top-body">
          <div className="who-title"><h2>Who&rsquo;s working</h2><button className="icon-plain" onClick={() => snap(0)} aria-label="Close"><X size={20} /></button></div>
          <WhoList data={data} onNavigate={() => snap(0)} account={account} />
        </div>
        <button className="who-top-grab" aria-label="Close who's working" {...push}><span className="who-pull-bar" /></button>
      </div>
    </>
  );
}

// App shell mount: only for owners/managers, only once the time clock (039) is on.
export function WhoPullMount({ account }) {
  const data = useTeamClock(account);
  if (!data.ready) return null;
  return <WhoPulldown data={data} account={account} />;
}
