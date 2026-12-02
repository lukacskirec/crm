"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Pencil, Plus, Minus, Map as MapIcon, Quote as QuoteIcon, TrendingUp, CalendarRange,
  Wallet, FileText, DoorOpen, Users, LogOut, Loader2, X, ChevronRight, Maximize2,
} from "lucide-react";
import { supabase, getAccount } from "@/lib/supabase";
import { quoteForDate } from "@/lib/quotes";
import {
  WIDGETS, SIZES, canSee, loadLayout, saveLayout, loadStats, formatMoney, greetingFor, firstName,
} from "@/lib/dashboard";

const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 8;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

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

  function openWidget(id) {
    if (editing || suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (id === "map") router.push("/doors");
  }

  // ---------- render ----------
  if (!account || !layout) return <div className="auth"><Loader2 className="spin" /></div>;

  const name = firstName(account);
  const dateStr = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const available = Object.keys(WIDGETS).filter((id) => canSee(id, role) && !layout.some((i) => i.id === id));
  const canSeeMoney = canSee("revenue_month", role) || canSee("quotes_pending", role);

  return (
    <div className="dash">
      <header className="dash-top">
        <div className="grow">
          <h1>{greetingFor(now)}{name ? `, ${name}` : ""}</h1>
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
              className={`dash-cell size-${item.size} ${dragId === item.id ? "dragging" : ""}`}
              onPointerDown={(e) => onPointerDown(e, item.id)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div
                className={`dash-card w-${item.id} ${editing ? "wiggle" : ""} ${item.id === "map" && !editing ? "tappable" : ""}`}
                style={{ animationDelay: `${(idx % 3) * -0.09}s` }}
                onClick={() => openWidget(item.id)}
                role={item.id === "map" && !editing ? "button" : undefined}
              >
                <Widget id={item.id} size={item.size} stats={stats} now={now} />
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

      {stats && stats.missingTables && canSeeMoney && (
        <p className="dash-note muted small">
          Quotes and invoices aren&rsquo;t set up in the database yet, so money shows $0. Run <code>supabase/003_dashboard.sql</code> in Supabase&rsquo;s SQL Editor.
        </p>
      )}

      {!editing && (
        <footer className="dash-foot">
          {account.mode === "cloud" && (
            <button className="ghost" onClick={() => router.push("/team")}><Users size={18} /> Team &amp; invites</button>
          )}
          {account.mode === "cloud" && (
            <button className="link" onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}>
              <LogOut size={16} /> Sign out
            </button>
          )}
        </footer>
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

      {toast && <div className="toast glass dash-toast">{toast}</div>}
    </div>
  );
}

const ICONS = {
  quote: QuoteIcon,
  revenue_month: TrendingUp,
  revenue_year: CalendarRange,
  owed: Wallet,
  quotes_pending: FileText,
  doors_sold: DoorOpen,
  map: MapIcon,
};

function Stat({ id, label, value, sub, size }) {
  const Icon = ICONS[id];
  return (
    <div className={`stat stat-${size}`}>
      <div className="stat-label"><Icon size={16} /> <span>{label}</span></div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

function Widget({ id, size, stats, now }) {
  const s = stats;
  const loading = !s;
  switch (id) {
    case "quote": {
      const q = quoteForDate(now);
      return (
        <div className={`qw qw-${size}`}>
          <QuoteIcon size={20} className="qw-mark" />
          <p className="qw-text">{q.text}</p>
          <p className="qw-author">— {q.author}</p>
        </div>
      );
    }
    case "revenue_month":
      return (
        <Stat id={id} size={size} label="Revenue this month"
          value={loading ? "—" : formatMoney(s.revenueMonth)}
          sub={loading ? "" : s.paidMonthCount ? `${plural(s.paidMonthCount, "paid invoice")}` : "No paid invoices yet"} />
      );
    case "revenue_year":
      return (
        <Stat id={id} size={size} label={`Revenue ${now.getFullYear()}`}
          value={loading ? "—" : formatMoney(s.revenueYear)}
          sub={loading ? "" : s.paidYearCount ? `${plural(s.paidYearCount, "paid invoice")}` : "No paid invoices yet"} />
      );
    case "owed":
      return (
        <Stat id={id} size={size} label="Money owed"
          value={loading ? "—" : formatMoney(s.owed)}
          sub={loading ? "" : s.owedCount
            ? `${plural(s.owedCount, "unpaid invoice")}${s.overdueCount ? ` · ${s.overdueCount} overdue` : ""}`
            : "Nothing owed right now"} />
      );
    case "quotes_pending":
      return (
        <Stat id={id} size={size} label="Quotes pending"
          value={loading ? "—" : String(s.quotesPending)}
          sub={loading ? "" : s.quotesPending ? `${formatMoney(s.quotesPendingTotal)} waiting on an answer` : "No quotes waiting"} />
      );
    case "doors_sold":
      return (
        <Stat id={id} size={size} label="Doors sold this week"
          value={loading ? "—" : String(s.soldThisWeek)}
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
