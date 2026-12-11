"use client";

import GettingStarted from "@/components/GettingStarted";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Pencil, Plus, Minus, Map as MapIcon, Quote as QuoteIcon, TrendingUp, CalendarRange,
  Wallet, FileText, DoorOpen, Users, LogOut, Loader2, X, ChevronRight, Maximize2,
  ChevronDown, PiggyBank, Coins, CalendarDays, CloudSun, Sun, Moon, Cloud, CloudFog, CloudDrizzle,
  CloudRain, CloudSnow, CloudLightning, Droplets, LocateFixed, Navigation, Target, Trophy, MessagesSquare, BellRing, MessageCircle, Star, Gift, Columns3, PanelRight, PanelLeft, Trash2, Minimize2,
} from "lucide-react";
import { useShell } from "@/components/AppShell";
import { formatJobTime } from "@/components/SchedulePage";
import LiveMap from "@/components/LiveMap";
import TimeClock from "@/components/TimeClock";
import WhosWorking from "@/components/WhosWorking";
import GoalsWidget from "@/components/goals/GoalsWidget";
import ChatWidget from "@/components/chat/ChatWidget";
import FollowupsWidget from "@/components/FollowupsWidget";
import ReviewsWidget from "@/components/ReviewsWidget";
import ReferralsWidget from "@/components/referrals/ReferralsWidget";
import PipelineWidget from "@/components/pipeline/PipelineWidget";
import InboxWidget from "@/components/inbox/InboxWidget";
import { weatherForCity, weatherForCoords, describe as describeWeather } from "@/lib/weather";
import { supabase, getAccount } from "@/lib/supabase";
import { quoteForDate } from "@/lib/quotes";
import { fireConfetti } from "@/lib/confetti";
import {
  WIDGETS, SIZES, EXPENSE_CATEGORIES, canSee, loadLayout, saveLayout, loadStats, addExpense, checkWins, sizesFor, splitMeta, withMeta,
  yearTotals, profitYears, formatMoney, greetingFor, greetingEmoji, partOfDay, firstName, todayISO,
} from "@/lib/dashboard";
import { setupMsg } from "@/lib/dbUpdates";

const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 8;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

// True when the phone is set to "reduce motion".
function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduce(m.matches);
    update();
    if (m.addEventListener) m.addEventListener("change", update);
    return () => m.removeEventListener && m.removeEventListener("change", update);
  }, []);
  return reduce;
}

// Counts up from the last shown number to the new one (0 on first load).
function CountUp({ value, format, reduce }) {
  const [shown, setShown] = useState(reduce ? value : 0);
  const shownRef = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const from = shownRef.current;
    if (from === value) return;
    const start = performance.now();
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / 800);
      const v = from + (value - from) * (1 - Math.pow(1 - k, 3));
      shownRef.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <>{format(settle(shown, value))}</>;
}
// Snap to the exact final value once we're basically there (avoids $12,449 flicker).
const settle = (shown, value) => (Math.abs(value - shown) < 0.5 ? value : shown);
const asCount = (v) => String(Math.round(v));

