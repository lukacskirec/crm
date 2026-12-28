"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Compass, X, ChevronLeft, ChevronRight, Sparkles, HelpCircle, PlayCircle, Volume2, VolumeX, Pause, Play, RotateCcw } from "lucide-react";
import { voicePrefs, setVoicePrefs, canSpeak, isIOS, whenVoices, speak, stopSpeaking, pauseSpeaking, resumeSpeaking, SPEEDS } from "@/lib/tourVoice";
import { PAGES } from "@/lib/settings";
import { isOffline } from "@/lib/offline";
import {
  TOURS, roleOf, mainTourId, stepAllowed, newToursFor, pageSteps,
  loadTours, saveTours, takeNewAccountFlag, readSavedTours,
} from "@/lib/tours";

const TourContext = createContext({ start: () => {}, state: null, reset: () => {}, hideCard: () => {}, role: "owner", ready: false });
export const useTour = () => useContext(TourContext);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const busyScreen = () => !!document.querySelector(".dash-overlay, .sheet.open, .lock-screen, .tour-layer");
function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== "hidden" && st.display !== "none";
}
function findTarget(selectors) {
  for (const sel of selectors || []) {
    for (const el of document.querySelectorAll(sel)) if (visible(el)) return el;
  }
  return null;
}
async function waitFor(selectors, ms = 3500) {
  const end = Date.now() + ms;
  const preferUntil = Date.now() + 1500; // give the real element (e.g. the board) a moment to load before the title
  for (;;) {
    const el = findTarget(selectors.length > 1 && Date.now() < preferUntil ? selectors.slice(0, -1) : selectors);
    if (el || Date.now() > end) return el;
    await sleep(120);
  }
}
let safe = null;
function safeAreas() {
  if (safe) return safe;
  const p = document.createElement("div");
  p.style.cssText = "position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)";
  document.body.appendChild(p);
  const cs = getComputedStyle(p);
  safe = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  p.remove();
  return safe;
}

// Each page has its own app shell, so the shell (and this provider) is rebuilt on every page change. A tour
// that moves between pages keeps going because its state lives here, outside React, not in the component.
const store = { run: null, offer: "", state: null, uid: null, synced: false, token: 0, setMenu: () => {}, subs: new Set() };
const emit = () => store.subs.forEach((f) => f());
const here = () => (typeof window !== "undefined" ? window.location.pathname + window.location.search : "");

