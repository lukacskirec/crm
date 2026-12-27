"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Check, Undo2, Redo2, Plus, Minus, Maximize, MousePointer2, MapPin, Hexagon, Slash, Trash2, Sparkles, RotateCcw, ChevronsLeftRight, ListChecks } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { renderAspect } from "@/lib/designs";
import { loadImage } from "@/lib/designSheet";
import { TIMES } from "@/lib/studios";
import { MARK_TYPES, PICKS, markNote, needs, markId, marksSvg, markedPicture, maskPicture, editMask, changePrompt, versionsOf, rootOf, changesText } from "@/lib/studioChange";

const MAX_SIDE = 1600;
const TAP = 8;
function jpegOf(c) { return c.toDataURL("image/jpeg", 0.9); }
async function fnError(error) {
  try { const j = await error.context.json(); return j || {}; } catch { return { error: error.message || "Something went wrong." }; }
}
function scrollerOf(el) {
  for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return document.scrollingElement || document.documentElement;
}
const distSeg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
function inPoly(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i][1] > p[1]) !== (pts[j][1] > p[1]) && p[0] < ((pts[j][0] - pts[i][0]) * (p[1] - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
  }
  return c;
}
const ICON = { select: MousePointer2, point: MapPin, area: Hexagon, line: Slash };

