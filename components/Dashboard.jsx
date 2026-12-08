"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Pencil, Plus, Minus, Map as MapIcon, Quote as QuoteIcon, TrendingUp, CalendarRange,
  Wallet, FileText, DoorOpen, Users, LogOut, Loader2, X, ChevronRight, Maximize2,
  ChevronDown, PiggyBank, Coins, CalendarDays, CloudSun, Sun, Moon, Cloud, CloudFog, CloudDrizzle,
  CloudRain, CloudSnow, CloudLightning, Droplets, LocateFixed, Navigation,
} from "lucide-react";
import { useShell } from "@/components/AppShell";
import { formatJobTime } from "@/components/SchedulePage";
import LiveMap from "@/components/LiveMap";
import TimeClock from "@/components/TimeClock";
import WhosWorking from "@/components/WhosWorking";
import { weatherForCity, weatherForCoords, describe as describeWeather } from "@/lib/weather";
import { supabase, getAccount } from "@/lib/supabase";
import { quoteForDate } from "@/lib/quotes";
import { fireConfetti } from "@/lib/confetti";
import {
  WIDGETS, SIZES, EXPENSE_CATEGORIES, canSee, loadLayout, saveLayout, loadStats, addExpense, checkWins,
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
  const reduce = useReducedMotion();
  const { settings } = useShell();

  const gridRef = useRef(null);
  const itemEls = useRef(new Map());
  const prevPos = useRef(new Map());
  const layoutRef = useRef(null);
  const editingRef = useRef(false);
  const press = useRef(null); // long-press / drag gesture in progress
  const suppressClick = useRef(false);
  const toastTimer = useRef(null);

  layoutRef.current = layout;
  editingRef.current = editing;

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
      const x = el.offsetLeft;
      const y = el.offsetTop;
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
  }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onResize = () => {
      for (const [id, el] of itemEls.current) prevPos.current.set(id, { x: el.offsetLeft, y: el.offsetTop });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ---------- press, long-press and drag ----------
  function positionDrag() {
    const p = press.current;
    const grid = gridRef.current;
    const el = p && itemEls.current.get(p.id);
    if (!p || !grid || !el) return;
    const g = grid.getBoundingClientRect();
    const tx = p.lastX - g.left - p.offX - el.offsetLeft;
    const ty = p.lastY - g.top - p.offY - el.offsetTop;
    el.style.transition = "none";
    el.style.transform = `translate(${tx}px, ${ty}px) scale(1.04)`;
  }

  function beginDrag() {
    const p = press.current;
    const grid = gridRef.current;
    const el = itemEls.current.get(p.id);
    if (!grid || !el) return;
    const g = grid.getBoundingClientRect();
    p.dragging = true;
    p.offX = p.lastX - g.left - el.offsetLeft;
    p.offY = p.lastY - g.top - el.offsetTop;
    p.lastSwap = 0;
    setDragId(p.id);
    positionDrag();
  }

  function swapIfOver() {
    const p = press.current;
    const grid = gridRef.current;
    const list = layoutRef.current;
    if (!p || !grid || !list) return;
    if (Date.now() - p.lastSwap < 160) return;
    const g = grid.getBoundingClientRect();
    const px = p.lastX - g.left;
    const py = p.lastY - g.top;
    for (const item of list) {
      if (item.id === p.id) continue;
      const el = itemEls.current.get(item.id);
      if (!el) continue;
      if (px >= el.offsetLeft && px <= el.offsetLeft + el.offsetWidth && py >= el.offsetTop && py <= el.offsetTop + el.offsetHeight) {
        const from = list.findIndex((i) => i.id === p.id);
        const to = list.findIndex((i) => i.id === item.id);
        const next = list.slice();
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        p.lastSwap = Date.now();
        setLayout(next);
        return;
      }
    }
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
    // Once a widget is picked up (or long-pressed), stop the page from scrolling under the finger.
    if (press.current && press.current.mode === "edit" && e.cancelable) e.preventDefault();
  }

  function finishPress() {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    const h = p.handlers;
    window.removeEventListener("pointermove", h.move);
    window.removeEventListener("pointerup", h.up);
    window.removeEventListener("pointercancel", h.up);
    window.removeEventListener("touchmove", h.touch);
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
      mode: editingRef.current ? "edit" : "press", dragging: false, timer: null,
    };
    // Keep the exact listener functions so they can be removed after re-renders.
    p.handlers = { move: (ev) => onMove(ev), up: () => finishPress(), touch: (ev) => onTouchMove(ev) };
    press.current = p;
    window.addEventListener("pointermove", p.handlers.move);
    window.addEventListener("pointerup", p.handlers.up);
    window.addEventListener("pointercancel", p.handlers.up);
    window.addEventListener("touchmove", p.handlers.touch, { passive: false });
    if (p.mode === "press") {
      p.timer = setTimeout(() => {
        // Long press: jiggle mode, and keep holding to drag straight away (like the iPhone).
        suppressClick.current = true;
        startEditing();
        if (navigator.vibrate) navigator.vibrate(12);
        p.mode = "edit";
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

  function remove(id) {
    setLayout((cur) => cur.filter((i) => i.id !== id));
  }

  function resize(id) {
    setLayout((cur) =>
      cur.map((i) => {
        if (i.id !== id) return i;
        const sizes = WIDGETS[i.id].sizes;
        return { ...i, size: sizes[(sizes.indexOf(i.size) + 1) % sizes.length] };
      })
    );
  }

  function add(id) {
    const size = pickSize[id] || WIDGETS[id].sizes[0];
    setLayout((cur) => [...cur, { id, size }]);
    flash(`${WIDGETS[id].title} added`);
  }

  function toggleCollapse(id) {
    const next = layout.map((i) => (i.id === id ? { ...i, collapsed: !i.collapsed } : i));
    setLayout(next);
    if (!editing) saveLayout(userId, next); // remember it straight away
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

  function openWidget(id) {
    if (editing || suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (id === "map") router.push("/doors");
    if (id === "jobs") router.push("/schedule");
  }

  // ---------- render ----------
  if (!account || !layout) return <div className="auth"><Loader2 className="spin" /></div>;

  const name = firstName(account);
  const dateStr = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const available = Object.keys(WIDGETS).filter((id) => canSee(id, role) && !layout.some((i) => i.id === id));
  const canSeeMoney = canSee("revenue_month", role) || canSee("quotes_pending", role);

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

      {editing && <p className="dash-hint">Drag widgets to move them. Tap <Minus size={13} /> to remove, <Maximize2 size={13} /> to resize.</p>}

      {layout.length === 0 ? (
        <div className="panel dash-empty">
          <h2>Your dashboard is empty</h2>
          <p className="muted">Add widgets to see your numbers at a glance.</p>
          <button className="primary" onClick={() => { setEditing(true); setGallery(true); }}>Add widgets</button>
        </div>
      ) : (
        <div ref={gridRef} className={`dash-grid ${editing ? "editing" : ""}`}>
          {layout.map((item, idx) => (
            <div
              key={item.id}
              ref={(el) => (el ? itemEls.current.set(item.id, el) : itemEls.current.delete(item.id))}
              className={`dash-cell size-${item.size} ${item.collapsed ? "collapsed" : ""} ${dragId === item.id ? "dragging" : ""}`}
              onPointerDown={(e) => onPointerDown(e, item.id)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="dash-pop" style={{ "--i": Math.min(idx, 9) }}>
                <div
                  className={`dash-card w-${item.id} ${editing ? "wiggle" : ""} ${TAPPABLE.includes(item.id) && !editing ? "tappable" : ""}`}
                  style={{ animationDelay: `${(idx % 3) * -0.09}s` }}
                  onClick={() => openWidget(item.id)}
                  role={TAPPABLE.includes(item.id) && !editing ? "button" : undefined}
                >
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
                </div>
              </div>
              {editing && (
                <>
                  <button
                    className="dash-badge dash-remove"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => remove(item.id)}
                    aria-label={`Remove ${WIDGETS[item.id].title}`}
                  >
                    <Minus size={16} />
                  </button>
                  {WIDGETS[item.id].sizes.length > 1 && (
                    <button
                      className="dash-badge dash-resize"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => resize(item.id)}
                      aria-label={`Change size of ${WIDGETS[item.id].title}`}
                    >
                      <Maximize2 size={14} />
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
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
                  const chosen = pickSize[id] || w.sizes[0];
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
                              {s.label}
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

      {expenseOpen && <ExpenseSheet onClose={() => setExpenseOpen(false)} onSave={saveExpense} />}

      {toast && <div className="toast glass dash-toast">{toast}</div>}
    </div>
  );
}

const TAPPABLE = ["map", "jobs"];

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
};

function Stat({ id, label, value, format, sub, size, reduce, win }) {
  const Icon = ICONS[id];
  return (
    <div className={`stat stat-${size}`}>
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
        <div className={`qw qw-${size}`}>
          <QuoteIcon size={22} className="qw-mark" />
          <p className="qw-text">{q.text}</p>
          <p className="qw-author">— {q.author}</p>
        </div>
      );
    }
    case "profit":
      return (
        <ProfitWidget
          size={size}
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
      return <FinanceWidget size={size} collapsed={collapsed} stats={s} onToggle={onToggle} reduce={reduce} />;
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
    case "map":
      return (
        <div className={`mw mw-${size}`}>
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
function FinanceWidget({ size, collapsed, stats, onToggle, reduce }) {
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
    <div className={`fw fw-${size} ${collapsed ? "fw-collapsed" : ""}`}>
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
  const list = stats ? stats.jobs.slice(0, size === "large" ? 5 : 2) : [];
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