// Mounted once in the app shell. canSee(pageKey) = this person can open that page; setMenu(open) opens the
// side menu on a phone; page = the current page key; featureOn(tool) = a plan tool (e.g. "designs") is switched on.
export function TourProvider({ account, canSee, featureOn = () => true, setMenu, page, pathname, children }) {
  const router = useRouter();
  const role = roleOf(account);
  const [, rerender] = useReducer((x) => x + 1, 0);
  useEffect(() => { store.subs.add(rerender); return () => { store.subs.delete(rerender); }; }, []);
  useEffect(() => { store.setMenu = setMenu; }, [setMenu]);
  const cloud = !!(account && account.mode === "cloud" && account.user);
  const uid = account && account.user ? account.user.id : null;
  // a new page briefly has no account while it loads: keep going. Only a different person signing in resets.
  if (uid && store.uid !== uid) {
    if (store.uid) { store.state = null; store.run = null; store.offer = ""; store.token++; }
    store.uid = uid;
    if (!store.state) store.state = readSavedTours(uid);
  }
  const state = store.state;
  const run = store.run;
  const offer = store.offer;
  const setRun = (r) => { store.run = typeof r === "function" ? r(store.run) : r; emit(); };
  const setOffer = (o) => { store.offer = o; emit(); };
  const runRef = { get current() { return store.run; } };
  const active = { get current() { return store.token; }, set current(v) { store.token = v; } }; // bumps on start / close
  const menu = (open) => store.setMenu(open);

  const update = useCallback((fn) => {
    if (!account || !account.user || account.user.id !== store.uid) return; // never save under no one, or someone else
    const next = fn(store.state || readSavedTours(store.uid) || { finished: {}, dismissed: {}, current: null, offer: null });
    store.state = saveTours(account, next);
    emit();
  }, [account]);

  useEffect(() => {
    // the copy on this phone shows straight away; the saved one (any device) replaces it if it's newer
    if (cloud && !store.synced) loadTours(account).then((t) => { if (store.uid === uid && (!store.state || (t.updatedAt || 0) >= (store.state.updatedAt || 0))) { store.state = t; emit(); } store.synced = true; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, uid]);

  // the steps this person will actually see (their role, pages they can open)
  const stepsFor = useCallback((tourId) => {
    const t = TOURS[tourId];
    if (!t) return [];
    return t.steps.filter((s) => stepAllowed(s, role) && (!s.page || canSee(s.page)) && (!s.feature || featureOn(s.feature)) && !(s.unless && canSee(s.unless)));
  }, [role, canSee, featureOn]);

  // ---------- running ----------
  // a step that throws is skipped, never leaves the tour frozen
  const goTo = useCallback(async (tour, steps, i, dir = 1) => {
    try { await goToRaw(tour, steps, i, dir); } catch {
      if (i + dir >= 0 && i + dir < steps.length) return goTo(tour, steps, i + dir, dir);
      setRun(null); menu(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, update]);
  const goToRaw = async (tour, steps, i, dir = 1) => {
    const token = active.current;
    const track = tour !== "page"; // the ? mini-tours aren't saved as progress
    for (;;) {
      if (i < 0) i = 0;
      if (i >= steps.length) { // finished
        setRun(null); menu(false);
        if (track) update((s) => ({ ...s, finished: { ...s.finished, [tour]: Date.now() }, current: null }));
        return;
      }
      const step = steps[i];
      if (track) update((s) => ({ ...s, current: { tour, step: i, total: steps.length } }));
      setRun((r) => (r ? { ...r, i, loading: true } : { tour, steps, i, el: null, loading: true }));
      if (step.page) {
        const href = step.href || (PAGES[step.page] || {}).href || "/";
        if (!here().startsWith(href)) {
          menu(false);
          router.push(href);
          const end = Date.now() + 6000;
          while (!here().startsWith(href) && Date.now() < end) await sleep(100);
          await sleep(150); // let the new page's shell mount
        }
      }
      if (token !== active.current) return; // closed while moving
      let el = null;
      if (step.target) {
        if (step.menu) {
          const side = document.querySelector(".side");
          const hidden = side && side.getBoundingClientRect().right <= 4;
          if (hidden) { menu(true); await sleep(reduced() ? 50 : 320); }
        } else menu(false);
        el = await waitFor(step.target);
        if (token !== active.current) return;
        if (!el) { i += dir; if (i < 0) { dir = 1; i = 0; } continue; } // not on screen for them: skip it
        el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced() ? "auto" : "smooth" });
        await sleep(reduced() ? 60 : 380);
        if (token !== active.current) return;
      } else menu(false);
      setRun({ tour, steps, i, el, loading: false });
      return;
    }
  };

  const start = useCallback((tourId, { at = 0, steps: only } = {}) => {
    const steps = only || stepsFor(tourId);
    if (!steps.length) return;
    setOffer("");
    if (TOURS[tourId] && !TOURS[tourId].whatsNew) { try { localStorage.setItem("crewly_tips_off", "1"); } catch { /* private mode */ } }
    document.querySelectorAll(".ptip").forEach((el) => { el.style.display = "none"; });
    active.current++;
    goTo(tourId, steps, Math.min(at, steps.length - 1), 1);
  }, [goTo, stepsFor]);

  const close = useCallback((how) => {
    const r = runRef.current;
    active.current++;
    setRun(null); menu(false);
    if (!r) return;
    if (r.tour === "page") return;
    update((s) => ({ ...s, current: how === "skip" ? null : s.current, dismissed: how === "skip" ? { ...s.dismissed, [r.tour]: Date.now() } : s.dismissed }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update]);

  // "Reset tours": the welcome offer, the dashboard card and the What's new pills come back
  const dismiss = useCallback((id) => update((s) => ({ ...s, dismissed: { ...s.dismissed, [id]: Date.now() } })), [update]);
  const reset = useCallback(() => update(() => ({ finished: {}, dismissed: {}, current: null, offer: { at: Date.now() } })), [update]);
  // the "Take the tour" card on the dashboard: closing it hides the card only, it doesn't count as taking the tour
  const hideCard = useCallback(() => update((s) => ({ ...s, cardHidden: Date.now() })), [update]);

  // ---------- offers: welcome card, continue pill, What's new pill ----------
  useEffect(() => {
    if (!state || !cloud || run) return;
    const main = mainTourId(role);
    const done = (id) => !!(state.finished[id] || state.dismissed[id]);
    const t = setTimeout(() => {
      if (isOffline() || busyScreen() || runRef.current) return;
      if (state.current && TOURS[state.current.tour] && !done(state.current.tour)) { setOffer("continue"); return; }
      if (!done(main)) {
        const fresh = takeNewAccountFlag() || (account.company && account.company.created_at && Date.now() - new Date(account.company.created_at).getTime() < 3 * 86400000 && role !== "crew" && role !== "rep");
        if (!state.offer && fresh) {
          // brand new: the welcome tour covers what's new, so those pills never show
          update((s) => ({ ...s, offer: { at: Date.now() }, dismissed: { ...s.dismissed, ...Object.fromEntries(newToursFor(role).map((n) => [n.id, Date.now()])) } }));
          setOffer("welcome");
          return;
        }
        if (state.offer && !state.offer.reminded && state.offer.remindAt && Date.now() >= state.offer.remindAt) {
          update((s) => ({ ...s, offer: { ...s.offer, reminded: true } }));
          setOffer("welcome");
          return;
        }
        if (state.offer && !state.offer.remindAt) { setOffer("welcome"); return; } // closed the app without choosing
      }
      const next = newToursFor(role).find((n) => !done(n.id));
      setOffer(next ? `new:${next.id}` : "");
    }, 1500);
    return () => clearTimeout(t);
  }, [state, cloud, run, role, account, update, pathname]);

  const later = () => {
    setOffer("");
    update((s) => (s.offer && s.offer.reminded
      ? { ...s, dismissed: { ...s.dismissed, [mainTourId(role)]: Date.now() } }
      : { ...s, offer: { ...(s.offer || { at: Date.now() }), remindAt: Date.now() + 86400000 } }));
  };

  // ---------- the "?" on each page header ----------
  const [head, setHead] = useState(null);
  // design pages: ? plays the Design Studio tour on the list, the drawing tour inside a design
  const designTour = page === "designs" ? (/^\/designs\/[^/?#]+/.test(pathname || "") ? "topic-design-editor" : "topic-designs") : null;
  const helpSteps = designTour ? stepsFor(designTour).filter((s) => s.page === "designs" && s.id !== "d1" && s.id !== "d3e")
    : page ? pageSteps(role, page).filter((s) => (!s.page || canSee(s.page)) && (!s.feature || featureOn(s.feature)) && !s.href) : [];
  useEffect(() => {
    setHead(null);
    if (!helpSteps.length) return;
    let n = 0;
    const t = setInterval(() => {
      const h = document.querySelector("main .page-top, main .dash-top");
      if (h || ++n > 40) { clearInterval(t); if (h) setHead(h); }
    }, 150);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, helpSteps.length]);

  const newTour = offer.startsWith("new:") ? TOURS[offer.slice(4)] : null;
  const cur = state && state.current;

  return (
    <TourContext.Provider value={{ start, state, reset, hideCard, role, stepsFor, dismiss, ready: cloud && !!state, running: !!run }}>
      {children}
      {head && helpSteps.length > 0 && createPortal(
        <button className="tour-help" data-tour="help" onClick={() => start("page", { steps: helpSteps })} aria-label="Quick tour of this page" title="Quick tour of this page"><HelpCircle size={19} /></button>,
        head,
      )}
      {run && !run.loading && <Spotlight run={run} onNext={() => goTo(run.tour, run.steps, run.i + 1, 1)} onBack={() => goTo(run.tour, run.steps, run.i - 1, -1)} onClose={close} />}
      {run && run.loading && createPortal(
        <div className="tour-layer tour-wait">
          <div className="tour-wait-card" role="status">
            <span>Loading the next step&hellip;</span>
            <button onClick={() => close("skip")}>Skip tour</button>
          </div>
        </div>, document.body)}
      {!run && offer === "welcome" && createPortal(
        <div className="dash-overlay tour-offer-wrap">
          <div className="dash-sheet glass tour-offer" role="dialog" aria-labelledby="tour-offer-h">
            <div className="tour-offer-ico"><Compass size={30} /></div>
            <h2 id="tour-offer-h">Want a {role === "crew" ? "1-minute" : "2-minute"} tour of Crewly?</h2>
            <p className="muted">We&rsquo;ll show you where everything is. Skip any time.</p>
            <button className="primary" autoFocus onClick={() => start(mainTourId(role))}><PlayCircle size={18} /> Start the tour</button>
            <button className="ghost" onClick={later}>Maybe later</button>
          </div>
        </div>, document.body)}
      {!run && offer === "continue" && cur && (
        <div className="tour-pill" role="status">
          <Compass size={16} />
          <button className="tour-pill-go" onClick={() => start(cur.tour, { at: cur.step })}>Continue tour (step {cur.step + 1} of {cur.total})</button>
          <button className="tour-pill-x" aria-label="Stop the tour" onClick={() => { setOffer(""); update((s) => ({ ...s, current: null, dismissed: { ...s.dismissed, [cur.tour]: Date.now() } })); }}><X size={15} /></button>
        </div>
      )}
      {!run && newTour && (
        <div className="tour-pill new" role="status">
          <Sparkles size={16} />
          <button className="tour-pill-go" onClick={() => { update((s) => ({ ...s, finished: { ...s.finished, [newTour.id]: Date.now() } })); start(newTour.id); }}>
            New in Crewly: <b>{newTour.label}</b> <span>Show me ({newTour.secs} sec)</span>
          </button>
          <button className="tour-pill-x" aria-label="Dismiss" onClick={() => { setOffer(""); update((s) => ({ ...s, dismissed: { ...s.dismissed, [newTour.id]: Date.now() } })); }}><X size={15} /></button>
        </div>
      )}
    </TourContext.Provider>
  );
}

// The dimmed page with the element cut out, and the bubble beside it.
// a step's words, with the one being read highlighted (offset = where this text starts in "Title. Text")
function Said({ text, offset, hi }) {
  const ws = []; const re = /(\s+)|(\S+)/g; let m; let i = 0;
  while ((m = re.exec(text))) {
    if (m[1]) { ws.push(m[1]); continue; }
    const at = offset + m.index, end = at + m[2].length;
    ws.push(<span key={i++} className={hi != null && hi >= at && hi < end ? "tour-said" : undefined}>{m[2]}</span>);
  }
  return <>{ws}</>;
}

function Spotlight({ run, onNext, onBack, onClose }) {
  const step = run.steps[run.i];
  // ---- Read it to me ----
  const [vp, setVp] = useState(() => (typeof window === "undefined" ? { on: false } : voicePrefs()));
  const [voices, setVoices] = useState([]);
  const [noVoice, setNoVoice] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hi, setHi] = useState(null);
  const [noVoiceNote] = useState(() => { try { if (localStorage.getItem("tour_voice_none_v1")) return false; } catch { /* private */ } return true; });
  const stopRef = useRef(() => {});
  useEffect(() => {
    const none = () => { setNoVoice(true); try { setTimeout(() => localStorage.setItem("tour_voice_none_v1", "1"), 4000); } catch { /* private */ } };
    if (!canSpeak()) { none(); return; }
    let live = true;
    whenVoices().then((v) => { if (!live) return; setVoices(v); if (!v.length) none(); });
    const onPrefs = (e) => setVp(e.detail);
    window.addEventListener("crewly-tour-voice", onPrefs);
    return () => { live = false; window.removeEventListener("crewly-tour-voice", onPrefs); };
  }, []);
  const title = step.title, body = step.text;
  const said = `${title}. ${body}`;
  const readStep = useCallback(() => {
    stopRef.current();
    setHi(null); setPaused(false); setSpeaking(true);
    stopRef.current = speak(said, {
      voice: vp.voice, speed: vp.speed,
      onWord: (i) => setHi(i),
      onEnd: () => { setSpeaking(false); setHi(null); if (vp.auto && run.i < run.steps.length - 1) setTimeout(() => onNext(), 700); },
    });
  }, [said, vp.voice, vp.speed, vp.auto, run.i, run.steps.length, onNext]);
  // each new step is read when Read it to me is on; stop when the step changes, the tour closes or the page goes away
  useEffect(() => {
    if (vp.on && !noVoice) readStep();
    return () => { stopRef.current(); setSpeaking(false); setHi(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.i, vp.on, noVoice]);
  useEffect(() => {
    const vis = () => { if (document.visibilityState === "hidden") { stopSpeaking(); setSpeaking(false); setHi(null); } };
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); stopSpeaking(); };
  }, []);
  const toggleVoice = () => { const on = !vp.on; setVp(setVoicePrefs({ on })); if (!on) { stopSpeaking(); setSpeaking(false); setHi(null); } };
  const playPause = () => {
    if (!speaking) { readStep(); return; }
    if (paused) { resumeSpeaking(); setPaused(false); } else { pauseSpeaking(); setPaused(true); }
  };
  const [rect, setRect] = useState(null);
  const [pos, setPos] = useState(null);
  const bubble = useRef(null);

  const measure = useCallback(() => {
    if (!run.el || !run.el.isConnected) { setRect(null); return; }
    const r = run.el.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom, right: r.right });
  }, [run.el]);
  useEffect(() => {
    measure();
    const on = () => measure();
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    const t = setInterval(on, 400);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("scroll", on, true); clearInterval(t); };
  }, [measure]);

  // place the bubble: below the element if it fits, else above, never off-screen or under the bottom bar
  useLayoutEffect(() => {
    const b = bubble.current;
    if (!b) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sa = safeAreas();
    const w = Math.min(360, vw - 24);
    const h = b.offsetHeight;
    let bottomLimit = vh - sa.bottom - 10;
    const bar = document.querySelector(".tabbar");
    if (bar && visible(bar) && !(run.el && bar.contains(run.el))) bottomLimit = Math.min(bottomLimit, bar.getBoundingClientRect().top - 10);
    const topLimit = sa.top + 10;
    if (!rect) { setPos({ left: (vw - w) / 2, top: Math.max(topLimit, (vh - h) / 2), w, arrow: "" }); return; }
    // phones: the card sits at the bottom of the screen, or at the top when the highlighted item is down there
    if (vw < 700) {
      const low = bottomLimit - h;
      const top = rect.bottom + 8 <= low ? low : rect.top - 8 - h >= topLimit ? topLimit : Math.max(topLimit, low);
      setPos({ left: (vw - w) / 2, top, w, arrow: "" });
      return;
    }
    const left = Math.max(12, Math.min(vw - w - 12, rect.left + rect.width / 2 - w / 2));
    let top;
    let arrow;
    if (rect.bottom + 14 + h <= bottomLimit) { top = rect.bottom + 14; arrow = "up"; }
    else if (rect.top - 14 - h >= topLimit) { top = rect.top - 14 - h; arrow = "down"; }
    else {
      // a tall item (like the side menu): sit beside it instead of on top of it
      const midTop = Math.max(topLimit, Math.min(bottomLimit - h, rect.top + Math.min(rect.height, vh) / 2 - h / 2));
      if (rect.right + 14 + w <= vw - 12) { setPos({ left: rect.right + 14, top: midTop, w, arrow: "" }); return; }
      if (rect.left - 14 - w >= 12) { setPos({ left: rect.left - 14 - w, top: midTop, w, arrow: "" }); return; }
      top = Math.max(topLimit, bottomLimit - h); arrow = "";
    }
    const ax = Math.max(18, Math.min(w - 18, rect.left + rect.width / 2 - left));
    setPos({ left, top, w, arrow, ax });
  }, [rect, run.i, run.el]);

  // keyboard, and focus into the bubble for screen readers
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape") { e.preventDefault(); onClose("skip"); }
      else if (e.key === "ArrowRight" || (e.key === "Enter" && !(e.target && e.target.tagName === "BUTTON"))) { e.preventDefault(); onNext(); }
      else if (e.key === "ArrowLeft" && run.i > 0) { e.preventDefault(); onBack(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onNext, onBack, onClose, run.i]);
  const placed = !!pos;
  useEffect(() => { const b = bubble.current; if (b && placed) b.focus({ preventScroll: true }); }, [run.i, placed]); // once it's visible

  const pad = 6;
  const hole = rect ? { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null;
  const last = run.i === run.steps.length - 1;
  return createPortal(
    <div className="tour-layer" onClick={(e) => e.stopPropagation()}>
      {hole ? <div className="tour-hole" style={hole} /> : <div className="tour-dim" />}
      <div ref={bubble} className={`tour-bubble glass${pos && pos.arrow ? ` arrow-${pos.arrow}` : ""}`} role="dialog" aria-modal="true"
        aria-labelledby="tour-title" aria-describedby="tour-text" tabIndex={-1}
        style={pos ? { left: pos.left, top: pos.top, width: pos.w, "--ax": `${pos.ax || 0}px` } : { visibility: "hidden" }}>
        <div className="tour-head">
          <div className="tour-count">{run.i + 1} of {run.steps.length}</div>
          {!noVoice && (
            <button className={`tour-speak${vp.on ? " on" : ""}`} onClick={toggleVoice} aria-pressed={!!vp.on} data-act="tour-speak">
              {vp.on ? <Volume2 size={16} /> : <VolumeX size={16} />} {vp.on ? "Reading aloud" : "Read it to me"}
            </button>
          )}
        </div>
        {noVoice && noVoiceNote && run.i === 0 && <p className="tour-novoice" data-act="tour-novoice">Read it to me isn&rsquo;t available on this device (it has no voices to read with).</p>}
        <h3 id="tour-title"><Said text={title} offset={0} hi={vp.on ? hi : null} /></h3>
        <p id="tour-text"><Said text={body} offset={title.length + 2} hi={vp.on ? hi : null} /></p>
        {vp.on && !noVoice && (
          <div className="tour-voice" data-act="tour-voice">
            <button onClick={playPause} aria-label={speaking && !paused ? "Pause" : "Play"} data-act="tour-play">{speaking && !paused ? <Pause size={16} /> : <Play size={16} />}</button>
            <button onClick={readStep} aria-label="Read this step again" data-act="tour-replay"><RotateCcw size={15} /></button>
            <div className="tour-speeds" role="group" aria-label="Speed">
              {SPEEDS.map((sp) => <button key={sp.key} className={vp.speed === sp.key ? "on" : ""} onClick={() => setVp(setVoicePrefs({ speed: sp.key }))} data-act={`tour-speed-${sp.key}`}>{sp.label}</button>)}
            </div>
            <label className="tour-auto"><input type="checkbox" checked={!!vp.auto} onChange={(e) => setVp(setVoicePrefs({ auto: e.target.checked }))} data-act="tour-auto" /> Auto-play</label>
            {voices.length > 1 && (
              <select value={vp.voice || (voices[0] && voices[0].voiceURI) || ""} onChange={(e) => setVp(setVoicePrefs({ voice: e.target.value }))} aria-label="Voice" data-act="tour-voice-pick">
                {voices.slice(0, 12).map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name.replace(/\s*\(.*\)$/, "")}</option>)}
              </select>
            )}
            {isIOS() && <p className="tour-ringer" data-act="tour-ringer">Can&rsquo;t hear it? Turn your ringer on (the silent switch) and the volume up.</p>}
          </div>
        )}
        <div className="tour-btns">
          <button className="tour-skip" onClick={() => onClose("skip")}>{last ? "Close" : "Skip tour"}</button>
          <span className="grow" />
          {run.i > 0 && <button className="tour-back" onClick={onBack} aria-label="Back"><ChevronLeft size={17} /> Back</button>}
          <button className="tour-next" onClick={onNext} data-act="tour-next">{last ? "Done" : <>Next <ChevronRight size={17} /></>}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// The "Take the tour" card at the top of the dashboard. Starts the main tour from step 1 (even if it's been
// done before). The X hides the card without marking the tour as done. "Reset tours" brings it back.
export function TourCard() {
  const { start, state, hideCard, role, stepsFor, ready, running } = useTour();
  if (!ready || running || !state || state.cardHidden) return null;
  const main = mainTourId(role);
  const n = stepsFor ? stepsFor(main).length : 0;
  if (!n) return null;
  const done = state.finished && state.finished[main];
  return (
    <div className="panel tour-card" data-tour="tour-card">
      <div className="tour-card-ico"><Compass size={22} /></div>
      <div className="grow">
        <b>{done ? "Take the tour again" : "New here? Take the tour"}</b>
        <p className="muted small">{role === "crew" ? "About a minute" : "About 2 minutes"} to see where everything is.</p>
      </div>
      <button className="primary slim" onClick={() => start(main)}><PlayCircle size={16} /> Start</button>
      <button className="tour-card-x" aria-label="Hide this card" onClick={hideCard}><X size={16} /></button>
    </div>
  );
}
