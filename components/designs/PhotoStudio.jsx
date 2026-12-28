"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, Sparkles, Plus, Minus, Maximize, Undo2, Redo2, Hand, PenLine, Eraser, Check, X, Trash2, ListChecks, ArrowUp, ArrowDown, Footprints, ArrowUpDown,
} from "lucide-react";
import { saveDesign, baseImageUrl, uid } from "@/lib/designs";
import { STUDIOS, PEN, toolOf, toolFor, shapeText, shapeKind, isStepSet, withLines, joinsSet, addStepLine, removeStepLine, shapeSize, wallFace, nearestAlong, ftNum, isBoxSet, withBox, rectBox, orientBox, flipBox, setStepCount, wallSteps } from "@/lib/studios";
import { labelAt } from "@/lib/studioDraw";
import { overlaps, trimArea } from "@/lib/studioGeo";
import StudioSvg from "@/components/designs/StudioSvg";
import StudioRender from "@/components/designs/StudioRender";
import { STUDIO_ICON } from "@/components/DesignsSection";

const TAP = 8; // px a finger can move and still be a tap
const TIP_KEY = "crewly-st-tip-2f";
// the thing that scrolls the page (the window on this app, but look for a scrolling parent first)
function scrollerOf(el) {
  for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return document.scrollingElement || document.documentElement;
}
const short = (label) => String(label).split(" / ")[0].toLowerCase();
// Pen strokes: length, smoothing and evenly spaced points
const pathLen = (pts, closed) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (closed && pts.length > 2) L += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]); return L; };
function smooth(pts, closed) {
  if (pts.length < 5) return pts;
  const n = pts.length, at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  return pts.map((_, i) => { let x = 0, y = 0; for (let k = -2; k <= 2; k++) { const q = at(i + k); x += q[0]; y += q[1]; } return [x / 5, y / 5]; });
}
function resample(pts, n, closed) {
  const ring = closed ? [...pts, pts[0]] : pts;
  const L = pathLen(ring, false);
  if (!L) return pts.slice(0, n);
  const step = L / (closed ? n : n - 1), out = [ring[0]];
  let need = step, i = 1, prev = ring[0];
  while (i < ring.length && out.length < n) {
    const q = ring[i], d = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    if (d >= need) { const t = need / d; prev = [prev[0] + (q[0] - prev[0]) * t, prev[1] + (q[1] - prev[1]) * t]; out.push(prev); need = step; }
    else { need -= d; prev = q; i++; }
  }
  if (!closed && out.length < n) out.push(ring[ring.length - 1]);
  return out.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
}
const distSeg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
const inside = (p, pts) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i][1] > p[1]) !== (pts[j][1] > p[1]) && p[0] < ((pts[j][0] - pts[i][0]) * (p[1] - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
  }
  return c;
};