// "Change this render": put numbered marks on a picked AI render, say what to change at each, and render it again
// with only those changes. Every round saves a new version; compare any version with the one before it.
export default function RenderChange({ design, kind, startId, list, urls, meta, status, setStatus, chosen, onAdd, onData, onChoose, onClose, BeforeAfter }) {
  const [baseId, setBaseId] = useState(startId);
  const [marks, setMarks] = useState([]);
  const [selId, setSelId] = useState(null);
  const [tool, setTool] = useState("point");
  const [draft, setDraft] = useState(null); // { type, pts } while tapping an area or a line
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState("");
  const [failed, setFailed] = useState(false);
  const [wh, setWh] = useState(null); // the render's size in pixels
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 });
  const [ba, setBa] = useState(null); // { before, after, title, r }
  const past = useRef([]), future = useRef([]);
  const stage = useRef(null), root = useRef(null), cardRef = useRef(null);
  const pointers = useRef(new Map()), gesture = useRef(null), fling = useRef(0), tick = useRef(null);
  const [, bump] = useState(0);

  const versions = versionsOf(list, meta, baseId);
  const cur = versions.find((v) => v.r.id === baseId) || { r: (list || []).find((r) => r.id === baseId), n: 1, parent: null };
  const base = cur.r;
  const url = base && urls[base.path];
  const myMeta = (base && meta[base.id]) || {};
  const left = status ? Math.max(0, (status.limit || 30) - (status.used || 0)) : null;
  const sel = marks.find((m) => m.id === selId) || null;
  const timeLabel = TIMES[myMeta.time || design.data.time || "day"];

  useEffect(() => () => { clearInterval(tick.current); cancelAnimationFrame(fling.current); }, []);
  // the screen behind stays still
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);

  function fit() {
    if (!stage.current || !wh) return;
    const r = stage.current.getBoundingClientRect();
    const s = Math.min(r.width / wh.w, r.height / wh.h);
    setView({ s, tx: (r.width - wh.w * s) / 2, ty: (r.height - wh.h * s) / 2 });
  }
  useEffect(() => { fit(); const f = () => fit(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [wh]);
  useEffect(() => { if (sel && cardRef.current && cardRef.current.scrollIntoView) cardRef.current.scrollIntoView({ block: "nearest" }); }, [selId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- marks, with undo ----------
  function save() { past.current.push(marks); if (past.current.length > 80) past.current.shift(); future.current = []; }
  function change(fn) { save(); setMarks((m) => fn(m)); }
  function undo() {
    if (draft && draft.pts.length) { setDraft((d) => (d.pts.length > 1 ? { ...d, pts: d.pts.slice(0, -1) } : null)); return; }
    if (!past.current.length) return;
    future.current.push(marks); setMarks(past.current.pop()); bump((x) => x + 1);
  }
  function redo() { if (!future.current.length) return; past.current.push(marks); setMarks(future.current.pop()); bump((x) => x + 1); }
  const setMark = (id, patch) => change((ms) => ms.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  function addMark(type, pts) {
    const m = { id: markId(), type, pts, pick: "", text: "" };
    change((ms) => [...ms, m]);
    setSelId(m.id); setDraft(null);
  }
  function delMark(id) { change((ms) => ms.filter((m) => m.id !== id)); if (selId === id) setSelId(null); }

  // ---------- pointer: one finger scrolls the page, two fingers move / zoom, taps place marks ----------
  const toN = (cx, cy) => {
    const r = stage.current.getBoundingClientRect();
    return [((cx - r.left - view.tx) / view.s) / wh.w, ((cy - r.top - view.ty) / view.s) / wh.h];
  };
  const toS = (p) => [p[0] * wh.w * view.s + view.tx, p[1] * wh.h * view.s + view.ty];
  function hitMark(cx, cy) {
    const r = stage.current.getBoundingClientRect();
    const q = [cx - r.left, cy - r.top];
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i], ps = m.pts.map(toS);
      if (m.type === "point" && Math.hypot(q[0] - ps[0][0], q[1] - ps[0][1]) < 22) return m;
      if (m.type === "line" && distSeg(q, ps[0], ps[1]) < 16) return m;
      if (m.type === "area" && (inPoly(q, ps) || ps.some((p, k) => distSeg(q, p, ps[(k + 1) % ps.length]) < 14))) return m;
    }
    return null;
  }
  function hitVertex(cx, cy) {
    if (!sel || sel.type === "point") return -1;
    const r = stage.current.getBoundingClientRect();
    const q = [cx - r.left, cy - r.top];
    return sel.pts.map(toS).findIndex((p) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 20);
  }
  function onDown(e) {
    if (!wh) return;
    cancelAnimationFrame(fling.current);
    if (e.isPrimary) { pointers.current.clear(); gesture.current = null; }
    stage.current.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 2) {
      const g0 = gesture.current;
      if (g0 && g0.saved) undo();
      const [a, b] = [...pointers.current.values()];
      gesture.current = { type: "pinch", d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      return;
    }
    const g = { type: "tap", start: [e.clientX, e.clientY], last: [e.clientX, e.clientY], moved: false, touch: e.pointerType !== "mouse", t: performance.now(), vy: 0 };
    if (tool === "select" || (!draft && sel)) {
      const k = hitVertex(e.clientX, e.clientY);
      if (k >= 0) Object.assign(g, { type: "vertex", id: sel.id, k });
      else if (tool === "select") { const m = hitMark(e.clientX, e.clientY); if (m) Object.assign(g, { type: "move", id: m.id, from: m.pts, p0: toN(e.clientX, e.clientY) }); }
    }
    gesture.current = g;
  }
  function onMove(e) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const r = stage.current.getBoundingClientRect();
      const f = g.d ? d / g.d : 1, mx = m[0] - g.m[0], my = m[1] - g.m[1], cx = m[0] - r.left, cy = m[1] - r.top;
      setView((v) => { const s = Math.min(Math.max(v.s * f, 0.05), 12), k = s / v.s; return { s, tx: cx - (cx - v.tx) * k + mx, ty: cy - (cy - v.ty) * k + my }; });
      g.d = d; g.m = m;
      return;
    }
    const dx = e.clientX - g.last[0], dy = e.clientY - g.last[1];
    g.last = [e.clientX, e.clientY];
    if (!g.moved && Math.hypot(e.clientX - g.start[0], e.clientY - g.start[1]) > TAP) g.moved = true;
    if (!g.moved) return;
    if (g.type === "move" || g.type === "vertex") {
      if (!g.saved) { save(); g.saved = true; }
      const p = toN(e.clientX, e.clientY);
      const cl = (v) => Math.max(0, Math.min(1, v));
      if (g.type === "move") { const ddx = p[0] - g.p0[0], ddy = p[1] - g.p0[1]; setMarks((ms) => ms.map((m) => (m.id === g.id ? { ...m, pts: g.from.map((q) => [cl(q[0] + ddx), cl(q[1] + ddy)]) } : m))); }
      else setMarks((ms) => ms.map((m) => (m.id === g.id ? { ...m, pts: m.pts.map((q, k) => (k === g.k ? [cl(p[0]), cl(p[1])] : q)) } : m)));
    } else if (g.touch) {
      const now = performance.now(), dt = Math.max(1, now - g.t);
      g.vy = 0.8 * (dy / dt) + 0.2 * g.vy; g.t = now;
      scrollerOf(stage.current).scrollBy(0, -dy);
    } else setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
  }
  function glide(vy) {
    const el = scrollerOf(stage.current);
    let v = vy * 16, last = performance.now();
    const step = (now) => { const k = Math.min(3, (now - last) / 16); last = now; el.scrollBy(0, -v * k); v *= Math.pow(0.94, k); if (Math.abs(v) > 0.4) fling.current = requestAnimationFrame(step); };
    if (Math.abs(v) > 2) fling.current = requestAnimationFrame(step);
  }
  function onCancel(e) { pointers.current.delete(e.pointerId); if (gesture.current && gesture.current.type !== "pinch") gesture.current = null; else if (!pointers.current.size) gesture.current = null; }
  function onUp(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") { if (!pointers.current.size) gesture.current = null; return; }
    gesture.current = null;
    if (g.type === "tap" && g.moved) { if (g.touch && performance.now() - g.t < 80) glide(g.vy); return; }
    if (g.type === "move" || g.type === "vertex") { setSelId(g.id); return; }
    // a tap
    const p = toN(e.clientX, e.clientY);
    if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1) return;
    if (tool === "select") { const m = hitMark(e.clientX, e.clientY); setSelId(m ? m.id : null); return; }
    if (tool === "point") { addMark("point", [p]); return; }
    const d = draft && draft.type === tool ? draft : { type: tool, pts: [] };
    if (tool === "area" && d.pts.length >= 3) {
      const f = toS(d.pts[0]), r = stage.current.getBoundingClientRect();
      if (Math.hypot(e.clientX - r.left - f[0], e.clientY - r.top - f[1]) < 22) { addMark("area", d.pts); return; }
    }
    const pts = [...d.pts, p];
    if (tool === "line" && pts.length === 2) { addMark("line", pts); return; }
    setSelId(null);
    setDraft({ type: tool, pts });
  }
  function zoomCenter(k) {
    const r = stage.current.getBoundingClientRect(), cx = r.width / 2, cy = r.height / 2;
    setView((v) => { const s = Math.min(Math.max(v.s * k, 0.05), 12), f = s / v.s; return { s, tx: cx - (cx - v.tx) * f, ty: cy - (cy - v.ty) * f }; });
  }

  // ---------- render with changes ----------
  async function run() {
    setErr(""); setFailed(false);
    if (!marks.length) { setErr("Put a mark on the picture first: pick Point, Area or Line and tap the picture."); return; }
    const blank = marks.findIndex((m) => !markNote(m));
    if (blank >= 0) { setSelId(marks[blank].id); setErr(`Mark ${blank + 1} needs a note: pick one or say it your way.`); return; }
    if (left === 0) { setErr("No AI renders left today. Try again tomorrow."); return; }
    const n = left == null ? count : Math.min(count, left);
    setBusy(true); setSecs(0); clearInterval(tick.current); tick.current = setInterval(() => setSecs((x) => x + 1), 1000);
    let pics;
    try {
      const img = await loadImage(url);
      const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
      const c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d").drawImage(img, 0, 0, W, H);
      const withMap = !!(status && status.takes_map);
      pics = { W, H, plain: jpegOf(c), drawn: jpegOf(await markedPicture(img, marks, W, H)), mask: await editMask(marks, W, H), map: withMap ? jpegOf(await maskPicture(marks, W, H)) : null };
    } catch { clearInterval(tick.current); setBusy(false); setFailed(true); setErr("Couldn't read the render to send it. Try again."); return; }
    const prompt = changePrompt(marks, { mask: !!pics.map, time: timeLabel && timeLabel.toLowerCase() });
    const round = `${Date.now()}`, rootId = rootOf(meta, base.id);
    const saved = marks.map(({ id, type, pts, pick, text }) => ({ id, type, pts, pick, text }));
    let firstErr = "";
    const made = (await Promise.all(Array.from({ length: n }, async (_, take) => {
      const { data: res, error } = await supabase.functions.invoke("design-render", {
        body: { action: "render", design_id: design.id, plain: pics.plain, drawn: pics.drawn, mask: pics.mask, ...(pics.map ? { map: pics.map } : {}), prompt, aspect: renderAspect({ w: pics.W, h: pics.H }) },
      });
      if (error || !res || !res.render) {
        const j = error ? await fnError(error) : {};
        firstErr = firstErr || j.error || "The AI didn't send it back.";
        if (j.code === "limit") setStatus((st) => (st ? { ...st, used: st.limit } : st));
        return null;
      }
      const r = res.render;
      onAdd(r);
      onData((d) => ({ ...d, renders: { ...(d.renders || {}), [r.id]: { variant: myMeta.variant || "a", batch: `rev-${round}`, time: myMeta.time || d.time, from: base.id, root: rootId, round, take, marks: saved } } }));
      setStatus((st) => (st ? { ...st, used: (st.used || 0) + 1 } : st));
      return r;
    }))).filter(Boolean);
    clearInterval(tick.current); setBusy(false);
    if (!made.length) { setFailed(true); setErr(`${firstErr} Your marks are kept: try again.`); return; }
    if (made.length < n) setErr(`${n - made.length} of ${n} didn't work. The others are saved as new versions.`);
    past.current = []; future.current = []; setMarks([]); setSelId(null); setDraft(null);
    setBaseId(made[0].id);
  }

  function pickVersion(id) {
    if (id === baseId) return;
    if (marks.length && !window.confirm("Switch versions? The marks you haven't rendered yet will be cleared.")) return;
    past.current = []; future.current = []; setMarks([]); setSelId(null); setDraft(null); setErr(""); setFailed(false);
    setBaseId(id);
  }

  const drawing = draft && draft.pts.length > 0;
  const need = draft ? needs(draft.type) : 0;
  const madeFrom = cur.parent && (list || []).find((r) => r.id === cur.parent);
  const asked = myMeta.marks || [];

  return createPortal(
    <div className="rc" ref={root} role="dialog" aria-label="Change this render" data-act="rc" onClick={(e) => e.stopPropagation()}>
      <div className="rc-top">
        <h2>Change this render</h2>
        <button className="icon-plain" onClick={() => !busy && onClose()} aria-label="Close" data-act="rc-x"><X size={22} /></button>
      </div>
      <div className="rc-body">
        {versions.length > 1 && (
          <div className="rc-versions" data-act="rc-versions">
            {versions.map((v) => (
              <button key={v.r.id} className={`rc-ver${v.r.id === baseId ? " on" : ""}`} onClick={() => pickVersion(v.r.id)} disabled={busy} data-act="rc-ver" data-n={v.n}>
                {urls[v.r.path] ? <img src={urls[v.r.path]} alt="" /> : <Loader2 className="spin" size={14} />}
                <span><b>Version {v.n}</b>{chosen === v.r.id ? " · chosen" : ""}<br /><em>{v.n === 1 ? "original" : changesText((meta[v.r.id] || {}).marks) || "changes"}</em></span>
              </button>
            ))}
          </div>
        )}
        <div className="rc-info" data-act="rc-info">
          <b>Version {cur.n}{cur.n === 1 ? " (original)" : ""}</b>
          {asked.length > 0 && <span className="muted small" data-act="rc-asked">Changes asked: {asked.map((m, i) => `${i + 1}) ${markNote(m)}`).join(" · ")}</span>}
          <div className="rc-info-btns">
            {madeFrom && urls[madeFrom.path] && url && (
              <button className="ghost-sm" onClick={() => setBa({ before: urls[madeFrom.path], after: url, title: `Version ${cur.n}`, r: base })} data-act="rc-ba"><ChevronsLeftRight size={14} /> Before / after</button>
            )}
            {base && (chosen === base.id
              ? <span className="dr-chosen" data-act="rc-chosen"><Check size={14} /> Chosen</span>
              : <button className="primary-sm" onClick={() => onChoose(base)} data-act="rc-use"><Check size={14} /> Use this one</button>)}
          </div>
        </div>

        <div className="st-bar rc-bar" data-act="rc-bar">
          <div className="st-bar-l">
            <button onClick={undo} disabled={busy || (!past.current.length && !drawing)} aria-label="Undo" data-act="rc-undo"><Undo2 size={18} /></button>
            <button onClick={redo} disabled={busy || !future.current.length} aria-label="Redo" data-act="rc-redo"><Redo2 size={18} /></button>
            <span className="rc-count" data-act="rc-count"><ListChecks size={16} /> {marks.length} {marks.length === 1 ? "mark" : "marks"}</span>
          </div>
          <div className="st-bar-r">
            <button onClick={() => zoomCenter(1 / 1.3)} aria-label="Zoom out" data-act="rc-zoom-out"><Minus size={18} /></button>
            <button onClick={() => zoomCenter(1.3)} aria-label="Zoom in" data-act="rc-zoom-in"><Plus size={18} /></button>
            <button onClick={fit} aria-label="Fit to screen" data-act="rc-fit"><Maximize size={16} /></button>
          </div>
        </div>

        <div className="dz-stage rc-stage" ref={stage} style={{ "--ar": wh ? `${wh.w} / ${wh.h}` : "4 / 3", "--arn": wh ? wh.w / wh.h : 4 / 3 }} onContextMenu={(e) => e.preventDefault()}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}>
          <div className="dz-world" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`, width: wh ? wh.w : 0, height: wh ? wh.h : 0 }}>
            {url ? <img src={url} alt="The render" draggable={false} onLoad={(e) => setWh({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} /> : null}
            {wh && <svg className="dz-svg rc-svg" viewBox={`0 0 ${wh.w} ${wh.h}`} width={wh.w} height={wh.h} dangerouslySetInnerHTML={{ __html: marksSvg(marks, wh.w, wh.h, { sel: selId, draft }) }} />}
          </div>
          {!url && <span className="st-wait"><Loader2 className="spin" /></span>}
        </div>

        {drawing && (
          <div className="dz-pipe-bar st-drawbar" data-act="rc-draw-bar">
            <span>{draft.type === "line" ? "Line: now tap where it ends" : draft.pts.length < need ? `Area: tap ${need - draft.pts.length} more ${need - draft.pts.length === 1 ? "corner" : "corners"}` : "Tap the first corner or Done to close it"}</span>
            <button className="ghost-sm" onClick={() => setDraft(null)} data-act="rc-draw-cancel">Cancel</button>
            {draft.type === "area" && <button className="primary-sm" onClick={() => addMark("area", draft.pts)} disabled={draft.pts.length < 3} data-act="rc-draw-done"><Check size={15} /> Done</button>}
          </div>
        )}

        {sel && !drawing && (
          <div className="rc-card panel" ref={cardRef} data-act="rc-card">
            <div className="rc-card-head">
              <b><i className="rc-num">{marks.indexOf(sel) + 1}</i> {MARK_TYPES.find((t) => t.key === sel.type).label}</b>
              <button className="icon-plain del" onClick={() => delMark(sel.id)} aria-label="Delete this mark" data-act="rc-del"><Trash2 size={17} /></button>
            </div>
            <div className="rc-picks" data-act="rc-picks">
              {PICKS[sel.type].map((p) => (
                <button key={p} className={`eqp-chip${sel.pick === p ? " on" : ""}`} onClick={() => setMark(sel.id, { pick: sel.pick === p ? "" : p })} data-act={`rc-pick-${p.replace(/[^\w]+/g, "-")}`}>{p}</button>
              ))}
            </div>
            <label className="rc-say">
              <span className="muted small">Say it your way</span>
              <input value={sel.text || ""} onChange={(e) => setMarks((ms) => ms.map((m) => (m.id === sel.id ? { ...m, text: e.target.value.slice(0, 240) } : m)))}
                onFocus={() => save()} placeholder="e.g. no grass between the patio and the house, use river rock" data-act="rc-text" style={{ fontSize: 16 }} />
            </label>
            <button className="primary-sm rc-card-done" onClick={() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); setSelId(null); }} data-act="rc-card-done"><Check size={15} /> Done</button>
          </div>
        )}

        <div className="dz-toolrow rc-tools" data-act="rc-tools">
          {[{ key: "select", label: "Select" }, ...MARK_TYPES].map((t) => {
            const I = ICON[t.key];
            return <button key={t.key} className={`dz-tool${tool === t.key ? " on" : ""}`} onClick={() => { setTool(t.key); setDraft(null); }} data-act={`rc-tool-${t.key}`}><I size={16} /> {t.label}</button>;
          })}
        </div>
        <p className="muted small rc-hint" data-act="rc-hint">{tool === "select" ? "Tap a mark to change its note. Drag it to move it, or drag its white dots to reshape it" : MARK_TYPES.find((t) => t.key === tool).hint}. One finger scrolls, two fingers move or zoom.</p>

        {marks.length > 0 && (
          <ol className="rc-list" data-act="rc-list">
            {marks.map((m, i) => (
              <li key={m.id}>
                <button className={selId === m.id ? "on" : ""} onClick={() => { setTool("select"); setSelId(m.id); }} data-act="rc-list-item">
                  <i className="rc-num">{i + 1}</i> <b>{MARK_TYPES.find((t) => t.key === m.type).label}</b> <span>{markNote(m) || <em className="rc-need">needs a note</em>}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        <div className="rc-go panel" data-act="rc-go">
          <div className="rc-howmany" role="group" aria-label="How many renders">
            {[1, 3].map((k) => <button key={k} className={`eqp-chip${count === k ? " on" : ""}`} onClick={() => setCount(k)} disabled={busy} data-act={`rc-count-${k}`}>{k} {k === 1 ? "render" : "renders"}</button>)}
          </div>
          <span className="muted small" data-act="rc-uses">{!status ? "Checking…" : status.configured === false ? "AI render isn't set up yet." : `Uses ${count} AI ${count === 1 ? "render" : "renders"} · ${left} left today`}</span>
          {failed && !busy
            ? <button className="primary-sm" onClick={run} disabled={left === 0} data-act="rc-retry"><RotateCcw size={15} /> Try again</button>
            : <button className="primary-sm" onClick={run} disabled={busy || !marks.length || !status || status.configured === false || left === 0} data-act="rc-run">
              {busy ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} Render with changes ({marks.length})
            </button>}
          {busy && <p className="muted small" data-act="rc-progress"><Loader2 size={14} className="spin" /> The AI is making your changes… {secs}s</p>}
          {err && <p className="auth-msg" data-act="rc-err">{err}</p>}
        </div>
      </div>
      {ba && <BeforeAfter before={ba.before} after={ba.after} title={ba.title} chosen={chosen === ba.r.id} onUse={() => onChoose(ba.r)} onDelete={null} onClose={() => setBa(null)} />}
    </div>,
    document.body,
  );
}