export default function Dashboard() {
  const router = useRouter();
  const [account, setAccount] = useState(null);
  const [layout, setLayout] = useState(null);
  const [stats, setStats] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [gallery, setGallery] = useState(false);
  const [pickSize, setPickSize] = useState({});
  const [toast, setToast] = useState("");
  const [wins, setWins] = useState({});
  const [profitYear, setProfitYear] = useState(() => new Date().getFullYear());
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [menu, setMenu] = useState(null);   // widget id whose edit menu is open
  const [bump, setBump] = useState(null);   // widget that just changed size (little pop)
  const [wideScreen, setWideScreen] = useState(false);
  const reduce = useReducedMotion();
  const { settings } = useShell();

  const gridRef = useRef(null);
  const sideRef = useRef(null);
  const tapRef = useRef(null);
  const itemEls = useRef(new Map());
  const prevPos = useRef(new Map());
  const layoutRef = useRef(null);
  const editingRef = useRef(false);
  const press = useRef(null); // long-press / drag gesture in progress
  const suppressClick = useRef(false);
  const toastTimer = useRef(null);

  layoutRef.current = layout;
  editingRef.current = editing;
  const wideScreenRef = useRef(false);
  wideScreenRef.current = wideScreen;

  const role = account && account.profile ? account.profile.role : null;
  const userId = account && account.user ? account.user.id : null;

  function flash(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }

  // ---------- load ----------
  useEffect(() => {
    (async () => {
      const acc = await getAccount();
      if (acc.mode === "cloud" && !acc.user) return router.replace("/login");
      if (acc.mode === "cloud" && !acc.company) return router.replace("/onboarding");
      setAccount(acc);
      const r = acc.profile ? acc.profile.role : null;
      const uid = acc.user ? acc.user.id : null;
      const [l, s] = await Promise.all([loadLayout(uid, r), loadStats(acc)]);
      setLayout(l);
      setStats(s);
      // Celebrate anything that went up since this person last opened the dashboard.
      const w = checkWins(uid, s);
      setWins(w);
      if (Object.keys(w).length) setTimeout(() => fireConfetti(), 900);
    })();
  }, [router]);

  // iPad / computer: room for the right-side column
  useEffect(() => {
    const m = window.matchMedia("(min-width: 900px)");
    const update = () => setWideScreen(m.matches);
    update();
    if (m.addEventListener) m.addEventListener("change", update); else m.addListener(update);
    return () => { if (m.removeEventListener) m.removeEventListener("change", update); else m.removeListener(update); };
  }, []);

  // Keep the greeting, date and daily quote current if the app stays open.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    const onShow = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  // ---------- smooth sliding when the order changes (FLIP) ----------
  useLayoutEffect(() => {
    if (!layout) return;
    const draggingId = press.current && press.current.dragging ? press.current.id : null;
    for (const item of layout) {
      const el = itemEls.current.get(item.id);
      if (!el) continue;
      const { left: x, top: y } = natural(el);
      const prev = prevPos.current.get(item.id);
      if (prev && item.id !== draggingId && (prev.x !== x || prev.y !== y)) {
        el.style.transition = "none";
        el.style.transform = `translate(${prev.x - x}px, ${prev.y - y}px)`;
        el.getBoundingClientRect(); // apply the jump before animating back
        el.style.transition = "transform .28s cubic-bezier(.2,.9,.3,1)";
        el.style.transform = "";
      }
      prevPos.current.set(item.id, { x, y });
    }
    if (draggingId) positionDrag();
  }, [layout, wideScreen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onResize = () => {
      for (const [id, el] of itemEls.current) { const n = natural(el); prevPos.current.set(id, { x: n.left, y: n.top }); }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ---------- press, long-press and drag ----------
  // where a widget sits without any animation transform (works in the main grid and the side column)
  function natural(el) {
    const c = el.parentElement ? el.parentElement.getBoundingClientRect() : { left: 0, top: 0 };
    return { left: c.left + el.offsetLeft, top: c.top + el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  }

  function positionDrag() {
    const p = press.current;
    const el = p && itemEls.current.get(p.id);
    if (!p || !el) return;
    const n = natural(el);
    el.style.transition = "none";
    el.style.transform = `translate(${p.lastX - p.offX - n.left}px, ${p.lastY - p.offY - n.top}px) scale(1.04)`;
  }

  function beginDrag() {
    const p = press.current;
    const el = itemEls.current.get(p.id);
    if (!el) return;
    const n = natural(el);
    p.dragging = true;
    p.offX = p.lastX - n.left;
    p.offY = p.lastY - n.top;
    p.lastSwap = 0;
    setDragId(p.id);
    positionDrag();
    p.raf = requestAnimationFrame(autoScroll);
  }

  // Move the picked-up widget to where the finger is: onto another widget (takes its spot, and its
  // column), or into an empty part of the side column / main grid.
  function swapIfOver() {
    const p = press.current;
    const full = layoutRef.current;
    if (!p || !full) return;
    if (Date.now() - p.lastSwap < 160) return;
    const { items, meta } = splitMeta(full);
    const sideActive = wideScreenRef.current && meta.sideOn;
    const px = p.lastX, py = p.lastY;
    const from = items.findIndex((i) => i.id === p.id);
    if (from < 0) return;
    const me = items[from];
    const inside = (r) => px >= r.left && px <= r.left + r.w && py >= r.top && py <= r.top + r.h;
    for (const item of items) {
      if (item.id === p.id) continue;
      const el = itemEls.current.get(item.id);
      if (!el || !inside(natural(el))) continue;
      const to = items.findIndex((i) => i.id === item.id);
      const next = items.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, sideActive ? { ...moved, side: !!item.side || undefined } : moved);
      p.lastSwap = Date.now();
      setLayout(withMeta(next.map(tidy), meta));
      return;
    }
    if (!sideActive) return;
    const box = (ref) => { const r = ref.current && ref.current.getBoundingClientRect(); return r ? { left: r.left, top: r.top, w: r.width, h: r.height } : null; };
    const sideBox = box(sideRef), mainBox = box(gridRef);
    // the empty space under the shorter column counts as that column
    if (sideBox && mainBox) { const bottom = Math.max(sideBox.top + sideBox.h, mainBox.top + mainBox.h) + 200; sideBox.h = bottom - sideBox.top; mainBox.h = bottom - mainBox.top; }
    const toSide = sideBox && inside(sideBox) && !me.side;
    const toMain = mainBox && inside(mainBox) && me.side;
    if (!toSide && !toMain) return;
    const next = items.filter((i) => i.id !== p.id);
    next.push({ ...me, side: toSide || undefined });
    p.lastSwap = Date.now();
    setLayout(withMeta(next.map(tidy), meta));
  }

  function onMove(e) {
    const p = press.current;
    if (!p || e.pointerId !== p.pointerId) return;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    if (p.dragging) {
      positionDrag();
      swapIfOver();
      return;
    }
    if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > MOVE_CANCEL_PX) {
      if (p.mode === "edit") beginDrag();
      else finishPress(); // finger moved: it's a scroll, not a long press
    }
  }

  function onTouchMove(e) {
    // Once a widget is picked up, stop the page from scrolling under the finger (edge auto-scroll still runs).
    if (press.current && press.current.dragging && e.cancelable) e.preventDefault();
  }

  // While a widget is held near the top or bottom of the screen, scroll the page (faster nearer the edge).
  function autoScroll() {
    const p = press.current;
    if (!p || !p.dragging) return;
    const top = 90, bottom = 120; // the bottom bar sits at the bottom on phones
    const h = window.innerHeight;
    let v = 0;
    if (p.lastY < top) v = -Math.ceil(((top - p.lastY) / top) * 18);
    else if (p.lastY > h - bottom) v = Math.ceil(((p.lastY - (h - bottom)) / bottom) * 18);
    if (v) {
      const before = window.scrollY;
      window.scrollBy(0, v);
      if (window.scrollY !== before) { positionDrag(); swapIfOver(); }
    }
    p.raf = requestAnimationFrame(autoScroll);
  }

  function finishPress() {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    if (p.raf) cancelAnimationFrame(p.raf);
    const h = p.handlers;
    window.removeEventListener("pointermove", h.move);
    window.removeEventListener("pointerup", h.up);
    window.removeEventListener("pointercancel", h.up);
    window.removeEventListener("touchmove", h.touch);
    tapRef.current = !p.dragging && p.tapEdit && p.up ? p.id : null; // a tap in edit mode opens the menu (on click)
    if (p.dragging) {
      const el = itemEls.current.get(p.id);
      if (el) {
        el.style.transition = "transform .22s cubic-bezier(.2,.9,.3,1)";
        el.style.transform = "";
      }
      setDragId(null);
    }
    press.current = null;
  }

  function onPointerDown(e, id) {
    if (e.button !== undefined && e.button !== 0) return;
    if (press.current) finishPress();
    suppressClick.current = false;
    const p = {
      id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
      mode: editingRef.current && e.pointerType === "mouse" ? "edit" : "press", dragging: false, timer: null, tapEdit: editingRef.current,
    };
    // Keep the exact listener functions so they can be removed after re-renders.
    p.handlers = { move: (ev) => onMove(ev), up: (ev) => { if (ev && ev.type === "pointerup") p.up = true; finishPress(); }, touch: (ev) => onTouchMove(ev) };
    press.current = p;
    window.addEventListener("pointermove", p.handlers.move);
    window.addEventListener("pointerup", p.handlers.up);
    window.addEventListener("pointercancel", p.handlers.up);
    window.addEventListener("touchmove", p.handlers.touch, { passive: false });
    if (p.mode === "press") {
      p.timer = setTimeout(() => {
        // Hold: (turn on edit mode and) lift the widget so it follows the finger, like the iPhone.
        // A finger that moved before this is a scroll, and finishPress() already cancelled the hold.
        suppressClick.current = true;
        if (!editingRef.current) startEditing();
        if (navigator.vibrate) navigator.vibrate(12);
        p.mode = "edit";
        p.tapEdit = false;
        beginDrag();
      }, LONG_PRESS_MS);
    }
  }

  // ---------- editing ----------
  function startEditing() {
    setEditing(true);
  }

  async function done() {
    setEditing(false);
    setGallery(false);
    const res = await saveLayout(userId, layout);
    if (!res.ok) flash("Saved on this device. Run the dashboard SQL in Supabase to sync it.");
  }

  const tidy = (i) => { const o = { ...i }; if (!o.side) delete o.side; if (!o.min) delete o.min; return o; };
  const itemsOf = () => splitMeta(layoutRef.current || []);
  function patchItems(fn, save = false) {
    const { items, meta } = itemsOf();
    const next = withMeta(fn(items).map(tidy), meta);
    setLayout(next);
    if (save) saveLayout(userId, next);
    return next;
  }

  function remove(id) {
    patchItems((items) => items.filter((i) => i.id !== id));
    setMenu(null);
    flash(`${WIDGETS[id].title} removed. Add it back with +.`);
  }

  function setSize(id, size) {
    patchItems((items) => items.map((i) => (i.id === id ? { ...i, size, min: false } : i)));
    setBump(id);
    setTimeout(() => setBump(null), 450);
  }
  function resize(id) {
    const it = itemsOf().items.find((i) => i.id === id);
    if (!it) return;
    const sizes = sizesFor(id);
    setSize(id, sizes[(sizes.indexOf(it.size) + 1) % sizes.length]);
  }

  // minimize to a one-line bar (saved straight away outside edit mode)
  function setMin(id, min) {
    patchItems((items) => items.map((i) => (i.id === id ? { ...i, min } : i)), !editingRef.current);
  }
  function setAllMin(min) {
    patchItems((items) => items.map((i) => ({ ...i, min })));
  }
  function setSide(id, side) {
    const { items, meta } = itemsOf();
    const me = items.find((i) => i.id === id);
    const next = items.filter((i) => i.id !== id).concat({ ...me, side });
    setLayout(withMeta(next.map(tidy), side ? { ...meta, sideOn: true } : meta));
    setMenu(null);
  }
  function setSideOn(on) {
    const { items, meta } = itemsOf();
    setLayout(withMeta(items, { ...meta, sideOn: on }));
  }

  function add(id) {
    const size = pickSize[id] || WIDGETS[id].def || WIDGETS[id].sizes[0];
    patchItems((items) => [...items, { id, size }]);
    flash(`${WIDGETS[id].title} added`);
  }

  function toggleCollapse(id) {
    patchItems((items) => items.map((i) => (i.id === id ? { ...i, collapsed: !i.collapsed } : i)), !editing); // remember it straight away
  }

  async function reloadStats() {
    setStats(await loadStats(account));
  }

  async function saveExpense(form) {
    const res = await addExpense(account, form);
    if (!res.ok) return res.error ? res.error.message : "Couldn't save that expense";
    setExpenseOpen(false);
    flash(`Expense of ${formatMoney(form.amount)} added`);
    reloadStats();
    return null;
  }

  function openWidget(id, item) {
    if (editing && tapRef.current === id) { tapRef.current = null; setMenu(id); return; }
    if (editing || suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (item && item.min) { setMin(id, false); return; } // tap a minimized bar to open it again
    if (id === "map") router.push("/doors");
    if (id === "jobs") router.push("/schedule");
    if (id === "goals") router.push("/goals");
    if (id === "team_goals") router.push("/team/goals");
    if (id === "team_chat") router.push("/chat");
    if (id === "followups") router.push("/settings?s=followups");
    if (id === "reviews") router.push("/settings?s=reviews&tab=feedback");
    if (id === "referrals") router.push("/settings?s=referrals&tab=activity");
    if (id === "pipeline") router.push("/pipeline");
    if (id === "inbox") router.push("/inbox");
  }

  // ---------- render ----------
  if (!account || !layout) return <div className="auth"><Loader2 className="spin" /></div>;

  const name = firstName(account);
  const dateStr = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const { items, meta } = splitMeta(layout);
  const available = Object.keys(WIDGETS).filter((id) => canSee(id, role) && !items.some((i) => i.id === id));
  const sideActive = wideScreen && meta.sideOn;
  const mainItems = sideActive ? items.filter((i) => !i.side) : items;
  const sideItems = sideActive ? items.filter((i) => i.side) : [];
  const allMin = items.length > 0 && items.every((i) => i.min);
  const canSeeMoney = canSee("revenue_month", role) || canSee("quotes_pending", role);

  const cell = (item, idx) => {
    const W = WIDGETS[item.id];
    const Icon = ICONS[item.id];
    return (
      <div
        key={item.id}
        ref={(el) => (el ? itemEls.current.set(item.id, el) : itemEls.current.delete(item.id))}
        className={`dash-cell size-${item.size} ${item.collapsed ? "collapsed" : ""} ${item.min ? "mini" : ""} ${bump === item.id ? "resized" : ""} ${dragId === item.id ? "dragging" : ""}`}
        onPointerDown={(e) => onPointerDown(e, item.id)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="dash-pop" style={{ "--i": Math.min(idx, 9) }}>
          <div
            className={`dash-card w-${item.id} ${editing ? "wiggle" : ""} ${(TAPPABLE.includes(item.id) || item.min) && !editing ? "tappable" : ""}`}
            data-size={item.size}
            style={{ animationDelay: `${(idx % 3) * -0.09}s` }}
            onClick={() => openWidget(item.id, item)}
            role={(TAPPABLE.includes(item.id) || item.min) && !editing ? "button" : undefined}
            aria-label={item.min && !editing ? `${W.title}: open` : undefined}
          >
            {item.min ? (
              <div className="mini-bar">
                <Icon size={18} className="mini-icon" />
                <b className="mini-title">{W.title}</b>
                <span className="mini-value">{miniValue(item.id, stats, now)}</span>
                <ChevronDown size={18} className="mini-open" />
              </div>
            ) : (
              <Widget
                id={item.id}
                size={item.size}
                collapsed={!!item.collapsed}
                stats={stats}
                now={now}
                reduce={reduce}
                win={wins[item.id]}
                profitYear={profitYear}
                onProfitYear={setProfitYear}
                onToggle={() => toggleCollapse(item.id)}
                onAddExpense={() => setExpenseOpen(true)}
                weatherCity={settings.weatherCity}
                account={account}
                editing={editing}
              />
            )}
          </div>
        </div>
        {!editing && !item.min && (
          <button className="dash-min" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setMin(item.id, true); }} aria-label={`Minimize ${W.title}`} title="Minimize">
            <Minus size={14} />
          </button>
        )}
        {editing && (
          <>
            <button className="dash-badge dash-remove" onPointerDown={(e) => e.stopPropagation()} onClick={() => remove(item.id)} aria-label={`Remove ${W.title}`} title="Remove">
              <X size={15} />
            </button>
            {sizesFor(item.id).length > 1 && !item.min && (
              <button className="dash-badge dash-resize" onPointerDown={(e) => e.stopPropagation()} onClick={() => resize(item.id)} aria-label={`Change size of ${W.title}`} title="Change size">
                <Maximize2 size={14} />
              </button>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className={`dash t-${partOfDay(now)}`}>
      <div className="dash-bg" aria-hidden="true" />
      <header className="dash-top">
        <div className="grow">
          <h1>{greetingFor(now)}{name ? `, ${name}` : ""} <span className="dash-emoji">{greetingEmoji(now)}</span></h1>
          <p className="muted">{dateStr}</p>
        </div>
        <div className="dash-actions">
          {editing ? (
            <>
              <button className="dash-icon" onClick={() => setGallery(true)} aria-label="Add a widget"><Plus size={22} /></button>
              <button className="dash-done" onClick={done}>Done</button>
            </>
          ) : (
            <>
              <button className="dash-icon" onClick={() => router.push("/doors")} aria-label="Door-to-door map"><MapIcon size={20} /></button>
              <button className="dash-icon" onClick={startEditing} aria-label="Edit dashboard"><Pencil size={18} /></button>
            </>
          )}
        </div>
      </header>

      {!editing && account.mode === "cloud" && <div className="dash-clock"><TimeClock account={account} compact /></div>}
      {!editing && account.mode === "cloud" && (role === "owner" || role === "manager") && <div className="dash-clock"><WhosWorking account={account} compact /></div>}

      {!editing && account.mode === "cloud" && (role === "owner" || role === "manager") && <GettingStarted account={account} />}

      {editing && <p className="dash-hint">Drag to move. Tap a widget for its size, minimize and more. <X size={13} /> removes, <Maximize2 size={13} /> changes size.</p>}

      {editing && (
        <div className="dash-tools">
          <button className="ghost-sm" onClick={() => setAllMin(!allMin)}>{allMin ? <><Maximize2 size={14} /> Expand all</> : <><Minimize2 size={14} /> Minimize all</>}</button>
          {wideScreen && (
            <button className={`ghost-sm${meta.sideOn ? " on" : ""}`} onClick={() => setSideOn(!meta.sideOn)} aria-pressed={meta.sideOn}>
              {meta.sideOn ? <PanelLeft size={14} /> : <PanelRight size={14} />} {meta.sideOn ? "Hide side column" : "Show side column"}
            </button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="panel dash-empty">
          <h2>Your dashboard is empty</h2>
          <p className="muted">Add widgets to see your numbers at a glance.</p>
          <button className="primary" onClick={() => { setEditing(true); setGallery(true); }}>Add widgets</button>
        </div>
      ) : (
        <div className={`dash-body${sideActive ? " with-side" : ""}`}>
          <div className="dash-main">
            <div ref={gridRef} className={`dash-grid ${editing ? "editing" : ""}`}>
              {mainItems.map((item, idx) => cell(item, idx))}
            </div>
          </div>
          {sideActive && (
            <div ref={sideRef} className={`dash-grid dash-side ${editing ? "editing" : ""}${sideItems.length ? "" : " empty"}`} aria-label="Side column">
              {sideItems.map((item, idx) => cell(item, mainItems.length + idx))}
              {!sideItems.length && <p className="dash-side-hint muted small">{editing ? "Drag widgets here, or tap a widget and pick “Move to side column”." : "Side column is empty. Tap the pencil to add widgets here."}</p>}
            </div>
          )}
        </div>
      )}

      {stats && stats.missingProfitTables && canSee("profit", role) && (
        <p className="dash-note muted small">
          Profit isn&rsquo;t switched on yet. {setupMsg("004")}
        </p>
      )}

      {stats && stats.missingAppTables && (
        <p className="dash-note muted small">
          Upcoming jobs aren&rsquo;t switched on yet. {setupMsg("005")}
        </p>
      )}

      {stats && stats.missingTables && canSeeMoney && (
        <p className="dash-note muted small">
          Money shows $0 because quotes and invoices aren&rsquo;t switched on yet. {setupMsg("003")}
        </p>
      )}


      {gallery && (
        <div className="dash-overlay" onClick={() => setGallery(false)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add widgets">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setGallery(false)} aria-label="Close"><X size={22} /></button>
            <h2>Add widgets</h2>
            {available.length === 0 ? (
              <p className="muted">Every widget is already on your dashboard.</p>
            ) : (
              <ul className="gallery">
                {available.map((id) => {
                  const w = WIDGETS[id];
                  const chosen = pickSize[id] || w.def || w.sizes[0];
                  const Icon = ICONS[id];
                  return (
                    <li key={id}>
                      <div className="gal-head">
                        <span className={`gal-icon w-${id}`}><Icon size={20} /></span>
                        <b className="grow">{w.title}</b>
                        <button className="dash-add" onClick={() => add(id)}><Plus size={16} /> Add</button>
                      </div>
                      {w.sizes.length > 1 && (
                        <div className="gal-sizes">
                          {SIZES.filter((s) => w.sizes.includes(s.key)).map((s) => (
                            <button
                              key={s.key}
                              className={chosen === s.key ? "on" : ""}
                              onClick={() => setPickSize((cur) => ({ ...cur, [id]: s.key }))}
                            >
                              <SizePreview size={s.key} /> {s.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {menu && items.some((i) => i.id === menu) && (() => {
        const it = items.find((i) => i.id === menu);
        const W = WIDGETS[menu];
        return (
          <div className="dash-overlay" onClick={() => setMenu(null)}>
            <div className="dash-sheet glass wmenu" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${W.title} options`}>
              <div className="grab" />
              <button className="icon-plain sheet-x" onClick={() => setMenu(null)} aria-label="Close"><X size={22} /></button>
              <h2>{W.title}</h2>
              {sizesFor(menu).length > 1 && (
                <>
                  <h3 className="wmenu-h">Size</h3>
                  <div className="wmenu-sizes">
                    {SIZES.filter((z) => W.sizes.includes(z.key)).map((z) => (
                      <button key={z.key} className={it.size === z.key && !it.min ? "on" : ""} onClick={() => setSize(menu, z.key)} aria-pressed={it.size === z.key}>
                        <SizePreview size={z.key} big /> <span>{z.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="wmenu-acts">
                <button className="ghost" onClick={() => { setMin(menu, !it.min); setMenu(null); }}>{it.min ? <><ChevronDown size={16} /> Expand</> : <><Minimize2 size={16} /> Minimize</>}</button>
                {wideScreen && (it.side && meta.sideOn
                  ? <button className="ghost" onClick={() => setSide(menu, false)}><PanelLeft size={16} /> Move to main area</button>
                  : <button className="ghost" onClick={() => setSide(menu, true)}><PanelRight size={16} /> Move to side column</button>)}
                <button className="ghost danger-ghost" onClick={() => remove(menu)}><Trash2 size={16} /> Remove</button>
              </div>
            </div>
          </div>
        );
      })()}

      {expenseOpen && <ExpenseSheet onClose={() => setExpenseOpen(false)} onSave={saveExpense} />}

      {toast && <div className="toast glass dash-toast">{toast}</div>}
    </div>
  );
}

const TAPPABLE = ["map", "jobs", "goals", "team_goals", "team_chat", "inbox", "followups", "reviews", "referrals", "pipeline"];

const ICONS = {
  quote: QuoteIcon,
  profit: PiggyBank,
  finance: Coins,
  weather: CloudSun,
  jobs: CalendarDays,
  livemap: Navigation,
  revenue_month: TrendingUp,
  revenue_year: CalendarRange,
  owed: Wallet,
  quotes_pending: FileText,
  doors_sold: DoorOpen,
  map: MapIcon,
  goals: Target,
  team_goals: Trophy,
  team_chat: MessagesSquare,
  followups: BellRing,
  reviews: Star,
  referrals: Gift,
  pipeline: Columns3,
  inbox: MessageCircle,
};

// The key number on a minimized widget's bar.
function miniValue(id, s, now) {
  if (!s) return "";
  switch (id) {
    case "revenue_month": return formatMoney(s.revenueMonth);
    case "revenue_year": return formatMoney(s.revenueYear);
    case "owed": return formatMoney(s.owed);
    case "quotes_pending": return `${s.quotesPending} · ${formatMoney(s.quotesPendingTotal)}`;
    case "doors_sold": return `${s.soldThisWeek} sold`;
    case "profit": { const y = s.profit && s.profit.years && s.profit.years[now.getFullYear()]; return y ? formatMoney(yearTotals(s.profit, now.getFullYear()).profit) : ""; }
    case "finance": return `Paid ${formatMoney(s.revenueYear)}`;
    case "jobs": { const j = s.jobs && s.jobs[0]; return j ? `${shortDay(j.scheduled_on)} · ${j.customer_name || "Job"}` : "None booked"; }
    case "quote": return quoteForDate(now).author || "";
    default: return "";
  }
}

// tiny picture of a widget size: small ▪, medium ▬, large ■, tall ▮, wide ━
function SizePreview({ size, big }) {
  const d = { small: [1, 1], medium: [2, 1], large: [2, 2], tall: [1, 2], wide: [3, 1] }[size] || [1, 1];
  return (
    <span className={`szp${big ? " big" : ""}`} aria-hidden>
      <i style={{ gridColumn: `span ${d[0]}`, gridRow: `span ${d[1]}` }} />
    </span>
  );
}

// which existing layout a widget uses at the newer sizes
const lookOf = (id, size) => (size === "tall" ? (id === "map" ? "large" : "small") : size === "wide" ? "medium" : size);

function Stat({ id, label, value, format, sub, size, reduce, win }) {
  const Icon = ICONS[id];
  return (
    <div className={`stat stat-${lookOf(id, size)} stat-${size}`}>
      <div className="stat-label"><Icon size={16} /> <span>{label}</span></div>
      {win && <span className="win-tag">{win}</span>}
      <div className="stat-value">
        {value === null ? "—" : <CountUp value={value} format={format} reduce={reduce} />}
      </div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

function Widget({ id, size, collapsed, stats, now, reduce, win, profitYear, onProfitYear, onToggle, onAddExpense, weatherCity, account, editing }) {
  const s = stats;
  const loading = !s;
  const common = { id, size, reduce };
  switch (id) {
    case "quote": {
      const q = quoteForDate(now);
      return (
        <div className={`qw qw-${lookOf(id, size)} qw-${size}`}>
          <QuoteIcon size={22} className="qw-mark" />
          <p className="qw-text">{q.text}</p>
          <p className="qw-author">— {q.author}</p>
        </div>
      );
    }
    case "profit":
      return (
        <ProfitWidget
          size={lookOf(id, size)}
          collapsed={collapsed}
          profit={s ? s.profit : null}
          year={profitYear}
          onYear={onProfitYear}
          onToggle={onToggle}
          onAddExpense={onAddExpense}
          reduce={reduce}
        />
      );
    case "finance":
      return <FinanceWidget size={lookOf(id, size)} wide={size === "wide"} collapsed={collapsed} stats={s} onToggle={onToggle} reduce={reduce} />;
    case "weather":
      return <WeatherWidget size={size} city={weatherCity} />;
    case "jobs":
      return <JobsWidget size={size} stats={s} />;
    case "livemap":
      return <LiveMap account={account} compact editing={editing} />;
    case "revenue_month":
      return (
        <Stat {...common} label="Revenue this month" format={formatMoney}
          value={loading ? null : s.revenueMonth}
          win={win ? `+${formatMoney(win)} since last visit` : ""}
          sub={loading ? "" : s.paidMonthCount ? `${plural(s.paidMonthCount, "paid invoice")}` : "No paid invoices yet"} />
      );
    case "revenue_year":
      return (
        <Stat {...common} label={`Revenue ${now.getFullYear()}`} format={formatMoney}
          value={loading ? null : s.revenueYear}
          sub={loading ? "" : s.paidYearCount ? `${plural(s.paidYearCount, "paid invoice")}` : "No paid invoices yet"} />
      );
    case "owed":
      return (
        <Stat {...common} label="Money owed" format={formatMoney}
          value={loading ? null : s.owed}
          sub={loading ? "" : s.owedCount
            ? `${plural(s.owedCount, "unpaid invoice")}${s.overdueCount ? ` · ${s.overdueCount} overdue` : ""}`
            : "Nothing owed right now"} />
      );
    case "quotes_pending":
      return (
        <Stat {...common} label="Quotes pending" format={asCount}
          value={loading ? null : s.quotesPending}
          sub={loading ? "" : s.quotesPending ? `${formatMoney(s.quotesPendingTotal)} waiting on an answer` : "No quotes waiting"} />
      );
    case "doors_sold":
      return (
        <Stat {...common} label="Doors sold this week" format={asCount}
          value={loading ? null : s.soldThisWeek}
          win={win ? `+${plural(win, "door")} since last visit` : ""}
          sub={loading ? "" : s.knockedThisWeek ? `${plural(s.knockedThisWeek, "door")} knocked this week` : "No doors knocked yet"} />
      );
    case "goals":
      return <GoalsWidget size={size} account={account} />;
    case "team_goals":
      return <GoalsWidget team size={size} account={account} />;
    case "team_chat":
      return <ChatWidget size={size} account={account} />;
    case "followups":
      return <FollowupsWidget size={size} />;
    case "reviews":
      return <ReviewsWidget size={size} />;
    case "referrals":
      return <ReferralsWidget size={size} />;
    case "pipeline":
      return <PipelineWidget size={size} />;
    case "inbox":
      return <InboxWidget size={size} account={account} />;
    case "map":
      return (
        <div className={`mw mw-${lookOf(id, size)} mw-${size}`}>
          <MapIcon size={size === "small" ? 26 : 32} />
          <div>
            <b>Door-to-door map</b>
            {size !== "small" && <p className="stat-sub">Drop pins, track every door</p>}
          </div>
          <ChevronRight size={20} className="mw-go" />
        </div>
      );
    default:
      return null;
  }
}

// Stops taps on a control from also starting a long-press or drag on the widget.
const stop = { onPointerDown: (e) => e.stopPropagation(), onClick: (e) => e.stopPropagation() };

function ProfitWidget({ size, collapsed, profit, year, onYear, onToggle, onAddExpense, reduce }) {
  if (!profit) {
    return (
      <div className="pw">
        <div className="stat-label"><PiggyBank size={16} /> <span>Profit</span></div>
        <div className="stat-value">—</div>
      </div>
    );
  }
  const years = profitYears(profit);
  const y = years.includes(year) ? year : profit.thisYear;
  const cur = yearTotals(profit, y);
  const prev = yearTotals(profit, y - 1);
  const isThisYear = y === profit.thisYear;

  let compare;
  if (!prev.hasData) {
    compare = <span className="pw-flat">First year, nothing to compare yet</span>;
  } else {
    const diff = cur.profit - prev.profit;
    const up = diff >= 0;
    const label = prev.profit !== 0
      ? `${Math.abs(Math.round((diff / Math.abs(prev.profit)) * 100))}%`
      : formatMoney(Math.abs(diff));
    compare = (
      <span className={up ? "pw-up" : "pw-down"}>
        {up ? "▲" : "▼"} {label} vs {isThisYear ? `all of ${y - 1}` : y - 1}
        <span className="pw-last"> ({formatMoney(prev.profit)})</span>
      </span>
    );
  }

  return (
    <div className={`pw pw-${size} ${collapsed ? "pw-collapsed" : ""}`}>
      <div className="pw-head">
        <PiggyBank size={16} />
        <span className="pw-title">Profit</span>
        <label className="pw-year w-ctl" {...stop}>
          <span className="sr-only">Year</span>
          <select value={y} onChange={(e) => onYear(Number(e.target.value))} aria-label="Pick a year">
            {years.map((yy) => <option key={yy} value={yy}>{yy}</option>)}
          </select>
          <ChevronDown size={14} />
        </label>
        <span className="grow" />
        {!collapsed && (
          <button className="pw-add w-ctl" {...stop} onClick={(e) => { e.stopPropagation(); onAddExpense(); }}>
            <Plus size={15} /> Expense
          </button>
        )}
        <button
          className="pw-toggle w-ctl"
          {...stop}
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
          aria-label={collapsed ? "Show profit details" : "Hide profit details"}
          aria-expanded={!collapsed}
        >
          <ChevronDown size={20} />
        </button>
      </div>

      <div className={`pw-value ${cur.profit < 0 ? "neg" : ""}`}>
        <CountUp value={cur.profit} format={formatMoney} reduce={reduce} />
      </div>

      {!collapsed && (
        <div className="pw-details">
          <div className="pw-split">
            <span>Revenue <b>{formatMoney(cur.revenue)}</b></span>
            <span>Expenses <b>{formatMoney(cur.expenses)}</b></span>
          </div>
          <div className="pw-compare">{compare}</div>
          {size === "large" && <ProfitChart profit={profit} year={y} />}
        </div>
      )}
    </div>
  );
}

// Month-by-month profit: this year (bright) next to last year (faint).
function ProfitChart({ profit, year }) {
  const monthly = (yy) => {
    const b = profit.years[yy];
    return b ? b.revMonths.map((r, i) => r - b.expMonths[i]) : Array(12).fill(0);
  };
  const cur = monthly(year);
  const prev = monthly(year - 1);
  const max = Math.max(1, ...cur.map(Math.abs), ...prev.map(Math.abs));
  const hasNeg = [...cur, ...prev].some((v) => v < 0);
  const W = 240;
  const H = 70;
  const zero = hasNeg ? H / 2 : H;
  const scale = (hasNeg ? H / 2 : H) / max;
  const slot = W / 12;
  const bw = slot * 0.34;
  const bar = (v, x, cls) => {
    const h = Math.max(v === 0 ? 0 : 1.5, Math.abs(v) * scale);
    return <rect key={cls + x} className={cls} x={x} y={v >= 0 ? zero - h : zero} width={bw} height={h} rx="1.5" />;
  };
  return (
    <div className="pw-chart">
      <svg viewBox={`0 0 ${W} ${H + 12}`} preserveAspectRatio="none" role="img"
        aria-label={`Monthly profit, ${year} compared with ${year - 1}`}>
        <line x1="0" x2={W} y1={zero} y2={zero} className="pw-axis" />
        {cur.map((v, i) => (
          <g key={i}>
            {bar(prev[i], i * slot + slot * 0.12, "pw-bar-prev")}
            {bar(v, i * slot + slot * 0.12 + bw + 1, "pw-bar-cur")}
            <text x={i * slot + slot / 2} y={H + 10} className="pw-month">{MONTH_LETTERS[i]}</text>
          </g>
        ))}
      </svg>
      <div className="pw-legend">
        <span><i className="cur" /> {year}</span>
        <span><i className="prev" /> {year - 1}</span>
      </div>
    </div>
  );
}

function ExpenseSheet({ onClose, onSave }) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("fuel");
  const [spentOn, setSpentOn] = useState(() => todayISO());
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const problem = await onSave({ amount: parseFloat(String(amount).replace(/[$,\s]/g, "")), category, spentOn, description });
    if (problem) {
      setErr(problem);
      setBusy(false);
    }
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Add an expense">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Add an expense</h2>
        <label className="field">
          <span>Amount</span>
          <div className="exp-amount">
            <b>$</b>
            <input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
          </div>
        </label>
        <div className="field">
          <span>Category</span>
          <div className="exp-cats">
            {EXPENSE_CATEGORIES.map((c) => (
              <button type="button" key={c.key} className={category === c.key ? "on" : ""} onClick={() => setCategory(c.key)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Date</span>
          <input type="date" value={spentOn} max={todayISO()} onChange={(e) => setSpentOn(e.target.value)} required />
        </label>
        <label className="field">
          <span>Note (optional)</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Gas for the truck" />
        </label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy || !amount}>
          {busy ? <Loader2 size={20} className="spin" /> : "Save expense"}
        </button>
      </form>
    </div>
  );
}

// ---------------- Financial summary: Paid, Outstanding, Labour, Materials ----------------
function FinanceWidget({ size, wide, collapsed, stats, onToggle, reduce }) {
  const year = new Date().getFullYear();
  const y = stats && stats.profit.years[year];
  const cat = (k) => (y && y.byCat[k]) || 0;
  const boxes = stats
    ? [
        { key: "paid", label: "Paid", value: stats.revenueYear, hint: `${year} so far` },
        { key: "out", label: "Outstanding", value: stats.owed, hint: stats.overdueCount ? `${stats.overdueCount} overdue` : "unpaid invoices" },
        { key: "labour", label: "Labour", value: cat("labour"), hint: `${year} expenses` },
        { key: "materials", label: "Materials", value: cat("materials"), hint: `${year} expenses` },
      ]
    : [];
  return (
    <div className={`fw fw-${size} ${wide ? "fw-wide" : ""} ${collapsed ? "fw-collapsed" : ""}`}>
      <div className="pw-head">
        <Coins size={16} />
        <span className="pw-title">Financial summary</span>
        <span className="grow" />
        <button
          className="pw-toggle w-ctl"
          {...stop}
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
          aria-label={collapsed ? "Show financial summary" : "Hide financial summary"}
          aria-expanded={!collapsed}
        >
          <ChevronDown size={20} />
        </button>
      </div>
      {!stats ? (
        <div className="stat-value">—</div>
      ) : collapsed ? (
        <p className="fw-line">Paid <b>{formatMoney(stats.revenueYear)}</b> · Outstanding <b>{formatMoney(stats.owed)}</b></p>
      ) : (
        <div className="fw-grid pw-details">
          {boxes.map((b) => (
            <div key={b.key} className={`fw-box fw-${b.key}`}>
              <span className="fw-label">{b.label}</span>
              <b className="fw-value"><CountUp value={b.value} format={formatMoney} reduce={reduce} /></b>
              {size === "large" && <span className="fw-hint">{b.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Weather ----------------
const WEATHER_ICONS = {
  sun: Sun, partly: CloudSun, cloud: Cloud, fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, snow: CloudSnow, storm: CloudLightning,
};

function WeatherWidget({ size, city }) {
  const [state, setState] = useState({ status: "idle" }); // idle | loading | ask | denied | ready | error

  async function fromLocation() {
    if (!navigator.geolocation) return setState({ status: "denied" });
    setState({ status: "loading" });
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          setState({ status: "ready", data: await weatherForCoords(pos.coords.latitude, pos.coords.longitude) });
        } catch (e) {
          setState({ status: "error", message: e.message });
        }
      },
      () => setState({ status: "denied" }),
      { maximumAge: 30 * 60 * 1000, timeout: 15000 }
    );
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      if (city) {
        setState({ status: "loading" });
        try {
          const data = await weatherForCity(city);
          if (alive) setState({ status: "ready", data });
        } catch (e) {
          if (alive) setState({ status: "error", message: e.message });
        }
        return;
      }
      // Only ask for location automatically if they've already allowed it.
      try {
        const perm = navigator.permissions && (await navigator.permissions.query({ name: "geolocation" }));
        if (!alive) return;
        if (perm && perm.state === "granted") return fromLocation();
        if (perm && perm.state === "denied") return setState({ status: "denied" });
      } catch {}
      if (alive) setState({ status: "ask" });
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city]);

  const head = (
    <div className="stat-label"><CloudSun size={16} /> <span>{state.data && state.data.place ? state.data.place : "Weather"}</span></div>
  );

  if (state.status === "ready") {
    const d = state.data;
    const w = describeWeather(d.code);
    const Icon = w.icon === "sun" && !d.isDay ? Moon : WEATHER_ICONS[w.icon];
    return (
      <div className={`ww ww-${size} wx-${w.icon}`}>
        {head}
        <div className="ww-main">
          <Icon size={size === "small" ? 30 : 40} className="ww-icon" />
          <span className="ww-temp">{d.temp}°</span>
          {size !== "small" && (
            <div className="ww-side">
              <b>{w.label}</b>
              <span>H {d.high}° · L {d.low}°</span>
              <span><Droplets size={12} /> {d.rain}% rain</span>
            </div>
          )}
        </div>
        {size === "small" && <span className="stat-sub">{w.label} · {d.rain}% rain</span>}
      </div>
    );
  }

  return (
    <div className={`ww ww-${size}`}>
      {head}
      <div className="ww-msg">
        {state.status === "loading" || state.status === "idle" ? (
          <Loader2 size={22} className="spin" />
        ) : state.status === "ask" ? (
          <button className="pw-add w-ctl" {...stop} onClick={(e) => { e.stopPropagation(); fromLocation(); }}>
            <LocateFixed size={15} /> Show my weather
          </button>
        ) : state.status === "denied" ? (
          <span className="stat-sub">Location is off. Set your city in Settings.</span>
        ) : (
          <span className="stat-sub">{state.message}</span>
        )}
      </div>
    </div>
  );
}

// ---------------- Upcoming jobs ----------------
function shortDay(iso) {
  if (iso === todayISO()) return "Today";
  if (iso === todayISO(new Date(Date.now() + 86400000))) return "Tomorrow";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}
function JobsWidget({ size, stats }) {
  const list = stats ? stats.jobs.slice(0, { large: 5, tall: 4, wide: 4 }[size] || 2) : [];
  return (
    <div className={`jw jw-${size}`}>
      <div className="stat-label"><CalendarDays size={16} /> <span>Upcoming jobs</span></div>
      {!stats ? (
        <div className="stat-value">—</div>
      ) : list.length === 0 ? (
        <div className="jw-empty">
          <b>No jobs scheduled</b>
          <span className="pw-add">+ Add job</span>
        </div>
      ) : (
        <ul className="jw-list">
          {list.map((j) => (
            <li key={j.id}>
              <div className="jw-when">
                <b>{shortDay(j.scheduled_on)}</b>
                <span>{formatJobTime(j.start_time)}</span>
              </div>
              <div className="grow">
                <b>{j.customer_name || "Job"}</b>
                <span>
                  {[j.address, (j.crew_ids || []).map((id) => stats.crewNames[id]).filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