// Landscaping, fence & deck and Christmas lights: draw on the photo with pen and marker tools, then let the AI render 3 options.
export default function PhotoStudio({ account, initial, client, backHref, fromList, canWrite }) {
  const kind = (initial.data && initial.data.studio) || initial.kind || "landscape";
  const S = STUDIOS[kind];
  const Icon = STUDIO_ICON[kind];
  const cloud = account && account.mode === "cloud";
  const [design, setDesign] = useState(() => ({ ...initial, data: { shapes: [], ...initial.data, studio: kind } }));
  const [imgUrl, setImgUrl] = useState(null);
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 });
  const [tool, setTool] = useState(canWrite ? (S.groups[0].tools[0]) : "select");
  const [draft, setDraft] = useState(null); // { tool, pts } while drawing an area or a line
  const [selId, setSelId] = useState(null);
  const [saveState, setSaveState] = useState("saved");
  const [msg, setMsg] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [group, setGroup] = useState(0); // which tool group shows under the picture
  const [penFor, setPenFor] = useState(null); // Pen: the item being drawn freehand (patio, garden bed, border…)
  const [penMsg, setPenMsg] = useState(""); // "Pick what to draw" / "Draw a bit bigger"
  const [pulse, setPulse] = useState(false);
  const [focusNote, setFocusNote] = useState(false); // a Note pen mark was just drawn: ask what should go there
  const [tip, setTip] = useState(false); // the one-time "two fingers" tip on touch screens
  const [overNote, setOverNote] = useState(null); // { under, over, other, gone } after an area is drawn over another
  const [checkId, setCheckId] = useState(null); // an area just drawn or moved: check it for overlaps
  const [placeSteps, setPlaceSteps] = useState(null); // a retaining wall's id: the next tap on it puts steps there
  const [autoRender, setAutoRender] = useState(false); // came from "Render design" (Start from a drawing)
  const [countFor, setCountFor] = useState(null); // "How many steps?" bar: { id } for a box of steps, { id, wi } for steps in a wall
  const [countMore, setCountMore] = useState(false); // 6+: the – / + counter
  const fling = useRef(0);
  const [, bump] = useState(0);
  const stage = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const past = useRef([]);
  const future = useRef([]);
  const firstSave = useRef(true);
  const viewRef = useRef(view);
  viewRef.current = view;

  const data = design.data;
  const shapes = data.shapes || [];
  const sel = shapes.find((x) => x.id === selId) || null;

  useEffect(() => { baseImageUrl(initial.base).then(setImgUrl); }, [initial.base]);
  // ?render=1: open the AI render and start it (Start from a drawing → Render design). ?more=N: other drawings were saved too
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("render") === "1" && canWrite && cloud) { setAiOpen(true); setAutoRender(true); }
    const more = Number(q.get("more")) || 0;
    if (more) setMsg(`Your other ${more === 1 ? "drawing is" : `${more} drawings are`} saved too: open ${more === 1 ? "it" : "them"} from Design Studio to render.`);
    if (q.get("render") || q.get("more")) { q.delete("render"); q.delete("more"); const rest = q.toString(); window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try { if (window.matchMedia("(pointer: coarse)").matches && !localStorage.getItem(TIP_KEY)) setTip(true); } catch {}
  }, []);
  const tipDone = () => { setTip(false); try { localStorage.setItem(TIP_KEY, "1"); } catch {} };

  // the photo box changes size (card opens, screen turns): keep the same spot in the middle
  useEffect(() => {
    if (!stage.current || typeof ResizeObserver === "undefined") return;
    let last = null;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (last && (last.w !== width || last.h !== height)) {
        const dw = width - last.w, dh = height - last.h;
        setView((v) => ({ ...v, tx: v.tx + dw / 2, ty: v.ty + dh / 2 }));
      }
      last = { w: width, h: height };
    });
    ro.observe(stage.current);
    return () => ro.disconnect();
  }, []);

  // an area was just drawn or moved: if it overlaps another area, say which one wins and offer to trim
  useEffect(() => {
    if (!checkId) return;
    setCheckId(null);
    const me = shapes.find((x) => x.id === checkId);
    const plainArea = (x) => x && !isStepSet(x) && shapeKind(kind, x) === "area" && !toolFor(kind, x).outline && (x.pts || []).length >= 3;
    if (!plainArea(me)) return;
    const hit = overlaps(design).map((o) => ({ under: shapes[o.under], over: shapes[o.over] }))
      .find((o) => (o.under.id === me.id || o.over.id === me.id) && plainArea(o.under) && plainArea(o.over));
    if (!hit) { setOverNote(null); return; }
    const left = trimArea(hit.under.pts, hit.over.pts, design.base);
    setOverNote({ under: hit.under.id, over: hit.over.id, other: hit.under.id === me.id ? hit.over.id : hit.under.id, gone: !left });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkId, data]);
  const overUnder = overNote && shapes.find((x) => x.id === overNote.under);
  const overOver = overNote && shapes.find((x) => x.id === overNote.over);
  const overOther = overNote && shapes.find((x) => x.id === overNote.other);
  function trimOverlap() {
    if (!overUnder || !overOver) { setOverNote(null); return; }
    const left = trimArea(overUnder.pts, overOver.pts, design.base);
    if (left) change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === overUnder.id ? { ...x, pts: left } : x)) }));
    else { change((d) => ({ ...d, shapes: d.shapes.filter((x) => x.id !== overUnder.id) })); if (selId === overUnder.id) setSelId(null); }
    setOverNote(null);
  }

  const fit = useCallback(() => {
    if (!stage.current) return;
    const r = stage.current.getBoundingClientRect();
    const s = Math.min(r.width / design.base.w, r.height / design.base.h);
    setView({ s, tx: (r.width - design.base.w * s) / 2, ty: (r.height - design.base.h * s) / 2 });
  }, [design.base.w, design.base.h]);
  useEffect(() => { fit(); window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit); }, [fit]);

  // autosave
  useEffect(() => {
    if (!canWrite) return;
    if (firstSave.current) { firstSave.current = false; return; }
    setSaveState("saving");
    const t = setTimeout(async () => {
      const err = await saveDesign(account, design.id, { name: design.name, data: design.data });
      setSaveState(err ? "error" : "saved");
      setMsg(err || "");
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design.data, design.name]);

  const change = (fn, remember = true) => {
    setDesign((d) => {
      if (remember) { past.current = [...past.current.slice(-59), d.data]; future.current = []; }
      return { ...d, data: fn(d.data) };
    });
  };
  const undo = () => {
    if (draft && draft.pts.length) { setDraft((dr) => ({ ...dr, pts: dr.pts.slice(0, -1) })); return; }
    const prev = past.current.pop(); if (!prev) return;
    setDesign((d) => { future.current = [d.data, ...future.current]; return { ...d, data: prev }; });
    setSelId(null); bump((n) => n + 1);
  };
  const redo = () => {
    const next = future.current.shift(); if (!next) return;
    setDesign((d) => { past.current = [...past.current, d.data]; return { ...d, data: next }; });
    bump((n) => n + 1);
  };

  // ---------- coordinates ----------
  const toWorld = (cx, cy) => {
    const r = stage.current.getBoundingClientRect();
    const v = viewRef.current;
    return [(cx - r.left - v.tx) / v.s, (cy - r.top - v.ty) / v.s];
  };
  const zoomAt = (f, cx, cy) => setView((v) => {
    const s = Math.min(Math.max(v.s * f, 0.05), 12);
    const k = s / v.s;
    return { s, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k };
  });
  const zoomCenter = (f) => { const r = stage.current.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); };
  const onWheel = (e) => { const r = stage.current.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); };

  // the shape under a point (top-most first); tol in picture pixels
  const hit = (p) => {
    const tol = 16 / viewRef.current.s;
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i], t = toolFor(kind, s), sk = shapeKind(kind, s);
      if (sk === "point") { if (Math.hypot(p[0] - s.pts[0][0], p[1] - s.pts[0][1]) < tol * 1.4) return s; continue; }
      if (sk === "steps") {
        if (s.pts.length >= 3 && inside(p, s.pts)) return s;
        if (s.lines.some((l) => distSeg(p, l[0], l[1]) < tol)) return s;
        continue;
      }
      if (sk === "area" && s.pts.length >= 3 && !t.outline && inside(p, s.pts)) return s;
      const ring = sk === "area" ? [...s.pts, s.pts[0]] : s.pts;
      for (let k = 1; k < ring.length; k++) if (distSeg(p, ring[k - 1], ring[k]) < tol) return s;
    }
    return null;
  };

  const newShape = (toolKey, pts) => {
    const t = toolKey === "pen" ? PEN : toolOf(kind, toolKey);
    const style = Object.fromEntries((t.styles || []).map((o) => [o.key, o.options[0]]));
    return { id: uid(), tool: toolKey, pts, style, note: "" };
  };
  const addStepEdge = (toolKey, line) => {
    const set = [...shapes].reverse().find((x) => x.tool === toolKey && isStepSet(x) && joinsSet(x, line));
    if (set) { change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === set.id ? withLines(x, [...x.lines, line]) : x)) })); setSelId(set.id); return; }
    const base = newShape(toolKey, []);
    addShape(withLines(base, [line]));
  };
  const addShape = (shape) => { change((d) => ({ ...d, shapes: [...(d.shapes || []), shape] })); setSelId(shape.id); };
  // a box of steps (3 to start), then ask how many
  const addStepBox = (toolKey, box) => {
    const sh = withBox(newShape(toolKey, []), box, 3);
    addShape(sh); setCountFor({ id: sh.id }); setCountMore(false);
  };
  const finishDraft = () => {
    if (!draft) return;
    const t = toolOf(kind, draft.tool);
    const need = t.shape === "area" ? 3 : 2;
    if (draft.pts.length >= need) { const sh = newShape(draft.tool, draft.pts); addShape(sh); if (t.shape === "area") setCheckId(sh.id); }
    setDraft(null);
  };
  const cur = tool === "pen" ? (penFor ? toolOf(kind, penFor) : null) : tool === "notepen" ? PEN : toolOf(kind, tool);

  function nudge(msg) { setPenMsg(msg); setPulse(true); setTimeout(() => setPulse(false), 1300); }
  function pick(key) {
    if (draft) finishDraft();
    setSelId(null); setPenMsg("");
    if (key === "pen") {
      if (tool === "pen") { setTool("select"); return; } // tap Pen again to stop
      setTool("pen");
      if (!penFor) nudge("");
      return;
    }
    // with Pen on, an item button picks what Pen draws (Pen stays on)
    if (tool === "pen" && S.tools[key]) { setPenFor(key); return; }
    setTool(key);
  }

  // Pen: turn a finger stroke into the item being drawn
  function penShape(key, pts) {
    const t = toolOf(kind, key);
    const k = viewRef.current.s;
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * k;
    if (t.shape === "point") { addShape(newShape(key, [[xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length]])); return; }
    if (diag < 24 || pts.length < 3) { setPenMsg("Draw a bit bigger."); return; }
    if (t.shape === "steps") {
      // a rough box (the stroke comes back near where it started): a box of steps. A single stroke: one step edge, like before
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      const back = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < Math.max(w, h) * 0.4;
      if (back && Math.min(w, h) * k > 14) addStepBox(key, rectBox([Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]));
      else addStepEdge(key, [pts[0], pts[pts.length - 1]]);
      setPenMsg(""); return;
    }
    const closed = t.shape === "area";
    const len = pathLen(pts, closed) * k;
    const n = closed ? Math.max(20, Math.min(40, Math.round(len / 25))) : Math.max(2, Math.min(20, Math.round(len / 40)));
    const out = resample(smooth(pts, closed), n, closed);
    const sh = newShape(key, out);
    addShape(sh);
    if (closed) setCheckId(sh.id);
    setPenMsg("");
  }

  // ---------- pointer: one finger draws / taps / drags; two fingers zoom and pan ----------
  // iPhone: one finger sliding on the photo scrolls the page (the photo stays put); two fingers move and zoom it.
  // One finger still does the tool's job: taps place and draw, Pen draws, and Select drags when it starts on an item.
  // A mouse drag still moves the photo.
  function onPointerDown(e) {
    if (e.target.closest(".dz-overlay-ui")) return;
    cancelAnimationFrame(fling.current);
    if (e.isPrimary) { pointers.current.clear(); gesture.current = null; } // a new touch: forget any finger whose lift was missed
    stage.current.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 2) {
      // a second finger: stop whatever the first one started and move / zoom the photo instead
      const g0 = gesture.current;
      if (g0 && g0.type === "pen") setDraft(null);
      if (g0 && g0.saved && (g0.type === "move" || g0.type === "vertex" || g0.type === "edge")) undo();
      if (tip) tipDone();
      const [a, b] = [...pointers.current.values()];
      gesture.current = { type: "pinch", d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    // putting steps into a retaining wall: the tap goes on the wall
    if (placeSteps) {
      const w = shapes.find((x) => x.id === placeSteps);
      if (w) {
        const n = nearestAlong(w.pts, p);
        if (n.d * viewRef.current.s < 44) {
          const list = [...wallSteps(w), { t: Math.round(n.t * 1000) / 1000, count: 3 }];
          setShape(w.id, { steps: list }); setPlaceSteps(null); setPenMsg(""); setCountFor({ id: w.id, wi: list.length - 1 }); setCountMore(false);
        }
        else setPenMsg("Tap right on the wall where the steps go.");
      } else setPlaceSteps(null);
      gesture.current = null;
      return;
    }
    const g = { type: "tap", start: [e.clientX, e.clientY], last: [e.clientX, e.clientY], p, moved: false, touch: e.pointerType !== "mouse", t: performance.now(), vy: 0 };
    if (canWrite && tool === "pen" && !penFor) nudge("Pick what to draw first: tap an item under the picture.");
    else if (canWrite && (tool === "pen" || tool === "notepen")) { g.type = "pen"; g.pts = [p]; setDraft({ tool: "pen", pts: [p] }); }
    else if (canWrite && cur && cur.shape === "steps") { g.type = "box"; } // Steps: drag a box (one finger draws, it doesn't scroll)
    else if (canWrite && tool === "select") {
      // drag a corner of the selected shape, or the whole shape
      if (sel) {
        const tol = 18 / viewRef.current.s;
        if (isBoxSet(sel)) {
          const ci = sel.box.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < tol);
          if (ci >= 0) { g.type = "corner"; g.id = sel.id; g.ci = ci; g.box = sel.box; g.n = sel.lines.length; }
        } else if (isStepSet(sel)) {
          for (let li = 0; li < sel.lines.length && g.type === "tap"; li++) for (let ei = 0; ei < 2; ei++) {
            const q = sel.lines[li][ei];
            if (Math.hypot(q[0] - p[0], q[1] - p[1]) < tol) { g.type = "edge"; g.id = sel.id; g.li = li; g.ei = ei; g.lines = sel.lines; break; }
          }
        } else {
          const vi = sel.pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < tol);
          if (vi >= 0 && shapeKind(kind, sel) !== "point") { g.type = "vertex"; g.id = sel.id; g.vi = vi; g.from = sel.pts; }
        }
      }
      if (g.type === "tap") {
        const h = hit(p);
        if (h) { g.type = "move"; g.id = h.id; g.from = h.pts; g.lines = h.lines; g.box = h.box; } // selected when the finger lifts, so the card never jumps the photo mid-drag
      }
    }
    gesture.current = g;
  }
  function onPointerMove(e) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const r = stage.current.getBoundingClientRect();
      // work the change out now: the view updates later, after g has moved on
      const f = g.d ? d / g.d : 1, mx = m[0] - g.m[0], my = m[1] - g.m[1];
      const cx = m[0] - r.left, cy = m[1] - r.top;
      setView((v) => {
        const s = Math.min(Math.max(v.s * f, 0.05), 12), k = s / v.s;
        return { s, tx: cx - (cx - v.tx) * k + mx, ty: cy - (cy - v.ty) * k + my };
      });
      g.d = d; g.m = m;
      return;
    }
    const dx = e.clientX - g.last[0], dy = e.clientY - g.last[1];
    if (Math.hypot(e.clientX - g.start[0], e.clientY - g.start[1]) > TAP) g.moved = true;
    g.last = [e.clientX, e.clientY];
    if (g.type === "pen") {
      const p = toWorld(e.clientX, e.clientY);
      const lp = g.pts[g.pts.length - 1];
      if (Math.hypot(p[0] - lp[0], p[1] - lp[1]) * viewRef.current.s > 3) { g.pts = [...g.pts, p]; setDraft({ tool: "pen", pts: g.pts }); }
    } else if (g.type === "box") {
      if (g.moved) { const q = toWorld(e.clientX, e.clientY); setDraft({ tool, pts: [g.p, [q[0], g.p[1]], q, [g.p[0], q[1]], g.p], rect: true }); }
    } else if (g.type === "corner" && g.moved) {
      const q = toWorld(e.clientX, e.clientY);
      if (!g.saved) { past.current = [...past.current.slice(-59), data]; future.current = []; g.saved = true; }
      const box = g.box.map((c, i) => (i === g.ci ? q : c));
      change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === g.id ? withBox(x, box, g.n) : x)) }), false);
    } else if ((g.type === "move" || g.type === "vertex" || g.type === "edge") && g.moved) {
      const p = toWorld(e.clientX, e.clientY);
      const ox = p[0] - g.p[0], oy = p[1] - g.p[1];
      if (!g.saved) { past.current = [...past.current.slice(-59), data]; future.current = []; g.saved = true; }
      if (g.box && g.type === "move") {
        const box = g.box.map((q) => [q[0] + ox, q[1] + oy]);
        change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === g.id ? withBox(x, box, x.lines.length) : x)) }), false);
      } else if (g.lines) {
        // a set of steps: move every edge, or one end of one edge
        const lines = g.type === "move" ? g.lines.map((l) => l.map((q) => [q[0] + ox, q[1] + oy]))
          : g.lines.map((l, li) => (li === g.li ? l.map((q, ei) => (ei === g.ei ? [q[0] + ox, q[1] + oy] : q)) : l));
        change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === g.id ? withLines(x, lines) : x)) }), false);
      } else {
        const pts = g.type === "move" ? g.from.map((q) => [q[0] + ox, q[1] + oy]) : g.from.map((q, i) => (i === g.vi ? [q[0] + ox, q[1] + oy] : q));
        change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === g.id ? { ...x, pts } : x)) }), false);
      }
    } else if (g.moved && g.touch) {
      // one finger: scroll the page, not the photo
      const now = performance.now(), dt = Math.max(1, now - g.t);
      g.vy = 0.8 * (dy / dt) + 0.2 * g.vy; g.t = now;
      scrollerOf(stage.current).scrollBy(0, -dy);
    } else if (g.moved) setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy })); // mouse: pan
  }
  // let the page keep gliding a little after a quick swipe, like normal scrolling
  function glide(vy) {
    const el = scrollerOf(stage.current);
    let v = vy * 16, last = performance.now();
    const step = (now) => {
      const k = Math.min(3, (now - last) / 16); last = now;
      el.scrollBy(0, -v * k);
      v *= Math.pow(0.94, k);
      if (Math.abs(v) > 0.4) fling.current = requestAnimationFrame(step);
    };
    if (Math.abs(v) > 2) fling.current = requestAnimationFrame(step);
  }
  // the phone took the touch away (a long hold, a system gesture): stop, and don't count it as a tap
  function onPointerCancel(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") { if (pointers.current.size === 0) gesture.current = null; return; }
    gesture.current = null;
    if (g.type === "pen") setDraft(null);
    if ((g.type === "move" || g.type === "vertex") && g.saved) setCheckId(g.id);
  }
  function onPointerUp(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") { if (pointers.current.size === 0) gesture.current = null; return; }
    gesture.current = null;
    if (g.type === "tap" && g.touch && g.moved) { if (performance.now() - g.t < 80) glide(g.vy); return; }
    if ((g.type === "move" || g.type === "vertex") && g.saved) setCheckId(g.id);
    if (g.type === "pen") {
      setDraft(null);
      if (tool === "pen" && penFor) { penShape(penFor, g.pts); return; }
      if (g.pts.length >= 2) { addShape(newShape("pen", g.pts)); setFocusNote(true); }
      return;
    }
    if (g.type === "corner") return;
    if (g.type === "box" && g.moved) {
      // dragged a box: big enough? then it's a box of steps
      setDraft(null);
      const q = toWorld(e.clientX, e.clientY), k = viewRef.current.s;
      if (Math.abs(q[0] - g.p[0]) * k < 16 || Math.abs(q[1] - g.p[1]) * k < 12) { setPenMsg("Drag a bigger box where the steps go."); return; }
      addStepBox(tool, rectBox(g.p, q)); setPenMsg("");
      return;
    }
    if (g.type === "move" && canWrite) { setSelId(g.id); return; }
    if (g.moved || !canWrite) return;
    const p = g.p;
    if (tool === "select") { if (g.type === "tap") setSelId((hit(p) || {}).id || null); return; }
    if (tool === "erase") { const h = hit(p); if (h) change((d) => ({ ...d, shapes: d.shapes.filter((x) => x.id !== h.id) })); setSelId(null); return; }
    if (!cur) return;
    if (cur.shape === "point") { addShape(newShape(tool, [p])); return; }
    if (cur.shape === "steps") {
      // or tap the box's 4 corners; it finishes by itself on the 4th
      const got = draft && draft.tool === tool && !draft.rect ? draft.pts : [];
      if (got.length === 3) { setDraft(null); addStepBox(tool, orientBox([...got, p])); return; }
      setSelId(null);
      setDraft({ tool, pts: [...got, p] });
      return;
    }
    // area / line: each tap adds a corner; tapping the first corner again closes an area
    const pts = draft && draft.tool === tool ? draft.pts : [];
    if (cur.shape === "area" && pts.length >= 3 && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) * viewRef.current.s < 18) { finishDraft(); return; }
    setSelId(null);
    setDraft({ tool, pts: [...pts, p] });
  }

  const cardRef = useRef(null);
  // a Note pen mark was just drawn: put the cursor in "What should go here?"
  useEffect(() => {
    if (!focusNote) return;
    setFocusNote(false);
    const t = setTimeout(() => { const el = document.querySelector('[data-act="st-note"]'); if (el) el.focus({ preventScroll: true }); }, 120);
    return () => clearTimeout(t);
  }, [focusNote]);
  const barRef = useRef(null);
  // the tap that opens the card (finger down on the photo) must not also press a button that appears under it:
  // a click in the card only counts when the finger went down on the card
  const cardDown = useRef(false);
  useEffect(() => { cardDown.current = false; if (placeSteps && placeSteps !== selId) setPlaceSteps(null); if (countFor && countFor.id !== selId) { setCountFor(null); setCountMore(false); } }, [selId]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoView = useRef(null); // the view before the photo was moved to show the item, to put it back after
  function closeCard() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // closes the keyboard
    const a = autoView.current, v = viewRef.current;
    if (a && a.after && a.after.tx === v.tx && a.after.ty === v.ty && a.after.s === v.s) setView(a.before); // not moved by hand since
    autoView.current = null;
    setSelId(null);
  }
  // iPhone: the card sits under a shorter photo; bring the photo to the top and the item into the middle of it
  useEffect(() => {
    if (!selId || !stage.current || window.matchMedia("(min-width: 900px)").matches) return;
    const t = setTimeout(() => {
      const it = shapes.find((x) => x.id === selId);
      if (!it || !stage.current) return;
      // photo at the top, and the whole card (Done included) above the tab bar
      (barRef.current || stage.current).scrollIntoView({ block: "start" });
      if (cardRef.current) cardRef.current.scrollIntoView({ block: "nearest" });
      const r = stage.current.getBoundingClientRect();
      const [lx, ly] = labelAt(it, kind);
      const v = viewRef.current;
      const sx = lx * v.s + v.tx, sy = ly * v.s + v.ty;
      if (sx < 30 || sx > r.width - 30 || sy < 40 || sy > r.height - 30) {
        const moved = { ...v, tx: r.width / 2 - lx * v.s, ty: r.height / 2 - ly * v.s };
        if (!autoView.current) autoView.current = { before: v };
        autoView.current.after = moved;
        setView(moved);
      }
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selId]);
  const setShape = (id, patch) => change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const delShape = (id) => { change((d) => ({ ...d, shapes: d.shapes.filter((x) => x.id !== id) })); setSelId(null); };
  const selTool = sel ? toolFor(kind, sel) : null;
  const selNum = sel ? shapes.indexOf(sel) + 1 : 0;
  const drawing = draft && draft.tool !== "pen";
  const need = drawing ? (cur && cur.shape === "area" ? 3 : 2) : 0;
  const stepping = drawing && cur && cur.shape === "steps";
  const selSet = sel && isStepSet(sel);
  // sizes while drawing (on a satellite plan, where the app knows the scale)
  const draftSize = (() => {
    if (!drawing || !cur || !design.base.ftPerPx || draft.pts.length < 2) return "";
    const sz = shapeSize(design, { tool: draft.tool, pts: draft.pts, style: {} });
    if (cur.shape === "line" && sz.ft) {
      if (cur.retaining) { const h = ftNum(((cur.styles || []).find((o) => o.key === "height") || { options: ["1 ft"] }).options[0]) || 1; return `${sz.ft} ft long · ${Math.round(sz.ft * h)} sq ft face at ${h} ft high`; }
      return `${sz.ft} ft`;
    }
    if (cur.shape === "area" && draft.pts.length >= 3) { const a = shapeSize(design, { tool: draft.tool, pts: draft.pts }); return a.sqft ? `${a.sqft} sq ft` : ""; }
    return "";
  })();
  const selSize = sel && selTool && (selTool.unit === "sq ft" || selTool.unit === "linear ft") ? shapeSize(design, sel) : null;
  // "How many steps?": the box of steps or the steps in a wall it's for, and how many it has now
  const countShape = countFor && shapes.find((x) => x.id === countFor.id);
  const countNow = !countShape ? 0 : countFor.wi != null ? ((wallSteps(countShape)[countFor.wi] || {}).count || 0) : (countShape.lines || []).length;
  function setCount(n, close = true) {
    if (!countShape) return;
    const c = Math.max(1, Math.min(15, n));
    if (countFor.wi != null) setShape(countShape.id, { steps: wallSteps(countShape).map((w, i) => (i === countFor.wi ? { ...w, count: c } : w)) });
    else change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === countShape.id ? setStepCount(x, c) : x)) }));
    if (close) { setCountFor(null); setCountMore(false); }
  }
  const setWallCount = (x, wi, c) => setShape(x.id, { steps: wallSteps(x).map((w, i) => (i === wi ? { ...w, count: Math.max(1, Math.min(15, c)) } : w)) });
  const setSize = (k, v) => setShape(sel.id, { size: { ...(sel.size || {}), [k]: v === "" ? "" : Math.max(0, Math.min(100000, Number(v) || 0)) } });
  const hint = !canWrite ? "" : tool === "select" ? "Tap something to change it. Drag it to move it, or drag its white dots to reshape it."
    : tool === "erase" ? "Tap anything to rub it out."
      : tool === "pen" ? (!cur ? "Pen: pick what to draw below, then draw it with your finger."
        : cur.shape === "steps" ? "Pen: draw a rough box where the steps go, then pick how many."
        : cur.shape === "area" ? `Pen: draw the ${cur.label.toLowerCase()} with your finger. Go all the way around; it closes when you lift your finger.`
          : cur.shape === "steps" ? "Pen: draw a rough box where the steps go."
            : cur.shape === "point" ? `Pen: draw or tap where the ${cur.label.toLowerCase()} goes.` : `Pen: draw the ${cur.label.toLowerCase()} with your finger.`)
      : tool === "notepen" ? "Note pen: draw anything, then say what should go there. The AI only uses marks with a note."
      : cur && cur.shape === "steps" ? "Drag a box where the steps go (or tap its 4 corners), then pick how many steps."
      : cur && cur.shape === "point" ? `Tap to place a ${cur.label.toLowerCase()}.` : cur && cur.shape === "area" ? `Tap around the ${cur.label.toLowerCase()}, corner by corner.` : cur ? `Tap along the ${cur.label.toLowerCase()}.` : "";

  return (
    <div className="page dz-page ps-studio" data-studio={kind}>
      <header className="page-top dz-top">
        <Link href={backHref} className="icon-plain" aria-label={fromList ? "Back to Design Studio" : "Back to client"}><ArrowLeft size={22} /></Link>
        <input className="dz-name grow" value={design.name} onChange={(e) => setDesign((d) => ({ ...d, name: e.target.value }))} disabled={!canWrite} aria-label="Design name" />
        <span className={`dz-save ${saveState}`}>{saveState === "saving" ? "Saving…" : saveState === "error" ? "Not saved" : "Saved"}</span>
      </header>
      <p className="muted small dz-client"><span className={`ds-type ds-type-${kind}`}><Icon size={11} /> {S.label}</span>{client ? ` · ${client.name}${client.address ? ` · ${client.address}` : ""}` : ""}</p>
      {canWrite && !cloud && <p className="muted small">AI renders need you signed in to Crewly online. Drawing works here.</p>}
      {canWrite && cloud && (
        <div className="dz-bigacts">
          <button className="dz-ai" onClick={() => { finishDraft(); setSelId(null); setAiOpen(true); }} disabled={!imgUrl} data-act="st-ai"><Sparkles size={17} /> AI render · 3 options</button>
        </div>
      )}
      {msg && <p className="auth-msg">{msg}</p>}

      <div className="st-bar" ref={barRef} data-act="st-bar">
        {canWrite && (
          <div className="st-bar-l">
            <button onClick={undo} disabled={!past.current.length && !(draft && draft.pts.length)} aria-label="Undo" data-act="st-undo"><Undo2 size={18} /></button>
            <button onClick={redo} disabled={!future.current.length} aria-label="Redo" data-act="st-redo"><Redo2 size={18} /></button>
            <button className="dz-counts-btn" onClick={() => setListOpen(true)} data-act="st-items"><ListChecks size={17} /> {shapes.length} {shapes.length === 1 ? "item" : "items"}</button>
          </div>
        )}
        <div className="st-bar-r">
          <button onClick={() => zoomCenter(1 / 1.3)} aria-label="Zoom out" data-act="st-zoom-out"><Minus size={18} /></button>
          <button onClick={() => zoomCenter(1.3)} aria-label="Zoom in" data-act="st-zoom-in"><Plus size={18} /></button>
          <button onClick={fit} aria-label="Fit to screen" data-act="st-fit"><Maximize size={16} /></button>
        </div>
      </div>

      <div className={`st-wrap${sel && canWrite && !drawing ? " card-open" : ""}`}>
      <div className="st-col">
      <div className="dz-stage st-stage" ref={stage} onContextMenu={(e) => e.preventDefault()} style={{ "--ar": `${design.base.w} / ${design.base.h}` }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
        onWheel={onWheel} data-mode={tool === "select" ? "move" : tool} data-act="st-stage">
        <div className="dz-world" style={{ width: design.base.w, height: design.base.h, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})` }}>
          {imgUrl ? <img src={imgUrl} alt="" draggable={false} width={design.base.w} height={design.base.h} /> : <div className="dz-noimg" />}
          <StudioSvg data={data} base={design.base} kind={kind} labels selected={selId} draft={draft} unit={Math.min(2.4 / view.s, Math.max(design.base.w, design.base.h) / 300)} className="dz-svg" />
        </div>
      </div>
        {countShape && countNow > 0 && !drawing && (
          <div className="st-countbar" role="group" aria-label="How many steps?" data-act="st-countbar">
            <span className="st-countbar-q">How many steps?</span>
            {!countMore ? (
              <div className="st-count-nums">
                {[1, 2, 3, 4, 5].map((n) => <button key={n} className={countNow === n ? "on" : ""} onClick={() => setCount(n)} data-act={`st-count-${n}`}>{n}</button>)}
                <button className={countNow > 5 ? "on" : ""} onClick={() => { setCountMore(true); if (countNow < 6) setCount(6, false); }} data-act="st-count-more">6+</button>
              </div>
            ) : (
              <div className="st-count-step">
                <button onClick={() => setCount(countNow - 1, false)} disabled={countNow <= 1} aria-label="One fewer step" data-act="st-count-minus"><Minus size={18} /></button>
                <b data-act="st-count-val">{countNow}</b>
                <button onClick={() => setCount(countNow + 1, false)} disabled={countNow >= 15} aria-label="One more step" data-act="st-count-plus"><Plus size={18} /></button>
                <button className="primary-sm" onClick={() => { setCountFor(null); setCountMore(false); }} data-act="st-count-done"><Check size={15} /> Done</button>
              </div>
            )}
            {countFor.wi == null && <button className="ghost-sm" onClick={() => change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === countShape.id ? flipBox(x) : x)) }))} data-act="st-count-flip"><ArrowUpDown size={15} /> Flip</button>}
          </div>
        )}
        {placeSteps && (
          <div className="dz-pipe-bar st-drawbar" data-act="st-place-bar">
            <span>Tap on the wall where the steps go</span>
            <button className="ghost-sm" onClick={() => { setPlaceSteps(null); setPenMsg(""); }} data-act="st-place-cancel">Cancel</button>
          </div>
        )}
        {stepping && (
          <div className="dz-pipe-bar st-drawbar" data-act="st-draw-bar">
            <span>{cur.label}: {draft.rect ? "let go to make the box" : draft.pts.length === 1 ? "tap the next corner (3 more)" : draft.pts.length === 2 ? "2 more corners" : "1 more corner"} — or drag a box</span>
            <button className="ghost-sm" onClick={() => setDraft(null)} data-act="st-draw-cancel">Cancel</button>
          </div>
        )}
        {drawing && !stepping && (
          <div className="dz-pipe-bar st-drawbar" data-act="st-draw-bar">
            <span>{draft.pts.length < need ? `${cur.label}: tap ${need - draft.pts.length} more ${need - draft.pts.length === 1 ? "point" : "points"}` : cur.shape === "area" ? "Tap the first corner or Done to close it" : "Keep tapping, or Done"}
              {draftSize && <b className="st-measure" data-act="st-measure"> · {draftSize}</b>}</span>
            <button className="ghost-sm" onClick={() => setDraft(null)} data-act="st-draw-cancel">Cancel</button>
            <button className="primary-sm" onClick={finishDraft} disabled={draft.pts.length < need} data-act="st-draw-done"><Check size={15} /> Done</button>
          </div>
        )}
        {overNote && overUnder && overOver && overOther && !drawing && (
          <div className="st-overlap" data-act="st-overlap" role="status">
            <span>{overNote.gone
              ? `The ${short(toolFor(kind, overUnder).label)} is completely under the ${short(toolFor(kind, overOver).label)}. Remove the ${short(toolFor(kind, overUnder).label)}?`
              : `Overlaps the ${short(toolFor(kind, overOther).label)} — the ${short(toolFor(kind, overOver).label)} will win there. Trim the ${short(toolFor(kind, overUnder).label)}?`}</span>
            <div className="st-overlap-btns">
              <button className="ghost-sm" onClick={() => setOverNote(null)} data-act="st-overlap-keep">Keep</button>
              <button className="primary-sm" onClick={trimOverlap} data-act="st-overlap-trim">{overNote.gone ? "Remove" : "Trim"}</button>
            </div>
          </div>
        )}
      </div>

      {sel && canWrite && !drawing && (
        <div className="st-props panel" data-act="st-props" ref={cardRef}
          onPointerDownCapture={() => { cardDown.current = true; }}
          onClickCapture={(e) => { if (!cardDown.current && e.detail !== 0) { e.stopPropagation(); e.preventDefault(); } }}>
          <div className="st-props-head">
            <span className="st-num">{selNum}</span>
            <b className="grow">{selTool.label}{selSet ? ` · ${sel.lines.length} ${sel.lines.length === 1 ? "step" : "steps"}` : ""}</b>
            <button className="icon-plain del" onClick={() => delShape(sel.id)} aria-label="Delete" data-act="st-del"><Trash2 size={18} /></button>
            <button className="icon-plain" onClick={closeCard} aria-label="Close" data-act="st-props-x"><X size={20} /></button>
          </div>
          <div className="st-props-body">
            {selSet && isBoxSet(sel) && (
              <div className="st-stepcount" data-act="st-stepcount">
                <button onClick={() => change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === sel.id ? setStepCount(x, sel.lines.length - 1) : x)) }))} disabled={sel.lines.length <= 1} aria-label="One fewer step" data-act="st-steps-minus"><Minus size={20} /></button>
                <b data-act="st-steps-val">{sel.lines.length} {sel.lines.length === 1 ? "step" : "steps"}</b>
                <button onClick={() => change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === sel.id ? setStepCount(x, sel.lines.length + 1) : x)) }))} disabled={sel.lines.length >= 15} aria-label="One more step" data-act="st-steps-plus"><Plus size={20} /></button>
                <button className="ghost-sm" onClick={() => change((d) => ({ ...d, shapes: d.shapes.map((x) => (x.id === sel.id ? flipBox(x) : x)) }))} data-act="st-steps-flip"><ArrowUpDown size={15} /> Flip</button>
              </div>
            )}
            {selSet && !isBoxSet(sel) && (
              <div className="st-steps-btns">
                <button className="ghost-sm" onClick={() => setShape(sel.id, addStepLine(sel))} data-act="st-step-add"><ArrowUp size={15} /> Add a step</button>
                <button className="ghost-sm" onClick={() => setShape(sel.id, removeStepLine(sel))} disabled={sel.lines.length <= 1} data-act="st-step-remove"><ArrowDown size={15} /> Remove a step</button>
              </div>
            )}
            {(selTool.styles || []).filter((o) => !(selSet && o.key === "count")).map((o) => (
              <div key={o.key} className="st-style">
                <span className="muted small">{o.label}</span>
                <div className="eqp-chips">
                  {o.options.map((v) => (
                    <button key={v} className={`eqp-chip${((sel.style && sel.style[o.key]) || o.options[0]) === v ? " on" : ""}`} onClick={() => setShape(sel.id, { style: { ...(sel.style || {}), [o.key]: v } })}
                      data-act={`st-opt-${o.key}-${v.replace(/[^\w]+/g, "-")}`}>{v}</button>
                  ))}
                </div>
              </div>
            ))}
            {selSize && (
              <div className="st-size" data-act="st-size">
                {selTool.unit === "linear ft" ? (
                  selSize.ft != null && selSize.measured
                    ? <span><b>{selSize.ft} ft</b> <em className="muted small">long (measured)</em></span>
                    : <label><span className="muted small">Length</span><input type="number" inputMode="decimal" min="0" value={(sel.size && sel.size.ft) ?? ""} onChange={(e) => setSize("ft", e.target.value)} placeholder="ft" aria-label="Length in feet" data-act="st-size-ft" style={{ fontSize: 16 }} /><em className="muted small">ft</em></label>
                ) : (
                  selSize.sqft != null && selSize.measured
                    ? <span><b>{selSize.sqft} sq ft</b> <em className="muted small">(measured)</em></span>
                    : <label><span className="muted small">Size</span><input type="number" inputMode="decimal" min="0" value={(sel.size && sel.size.sqft) ?? ""} onChange={(e) => setSize("sqft", e.target.value)} placeholder="sq ft" aria-label="Size in square feet" data-act="st-size-sqft" style={{ fontSize: 16 }} /><em className="muted small">sq ft</em></label>
                )}
                {selTool.retaining && <span className="st-face" data-act="st-face">{wallFace(design, sel) ? <>Face: <b>{wallFace(design, sel)} sq ft</b> <em className="muted small">({selSize.ft} ft × {(sel.style && sel.style.height) || "1 ft"})</em></> : <em className="muted small">Add the length to see the face area</em>}</span>}
              </div>
            )}
            {selTool.retaining && (
              <div className="st-wallsteps" data-act="st-wallsteps">
                <span className="muted small">Steps built into the wall{(sel.steps || []).length ? `: ${sel.steps.length}` : ""}</span>
                {wallSteps(sel).map((w, wi) => (
                  <div key={wi} className="st-wallstep" data-act="st-wallstep">
                    <span className="grow">Steps {wi + 1} · <b>{w.count} {w.count === 1 ? "step" : "steps"}</b></span>
                    <button className="icon-btn" onClick={() => setWallCount(sel, wi, w.count - 1)} disabled={w.count <= 1} aria-label={`Fewer steps in set ${wi + 1}`} data-act="st-wallstep-minus"><Minus size={16} /></button>
                    <button className="icon-btn" onClick={() => setWallCount(sel, wi, w.count + 1)} disabled={w.count >= 15} aria-label={`More steps in set ${wi + 1}`} data-act="st-wallstep-plus"><Plus size={16} /></button>
                    <button className="icon-btn del" onClick={() => { setShape(sel.id, { steps: wallSteps(sel).filter((_, i) => i !== wi) }); setCountFor(null); }} aria-label={`Remove steps ${wi + 1}`} data-act="st-wallstep-x"><Trash2 size={16} /></button>
                  </div>
                ))}
                <div className="st-steps-btns">
                  <button className={`ghost-sm${placeSteps === sel.id ? " on" : ""}`} onClick={() => { setPlaceSteps(placeSteps === sel.id ? null : sel.id); setPenMsg(placeSteps === sel.id ? "" : "Tap on the wall where the steps go."); }} data-act="st-wall-steps-add"><Footprints size={15} /> {placeSteps === sel.id ? "Tap the wall… (cancel)" : "Add steps"}</button>
                </div>
              </div>
            )}
            <label className="st-note"><span className="muted small">{sel.tool === "pen" ? "What should go here?" : "Note for the AI"}</span>
              {sel.tool === "pen" && !(sel.note || "").trim() && <em className="st-nonote" data-act="st-nonote">No note: the AI will ignore this</em>}
              <input value={sel.note || ""} onChange={(e) => setShape(sel.id, { note: e.target.value.slice(0, 200) })} placeholder={sel.tool === "pen" ? "e.g. a small garden bed with hostas here" : selSet ? "e.g. 2 steps down to the lawn" : shapeKind(kind, sel) === "area" ? "e.g. curve this edge" : "e.g. by the front door"} data-act="st-note" style={{ fontSize: 16 }} />
            </label>
          </div>
          <div className="st-props-foot">
            <button className="primary" onClick={closeCard} data-act="st-props-done"><Check size={17} /> Done</button>
          </div>
        </div>
      )}
      </div>

      {tip && (
        <div className="st-tip" data-act="st-tip">
          <span>Two fingers to move or zoom the photo. One finger scrolls the page.</span>
          <button className="ghost-sm" onClick={tipDone} data-act="st-tip-ok">Got it</button>
        </div>
      )}
      {canWrite && (
        <div className="dz-tools st-tools">
          {hint && <p className="muted small dz-hint" data-act="st-hint">{hint}</p>}
          {penMsg && <p className="st-pen-msg" role="status" data-act="st-pen-msg">{penMsg}</p>}
          <div className="dz-toolrow st-basic">
            <button className={tool === "select" ? "on" : ""} onClick={() => pick("select")} data-act="st-tool-select"><Hand size={16} /> Select</button>
            <button className={tool === "pen" ? "on" : ""} onClick={() => pick("pen")} aria-pressed={tool === "pen"} data-act="st-tool-pen"><PenLine size={16} /> Pen{tool === "pen" && cur ? `: ${cur.label.split(" / ")[0]}` : ""}</button>
            <button className={tool === "erase" ? "on" : ""} onClick={() => pick("erase")} data-act="st-tool-erase"><Eraser size={16} /> Eraser</button>
          </div>
          <div className="dz-toolrow st-groups" role="tablist" aria-label="Tool groups">
            {S.groups.map((g, i) => (
              <button key={g.label} role="tab" aria-selected={group === i} className={`st-gtab${group === i ? " on" : ""}${g.tools.includes(tool) || (tool === "pen" && g.tools.includes(penFor)) ? " has" : ""}`} onClick={() => setGroup(i)} data-act={`st-group-${i}`}>{g.label}</button>
            ))}
          </div>
          <div className={`dz-toolrow st-toolset${pulse && tool === "pen" ? " st-pulse" : ""}`} data-act="st-toolset">
            {S.groups[group].tools.map((k) => {
              const t = S.tools[k];
              const on = tool === k || (tool === "pen" && penFor === k);
              return (
                <button key={k} className={on ? "on" : ""} onClick={() => pick(k)} data-act={`st-tool-${k}`} style={{ "--tc": t.color }}>
                  <i className={`st-swatch st-${t.shape}`} />{t.label}
                </button>
              );
            })}
            {group === S.groups.length - 1 && (
              <button className={tool === "notepen" ? "on" : ""} onClick={() => pick("notepen")} data-act="st-tool-notepen" style={{ "--tc": PEN.color }}>
                <i className="st-swatch st-line" />Note pen
              </button>
            )}
          </div>
        </div>
      )}

      {listOpen && (
        <div className="dash-overlay" onClick={() => setListOpen(false)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Items" data-act="st-list">
            <div className="grab" />
            <button type="button" className="icon-plain sheet-x" onClick={() => setListOpen(false)} aria-label="Close"><X size={22} /></button>
            <h2>{shapes.length} {shapes.length === 1 ? "item" : "items"}</h2>
            {shapes.length === 0 ? <p className="muted small">Nothing drawn yet. Pick a tool under the picture and draw on it.</p> : (
              <ul className="st-items">
                {shapes.map((x, i) => (
                  <li key={x.id}>
                    <button onClick={() => { setTool("select"); setSelId(x.id); setListOpen(false); }} data-act="st-item">
                      <span className="st-num" style={{ background: toolFor(kind, x).color }}>{i + 1}</span>
                      <span className="grow"><b>{shapeText(kind, x)}</b>{x.note ? <em className="muted small"> · {x.note}</em> : x.tool === "pen" ? <em className="st-nonote"> · No note: the AI will ignore this</em> : null}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {aiOpen && (
        <StudioRender account={account} design={design} imgUrl={imgUrl} kind={kind}
          onData={(fn) => change(fn, false)} onChosen={(id) => setDesign((d) => ({ ...d, chosen_render_id: id }))} onClose={() => { setAiOpen(false); setAutoRender(false); }} autoStart={autoRender} />
      )}
    </div>
  );
}
