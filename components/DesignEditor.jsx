"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ArrowLeft, Loader2, Hand, Plus, Minus, Maximize, Undo2, ListChecks, Trash2, Copy, X, Image as ImageIcon, Printer,
  FileText, Spline, Check, Pencil, Sparkles, Share2, Eye, Wrench, Grid3x3, Contrast, Ban, AlertTriangle, Sprout, Wand2, PenLine, Fence as FenceIcon, Flower2, Home, ChevronDown, ChevronUp,
  Crop, ChevronLeft, ChevronRight, RotateCcw,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList } from "@/lib/localdb";
import { useAccount, canWriteWork, useShell } from "@/components/AppShell";
import EquipPicker from "@/components/designs/EquipPicker";
import PhotoStudio from "@/components/designs/PhotoStudio";
import { studioOf } from "@/lib/studios";
import { loadCatalog, saveCatalog, emptyCatalog, headEq, partEq, pipeSize, eqText, EQ_KINDS, lastPick, rememberPick } from "@/lib/equipment";
import DesignSvg from "@/components/DesignSvg";
import { hitTest, project, resolve, toLink } from "@/lib/designGeo";
import {
  HEAD_TYPES, PART_TYPES, PIPE_KINDS, pipeKind, ZONE_COLORS, uid, blankData, defaultRadius, pxToFt, countDesign, pipeLength,
  getDesign, saveDesign, baseImageUrl, usesClean,
} from "@/lib/designs";
import RenderPanel from "@/components/designs/RenderPanel";
import ShareDesign from "@/components/designs/ShareDesign";
import EquipmentSheet from "@/components/designs/EquipmentSheet";
import DeleteDesign from "@/components/designs/DeleteDesign";
import DesignTourOffer from "@/components/designs/DesignTourOffer";
import AddToQuote from "@/components/designs/AddToQuote";
import { planDryFix } from "@/lib/dryFix";
import { makeCleanBase, dropCleanBase, CLEAN_LOOKS } from "@/lib/cleanBase";
import { outlineSummary, outlinesOf } from "@/lib/cleanGuide";
import { DRIP_DEFAULTS, DRIP_SIZES, DRIP_SPACINGS, DRIP_FLOWS, dripOf, dripInfo, dripZones, dripWarnings, dripGapWarnings, bedDrip } from "@/lib/drip";
import { overspray, headNumbers, pointInPoly, drawDry, drawLawn, drawBeds, drawFences, drawHeadNumbers, editMaskPng, lawnCoverage, parseAreas, foundSummary, OUTLINE_KINDS, MORE_KINDS, listOfKind, kindOf, bedWatering, distToLine, lineLength } from "@/lib/designAccuracy";

const TOOLS = [
  { key: "move", label: "Move", icon: Hand },
  { key: "spray", label: "Spray" },
  { key: "rotor", label: "Rotor" },
  { key: "drip", label: "Drip" },
  { key: "pipe:main", label: "Main line", icon: Spline },
  { key: "pipe:lateral", label: "Lateral", icon: Spline },
  { key: "pipe:drip", label: "Drip line", icon: Spline },
  { key: "valve", label: "Valve" },
  { key: "valvebox", label: "Valve box" },
  { key: "controller", label: "Controller (timer)" },
  { key: "backflow", label: "Backflow" },
  { key: "water", label: "Water source" },
  // driveway, house, garden bed, lawn, fence…: pick the kind from the chips, then tap around it
  { key: "outline", label: "Outline", icon: PenLine },
];
// design data lists for each kind of selected outline
const LIST = { dry: "dry", lawn: "lawn", bed: "beds", fence: "fences", property: "property" };
const SEL = { dry: "dry", lawn: "lawn", beds: "bed", fences: "fence", property: "property" };
const kindIcon = (key) => (key === "Fence" ? FenceIcon : key === "Garden bed" ? Flower2 : key === "Lawn" ? Sprout : key === "House" ? Home : key === "Property line" ? Crop : Ban);
const ARCS = [90, 180, 270, 360];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// finger-sized tap targets, in screen pixels (divided by the zoom to get picture pixels)
const TAP = 22;        // a head or part
const PIPE_TAP = 16;   // a pipe
const SNAP = 18;       // joining a new pipe or head onto a line
const PULL_OFF = 44;   // drag a head on a line this far away from it to pull it off
const POINT_BIAS = 5;  // heads and parts win over a line this much closer (they sit on top of lines)

const pickDrip = (p) => Object.fromEntries(["size", "spacing", "gph"].filter((k) => p[k] != null).map((k) => [k, p[k]]));

// "Add 3 spray heads: near head 4, near head 3 (2)"
function addGroups(adds) {
  const by = new Map();
  for (const a of adds) {
    const t = a.head.type === "rotor" ? "rotor" : "spray head";
    if (!by.has(t)) by.set(t, new Map());
    const where = a.text.replace(/^Add 1 (rotor|spray head) /, "");
    by.get(t).set(where, (by.get(t).get(where) || 0) + 1);
  }
  return [...by.entries()].map(([t, m]) => {
    const n = [...m.values()].reduce((s, v) => s + v, 0);
    const where = [...m.entries()].map(([w, c]) => (c > 1 ? `${w} (${c})` : w)).join(", ");
    return { key: t, n, text: n === 1 ? `Add 1 ${t} ${where}` : `Add ${n} ${t}s: ${where}` };
  });
}

export default function DesignEditor({ id }) {
  const account = useAccount();
  const router = useRouter();
  const canWrite = canWriteWork(account);
  const cloud = account && account.mode === "cloud";
  const { settings } = useShell();
  // equipment: the company's list, "Which head?" asked as you place (a card at the bottom that covers everything just
  // placed), and the full picker
  const [cat, setCat] = useState(emptyCatalog());
  const [eqAsk, setEqAsk] = useState(null); // { kind, ids }
  const [eqPick, setEqPick] = useState(null); // { kind, ids, value }
  const [eqNote, setEqNote] = useState("");
  useEffect(() => { if (account) loadCatalog(account).then(({ cat: c }) => setCat(c)); }, [account && account.company && account.company.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const askOn = !settings || settings.designEqAsk !== false;
  function askEq(kind, id) {
    if (!askOn) return;
    setEqAsk((a) => (a && a.kind === kind ? { kind, ids: [...a.ids, id] } : { kind, ids: [id] }));
  }
  function applyEq(kind, ids, value) {
    const set = new Set(ids);
    change((d) => {
      if (kind === "pipe") return { ...d, pipes: d.pipes.map((p) => (set.has(p.id) ? { ...p, size: value } : p)) };
      if (kind === "dripline") return { ...d, pipes: d.pipes.map((p) => (set.has(p.id) ? { ...p, size: value.size || p.size, eq: { brand: value.brand || "", model: value.model || "" } } : p)) };
      if (kind === "rotor" || kind === "spray" || kind === "drip") return { ...d, heads: d.heads.map((h) => (set.has(h.id) ? { ...h, eq: value } : h)) };
      return { ...d, parts: d.parts.map((p) => (set.has(p.id) ? { ...p, eq: value } : p)) };
    });
    setEqAsk((a) => (a && a.kind === kind ? null : a));
    setEqPick(null);
  }
  async function updateCat(c) { setCat(c); const note = await saveCatalog(account, c); setEqNote(note); }
  const [design, setDesign] = useState(null);
  const [missing, setMissing] = useState("");
  const [imgUrl, setImgUrl] = useState(null);
  // the clean base picture: the photo underneath (origUrl), a view-only blend, and the sheet that makes / switches it
  const [origUrl, setOrigUrl] = useState(null);
  const [cleanMix, setCleanMix] = useState(1); // 1 = clean picture, 0 = satellite photo (view only)
  const [clean, setClean] = useState(null); // the sheet: { step: "pick" | "making" | "preview" | "manage", look, made, error }
  const [cleanOfferOff, setCleanOfferOff] = useState(false);
  const [outlineFlash, setOutlineFlash] = useState(false); // after "Use this": the outlines glow for a moment
  useEffect(() => { if (!outlineFlash) return; const t = setTimeout(() => setOutlineFlash(false), 4500); return () => clearTimeout(t); }, [outlineFlash]);
  const [client, setClient] = useState(null);
  const [mode, setMode] = useState("move");
  const [zoneId, setZoneId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null); // pipe being drawn
  const [draftSnaps, setDraftSnaps] = useState([]); // what each draft point is joined to (or null)
  const [dryDraft, setDryDraft] = useState(null); // the outline being drawn (its points; what it is = outlineKind)
  const [outlineKind, setOutlineKindRaw] = useState("Driveway"); // the Outline tool's chip (remembered)
  useEffect(() => { try { const k = localStorage.getItem("design_outline_kind"); if (k && OUTLINE_KINDS.some((x) => x.key === k)) setOutlineKindRaw(k); } catch { /* private mode */ } }, []);
  const setOutlineKind = (k) => { setOutlineKindRaw(k); try { localStorage.setItem("design_outline_kind", k); } catch { /* private mode */ } };
  const isFence = outlineKind === "Fence";
  const [peek, setPeek] = useState(null); // the slider being dragged: the panel goes see-through except that slider
  const [panelMin, setPanelMin] = useState(false); // edit panel shrunk to its title bar (kept while you edit)
  const [find, setFind] = useState(null); // Find driveway & lawn: { busy } | { dry, lawn } (preview) | { error }
  const [spot, setSpot] = useState(null); // a dry spot jumped to from the coverage list
  const [tour, setTour] = useState(null); // "Show me": { i } — stepping through the dry spots
  const [fix, setFix] = useState(null); // "Adjust": the planned head changes, previewed until Apply / Cancel
  const [fixUndo, setFixUndo] = useState(null); // after Apply: { data } for a while
  const [snap, setSnap] = useState(null); // highlight: what a tap here would join
  const [pipeKindNow, setPipeKindNow] = useState("lateral"); // main line or lateral, for the pipe being drawn
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 });
  const [saveState, setSaveState] = useState("saved");
  const [sheet, setSheet] = useState(null); // "counts" | "zone"
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [printUrl, setPrintUrl] = useState(null);
  const [aiOpen, setAiOpen] = useState(false); // the AI render panel (kept open while minimized)
  const [aiMin, setAiMin] = useState(false);

  const stage = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const history = useRef([]);
  const firstSave = useRef(true);
  const viewRef = useRef(view);
  viewRef.current = view;

  // ---------- load ----------
  useEffect(() => {
    if (!account) return;
    (async () => {
      const d = await getDesign(account, id);
      if (!d) return setMissing("Couldn't find that design.");
      const data = d.data && d.data.zones ? d.data : blankData();
      setDesign({ ...d, data });
      setZoneId(data.zones[0] ? data.zones[0].id : null);
      setImgUrl(await baseImageUrl(d.base));
      setOrigUrl(d.base && d.base.clean && d.base.clean.path ? await baseImageUrl(d.base, { original: true }) : null);
      try { setCleanOfferOff(!!localStorage.getItem(`crewly_clean_offer_off:${id}`)); } catch { /* private mode */ }
      if (d.customer_id) {
        if (!cloud) setClient(localList("customers").find((c) => c.id === d.customer_id) || null);
        else {
          const { data: c } = await supabase.from("customers").select("id, name, address, phone").eq("id", d.customer_id).maybeSingle();
          setClient(c || null);
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, id]);

  // fit the picture to the screen
  const fit = useCallback(() => {
    if (!design || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    const s = Math.min(r.width / design.base.w, r.height / design.base.h);
    setView({ s, tx: (r.width - design.base.w * s) / 2, ty: (r.height - design.base.h * s) / 2 });
  }, [design]);
  useEffect(() => { fit(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [design && design.id]);

  // ---------- autosave ----------
  useEffect(() => {
    if (!design || !canWrite) return;
    if (firstSave.current) { firstSave.current = false; return; }
    setSaveState("saving");
    const t = setTimeout(async () => {
      const err = await saveDesign(account, design.id, { name: design.name, data: design.data });
      setSaveState(err ? "error" : "saved");
      if (err) setMsg(err);
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design && design.data, design && design.name]);

  const change = (fn, remember = true) => {
    setDesign((d) => {
      if (remember) history.current = [...history.current.slice(-49), d.data];
      return { ...d, data: resolve(fn(d.data)) };
    });
  };
  const undo = () => {
    const prev = history.current.pop();
    if (prev) { setDesign((d) => ({ ...d, data: prev })); setSelected(null); }
  };

  // ---------- coordinates ----------
  const toWorld = (clientX, clientY) => {
    const r = stage.current.getBoundingClientRect();
    const v = viewRef.current;
    return [(clientX - r.left - v.tx) / v.s, (clientY - r.top - v.ty) / v.s];
  };
  const zoomAt = (factor, cx, cy) => {
    setView((v) => {
      const s = clamp(v.s * factor, 0.05, 12);
      const wx = (cx - v.tx) / v.s;
      const wy = (cy - v.ty) / v.s;
      return { s, tx: cx - wx * s, ty: cy - wy * s };
    });
  };
  const zoomCenter = (factor) => {
    const r = stage.current.getBoundingClientRect();
    zoomAt(factor, r.width / 2, r.height / 2);
  };

  // ---------- placing ----------
  // what a tap at (wx, wy) would join in the current tool (null = nothing nearby)
  function snapAt(wx, wy) {
    const s = viewRef.current.s;
    if (mode === "pipe") return hitTest(design.data, wx, wy, TAP / s, SNAP / s, { bias: POINT_BIAS / s });
    if (HEAD_TYPES[mode]) return hitTest(design.data, wx, wy, 0, SNAP / s, { kinds: ["pipe"] });
    return null;
  }

  function place(wx, wy) {
    const base = design.base;
    if (wx < 0 || wy < 0 || wx > base.w || wy > base.h) return;
    const zone = zoneId || (design.data.zones[0] && design.data.zones[0].id) || null;
    if (HEAD_TYPES[mode]) {
      // tapped on (or right by) a main line or lateral: the head goes on the line, joined to it
      const on = snapAt(wx, wy);
      const line = on && design.data.pipes.find((p) => p.id === on.id);
      const h = { id: uid(), type: mode, x: on ? on.x : wx, y: on ? on.y : wy, r: defaultRadius(mode, base), arc: mode === "drip" ? 360 : 180, rot: 0,
        zone: line && line.kind !== "main" && line.zone ? line.zone : zone, ...(on ? { on: { id: on.id, t: on.t } } : {}) };
      change((d) => ({ ...d, heads: [...d.heads, h] })); // added; tap it to change it (so heads go in tap, tap, tap)
      askEq(mode, h.id); // "Which head?" waits at the bottom (covers every head placed until answered)
    } else if (PART_TYPES[mode]) {
      const p = { id: uid(), type: mode, x: wx, y: wy, zone: mode === "valve" ? zone : null, ...(mode === "valvebox" ? { valves: 1 } : {}) };
      change((d) => ({ ...d, parts: [...d.parts, p] }));
      if (mode !== "water") askEq(mode, p.id);
    } else if (mode === "outline") {
      // tap around it; a tap on the first point (3+ points) closes it. A fence is a line: tap along it, then Done.
      const pts = dryDraft || [];
      const s = viewRef.current.s;
      if (!isFence && pts.length >= 3 && Math.hypot(pts[0][0] - wx, pts[0][1] - wy) <= TAP / s) return finishDry();
      setDryDraft([...pts, [wx, wy]]);
    } else if (mode === "pipe") {
      // snaps onto a head, part, main line or lateral nearby, and remembers it so the ends stay joined
      const hit = snapAt(wx, wy);
      setDraft((pts) => [...(pts || []), hit ? [hit.x, hit.y] : [wx, wy]]);
      setDraftSnaps((l) => [...l, hit]);
    }
  }

  // an outline: saved as the kind picked in the chips (tap it with Move to change it)
  function finishDry() {
    const pts = dryDraft || [];
    setDryDraft(mode === "outline" ? [] : null);
    const list = listOfKind(outlineKind);
    if (pts.length < (list === "fences" ? 2 : 3)) return;
    const a = list === "fences" ? { id: uid(), label: "Fence", property: true, pts }
      : list === "beds" ? { id: uid(), label: "Garden bed", name: "", pts }
      : list === "lawn" ? { id: uid(), label: "Lawn", pts } : list === "property" ? { id: uid(), label: "Property line", pts } : { id: uid(), label: outlineKind, pts };
    change((d) => ({ ...d, [list]: [...(d[list] || []), a] }));
  }
  // change what an outline is (Driveway → House, Lawn → Garden bed …): moves it to the right list
  function changeKind(key) {
    if (!sel || !selected) return;
    const from = LIST[selected.kind];
    const to = listOfKind(key);
    const pts = sel.pts;
    const item = to === "fences" ? { id: sel.id, label: "Fence", property: true, pts } : to === "beds" ? { id: sel.id, label: "Garden bed", name: sel.name || "", pts }
      : to === "lawn" ? { id: sel.id, label: "Lawn", pts } : to === "property" ? { id: sel.id, label: "Property line", pts } : { id: sel.id, label: key, pts };
    change((d) => ({ ...d, [from]: (d[from] || []).filter((x) => x.id !== sel.id), [to]: [...(from === to ? (d[to] || []).filter((x) => x.id !== sel.id) : d[to] || []), item] }));
    setSelected({ kind: SEL[to], id: sel.id });
  }

  // switching tools keeps a half-drawn pipe (2+ points) instead of throwing it away
  function pickTool(key) {
    if (draft && draft.length >= 2) finishPipe();
    if (dryDraft && dryDraft.length >= (isFence ? 2 : 3)) finishDry();
    setDryDraft(key === "outline" ? [] : null);
    const pipe = key.startsWith("pipe:");
    if (pipe) setPipeKindNow(key.slice(5));
    setMode(pipe ? "pipe" : key);
    setDraft(pipe ? [] : null);
    setSelected(null); // a new tool: the last thing's settings get out of the way
    setDraftSnaps([]);
    setSnap(null);
  }

  function finishPipe() {
    if (draft && draft.length >= 2) {
      // main lines run from the water source to the valves, so they don't belong to a zone
      const from = toLink(draftSnaps[0]);
      const to = toLink(draftSnaps[draft.length - 1]);
      // a lateral that starts on a zoned lateral takes its zone
      const parent = from && from.kind === "pipe" ? design.data.pipes.find((x) => x.id === from.id) : null;
      const zone = pipeKindNow === "main" ? null : parent && parent.kind !== "main" && parent.zone ? parent.zone : zoneId;
      const p = { id: uid(), kind: pipeKindNow, zone, pts: draft, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(pipeKindNow === "drip" ? DRIP_DEFAULTS : {}) };
      change((d) => ({ ...d, pipes: [...d.pipes, p] })); // drawn; tap it later to change it
      askEq(p.kind === "drip" ? "dripline" : "pipe", p.id);
    }
    setDraft(mode === "pipe" ? [] : null);
    setDraftSnaps([]);
    setSnap(null);
  }

  // ---------- pointer gestures: tap to place, drag to move, one finger pans, two fingers zoom ----------
  function onPointerDown(e) {
    if (!design) return;
    // buttons floating over the picture (zoom, undo, parts list, pipe Done) handle their own taps
    if (e.target.closest && e.target.closest("button, .dz-overlay-ui")) return;
    stage.current.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = stage.current.getBoundingClientRect();
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        type: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, v0: { ...viewRef.current },
        mid0: [(a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top],
      };
      return;
    }
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    const s = viewRef.current.s;
    // a point of the selected pipe: drag it to reshape the pipe (joined ends follow what they're joined to)
    const selPipe = selected && selected.kind === "pipe" && canWrite && mode !== "pipe" ? design.data.pipes.find((p) => p.id === selected.id) : null;
    // a point of the selected dry area: drag to reshape it
    const selDry = selected && LIST[selected.kind] && canWrite && mode !== "outline"
      ? (design.data[LIST[selected.kind]] || []).find((a) => a.id === selected.id) : null;
    if (selDry) {
      let i = -1;
      selDry.pts.forEach((q, j) => { const d = Math.hypot(q[0] - wx, q[1] - wy); if (d <= TAP / s && (i < 0 || d < Math.hypot(selDry.pts[i][0] - wx, selDry.pts[i][1] - wy))) i = j; });
      if (i >= 0) {
        history.current = [...history.current.slice(-49), design.data];
        gesture.current = { type: "vertex", list: selected.kind, id: selDry.id, i, moved: false, sx: e.clientX, sy: e.clientY };
        return;
      }
    }
    if (selPipe) {
      // the nearest movable point within reach (ends joined to something stay put)
      let i = -1;
      selPipe.pts.forEach((q, j) => {
        if ((j === 0 && selPipe.from) || (j === selPipe.pts.length - 1 && selPipe.to)) return;
        const d = Math.hypot(q[0] - wx, q[1] - wy);
        if (d <= TAP / s && (i < 0 || d < Math.hypot(selPipe.pts[i][0] - wx, selPipe.pts[i][1] - wy))) i = j;
      });
      if (i >= 0) {
        history.current = [...history.current.slice(-49), design.data];
        gesture.current = { type: "vertex", id: selPipe.id, i, moved: false, sx: e.clientX, sy: e.clientY };
        return;
      }
    }
    // a head or part under the finger (finger-sized, whatever the zoom): tap to edit it, drag to move it.
    // With the pipe tool a tap on one joins the pipe to it instead.
    const nearest = mode === "pipe" || mode === "outline" ? null : hitTest(design.data, wx, wy, TAP / s, PIPE_TAP / s, { bias: POINT_BIAS / s, kinds: HEAD_TYPES[mode] ? ["head", "part"] : ["head", "part", "pipe"] });
    const thing = nearest && nearest.kind !== "pipe" ? nearest : null;
    if (thing) {
      const target = { kind: thing.kind, id: thing.id };
      if (canWrite) {
        const item = (thing.kind === "head" ? design.data.heads : design.data.parts).find((x) => x.id === thing.id);
        history.current = [...history.current.slice(-49), design.data];
        gesture.current = { type: "drag", target, start: [wx, wy], orig: [item.x, item.y], moved: false, sx: e.clientX, sy: e.clientY };
      } else gesture.current = { type: "tap", target, sx: e.clientX, sy: e.clientY, v0: { ...viewRef.current }, moved: false };
      return;
    }
    // a pipe: tap to edit it, except with a head tool (the head goes on the line) or the pipe tool (joins it)
    // nothing else there: a dry area under the finger (Move tool) can be tapped to edit it
    const inArea = (key) => (!nearest && mode === "move" ? [...(design.data[key] || [])].reverse().find((a) => a.pts && a.pts.length >= 3 && pointInPoly(wx, wy, a.pts)) : null);
    // fences first (a thin line), then dry areas, garden beds, lawn (dry areas and beds sit on top of the lawn)
    const fenceHit = !nearest && mode === "move" ? [...(design.data.fences || [])].reverse().find((f) => f.pts && f.pts.length >= 2 && distToLine(f.pts, wx, wy) <= PIPE_TAP / s) : null;
    // the property line: only its edge (it goes around everything)
    const propHit = !fenceHit && !nearest && mode === "move" ? [...(design.data.property || [])].reverse().find((a) => a.pts && a.pts.length >= 3 && distToLine([...a.pts, a.pts[0]], wx, wy) <= PIPE_TAP / s) : null;
    const dryHit = !fenceHit && !propHit && inArea("dry");
    const bedHit = !fenceHit && !dryHit && inArea("beds");
    const lawnHit = !fenceHit && !dryHit && !bedHit && inArea("lawn");
    const area = fenceHit ? { kind: "fence", id: fenceHit.id } : propHit ? { kind: "property", id: propHit.id } : dryHit ? { kind: "dry", id: dryHit.id } : bedHit ? { kind: "bed", id: bedHit.id } : lawnHit ? { kind: "lawn", id: lawnHit.id } : null;
    const target = nearest && nearest.kind === "pipe" ? { kind: "pipe", id: nearest.id } : area;
    if (canWrite && (mode === "pipe" || HEAD_TYPES[mode])) setSnap(snapAt(wx, wy));
    gesture.current = { type: "tap", target, sx: e.clientX, sy: e.clientY, v0: { ...viewRef.current }, moved: false };
  }

  function onPointerMove(e) {
    // mouse hovering (no button down): show what a click would join
    if (!pointers.current.has(e.pointerId)) {
      if (e.pointerType === "mouse" && design && canWrite && (mode === "pipe" || HEAD_TYPES[mode]) && stage.current) {
        const [wx, wy] = toWorld(e.clientX, e.clientY);
        const h = snapAt(wx, wy);
        setSnap((o) => (o && h && o.id === h.id && Math.abs(o.x - h.x) < 0.5 && Math.abs(o.y - h.y) < 0.5) || (!o && !h) ? o : h);
      }
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    const r = stage.current.getBoundingClientRect();
    if (g.type === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = [(a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top];
      const s = clamp(g.v0.s * (d / g.d0), 0.05, 12);
      const wx = (g.mid0[0] - g.v0.tx) / g.v0.s;
      const wy = (g.mid0[1] - g.v0.ty) / g.v0.s;
      setView({ s, tx: mid[0] - wx * s, ty: mid[1] - wy * s });
      return;
    }
    if (g.type === "drag") {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) <= 6) return; // still a tap
      g.moved = true;
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const nx = clamp(g.orig[0] + wx - g.start[0], 0, design.base.w);
      const ny = clamp(g.orig[1] + wy - g.start[1], 0, design.base.h);
      const s = viewRef.current.s;
      setDesign((dd) => {
        let data = dd.data;
        if (g.target.kind === "head") {
          data = { ...data, heads: data.heads.map((h) => {
            if (h.id !== g.target.id) return h;
            // a head on a line slides along it, and comes off if pulled well away
            const line = h.on && data.pipes.find((p) => p.id === h.on.id);
            if (line) {
              const q = project(line.pts, nx, ny);
              if (q && q.d <= PULL_OFF / s) return { ...h, x: q.x, y: q.y, on: { id: line.id, t: q.t } };
              const { on, ...rest } = h; // eslint-disable-line no-unused-vars
              return { ...rest, x: nx, y: ny };
            }
            return { ...h, x: nx, y: ny };
          }) };
        } else {
          data = { ...data, parts: data.parts.map((x) => (x.id === g.target.id ? { ...x, x: nx, y: ny } : x)) };
        }
        return { ...dd, data: resolve(data) };
      });
      return;
    }
    if (g.type === "vertex") {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) <= 4) return;
      g.moved = true;
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const x = clamp(wx, 0, design.base.w);
      const y = clamp(wy, 0, design.base.h);
      const key = LIST[g.list] || "pipes";
      setDesign((dd) => ({ ...dd, data: resolve({ ...dd.data, [key]: (dd.data[key] || []).map((p) => (p.id === g.id ? { ...p, pts: p.pts.map((q, j) => (j === g.i ? [x, y] : q)) } : p)) }) }));
      return;
    }
    if (g.type === "tap") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
      if (g.moved) setView({ s: g.v0.s, tx: g.v0.tx + dx, ty: g.v0.ty + dy });
    }
  }

  function onPointerUp(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") {
      if (pointers.current.size === 0) gesture.current = null;
      else gesture.current = { type: "idle" };
      return;
    }
    if (g.type === "vertex" && !g.moved) history.current.pop();
    if (g.type === "drag" && !g.moved) { history.current.pop(); setSelected(g.target); } // a tap on it: edit it
    if (g.type === "drag" && g.moved) {
      // moved: no panel (tap it to change it)
      // a head dropped right on a line (and not already on one) joins it
      if (g.target.kind === "head") {
        setDesign((dd) => {
          const h = dd.data.heads.find((x) => x.id === g.target.id);
          // only a loose head: one that's already the end of a pipe stays as it is
          if (!h || h.on || dd.data.pipes.some((q) => (q.from && q.from.id === h.id) || (q.to && q.to.id === h.id))) return dd;
          const on = hitTest(dd.data, h.x, h.y, 0, SNAP / viewRef.current.s, { kinds: ["pipe"] });
          if (!on) return dd;
          return { ...dd, data: resolve({ ...dd.data, heads: dd.data.heads.map((x) => (x.id === h.id ? { ...x, x: on.x, y: on.y, on: { id: on.id, t: on.t } } : x)) }) };
        });
      }
    }
    if (e.pointerType !== "mouse") setSnap(null);
    if (g.type === "tap" && !g.moved) {
      if (g.target) setSelected(g.target);
      else {
        const [wx, wy] = toWorld(e.clientX, e.clientY);
        const onLine = HEAD_TYPES[mode] && snapAt(wx, wy); // a head tool on a line puts a head on it: not an empty tap
        if (selected && !onLine) setSelected(null); // a tap on empty picture closes the open panel
        else if (mode === "move" || !canWrite) setSelected(null);
        else { setSelected(null); place(wx, wy); }
      }
    }
    gesture.current = null;
  }

  function onWheel(e) {
    if (e.target.closest && e.target.closest(".dz-overlay-ui")) return; // scrolling the edit panel, not zooming
    const r = stage.current.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
  }
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const stop = (e) => { if (!(e.target.closest && e.target.closest(".dz-overlay-ui"))) e.preventDefault(); };
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  }, [design]);

  // the panel opened over what was tapped (it's docked over the picture): slide the picture so the item, and a head's
  // whole spray if it fits, sits in the part of the picture the panel doesn't cover (beside it on a computer, above it
  // on a phone)
  useEffect(() => {
    if (!selected || !design || !stage.current) return;
    const t = setTimeout(() => {
      const panel = stage.current && stage.current.querySelector(".dz-props");
      if (!panel) return;
      const item = selected.kind === "head" ? design.data.heads.find((x) => x.id === selected.id)
        : selected.kind === "part" ? design.data.parts.find((x) => x.id === selected.id) : null;
      const pipe = selected.kind === "pipe" ? design.data.pipes.find((x) => x.id === selected.id) : null;
      const pt = item ? [item.x, item.y] : pipe && pipe.pts.length ? pipe.pts[Math.floor(pipe.pts.length / 2)] : null;
      if (!pt) return;
      const sr = stage.current.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      const v = viewRef.current;
      const side = pr.width < sr.width * 0.6 && pr.height > sr.height * 0.35; // docked down the left side
      const zoomCol = stage.current.querySelector(".dz-zoom");
      const zr = zoomCol ? zoomCol.getBoundingClientRect() : null;
      const free = {
        left: side ? pr.right + 12 : sr.left + 12,
        right: (zr && zr.left > sr.left + sr.width / 2 ? zr.left : sr.right) - 12,
        top: sr.top + 56,
        bottom: side ? sr.bottom - 12 : pr.top - 12,
      };
      if (free.right - free.left < 60 || free.bottom - free.top < 60) return;
      const r = item && item.r && selected.kind === "head" ? item.r * v.s : 14;
      const sx = sr.left + v.tx + pt[0] * v.s, sy = sr.top + v.ty + pt[1] * v.s;
      // move as little as needed to get the spray inside; if it's bigger than the free part, centre the head there
      const fit = (c, lo, hi) => (hi - lo < 2 * r ? (lo + hi) / 2 - c : c - r < lo ? lo + r - c : c + r > hi ? hi - r - c : 0);
      const dx = fit(sx, free.left, free.right), dy = fit(sy, free.top, free.bottom);
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      setView((cur) => ({ ...cur, tx: cur.tx + dx, ty: cur.ty + dy }));
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected && selected.id, panelMin]);

  // letting go of a slider: the panel comes back
  useEffect(() => {
    if (!peek) return;
    const end = () => setPeek(null);
    window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    return () => { window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); };
  }, [peek]);

  // Escape closes the edit panel (on a computer)
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape" && !document.querySelector(".dash-overlay")) setSelected(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  // ---------- selected item ----------
  const sel = useMemo(() => {
    if (!design || !selected) return null;
    const list = selected.kind === "head" ? design.data.heads : selected.kind === "part" ? design.data.parts : LIST[selected.kind] ? design.data[LIST[selected.kind]] || [] : design.data.pipes;
    return list.find((x) => x.id === selected.id) || null;
  }, [design, selected]);
  const listKey = selected ? (selected.kind === "head" ? "heads" : selected.kind === "part" ? "parts" : LIST[selected.kind] || "pipes") : null;
  const patchSel = (patch, remember = true) =>
    change((d) => ({ ...d, [listKey]: (d[listKey] || []).map((x) => (x.id === selected.id ? { ...x, ...patch } : x)) }), remember);
  const deleteSel = () => { change((d) => ({ ...d, [listKey]: (d[listKey] || []).filter((x) => x.id !== selected.id) })); setSelected(null); };

  // heads that spray a dry area (overspray check), and jumping to one from the list
  const warns = useMemo(() => (design ? overspray(design.data, design.base) : []), [design && design.data, design && design.base]); // eslint-disable-line react-hooks/exhaustive-deps
  const warnSet = useMemo(() => new Set(warns.map((w) => w.head)), [warns]);
  const nums = useMemo(() => (design ? headNumbers(design.data) : new Map()), [design && design.data]); // eslint-disable-line react-hooks/exhaustive-deps
  function jumpToHead(id) {
    const h = design.data.heads.find((x) => x.id === id);
    if (!h || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    setView((v) => ({ ...v, tx: r.width / 2 - h.x * v.s, ty: r.height * 0.3 - h.y * v.s }));
    setSelected({ kind: "head", id });
    stage.current.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  const bedWater = useMemo(() => (design ? bedWatering(design.data) : {}), [design && design.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const bedDripInfo = useMemo(() => (design ? bedDrip(design.data, design.base) : {}), [design && design.data, design && design.base]); // eslint-disable-line react-hooks/exhaustive-deps
  // drip: a zone mixing drip with sprays/rotors, and garden bed areas too far from the drip line
  const dripWarns = useMemo(() => (design ? [...dripWarnings(design.data, design.base), ...dripGapWarnings(design.data, design.base)] : []), [design && design.data, design && design.base]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = useMemo(() => (design ? lawnCoverage(design.data, design.base) : null), [design && design.data, design && design.base]); // eslint-disable-line react-hooks/exhaustive-deps
  function jumpToSpot(sp) {
    if (!stage.current) return;
    const r = stage.current.getBoundingClientRect();
    setSelected(null);
    setView((v) => ({ ...v, tx: r.width / 2 - sp.x * v.s, ty: r.height * 0.4 - sp.y * v.s }));
    setSpot(sp);
    stage.current.scrollIntoView({ block: "center", behavior: "smooth" }); // the list is below the picture
  }
  useEffect(() => { if (!spot || tour) return; const t = setTimeout(() => setSpot(null), 3500); return () => clearTimeout(t); }, [spot, tour]);
  // "Show me": zoom to a dry spot so it fills about half the picture
  function showSpot(sp) {
    if (!stage.current || !sp) return;
    const r = stage.current.getBoundingClientRect();
    const xs = sp.pts.map((q) => q[0]), ys = sp.pts.map((q) => q[1]);
    const sw = Math.max(20, Math.max(...xs) - Math.min(...xs)), sh = Math.max(20, Math.max(...ys) - Math.min(...ys));
    setSelected(null);
    setView((v) => {
      const s2 = Math.min(Math.max(v.s, Math.min((r.width * 0.5) / sw, (r.height * 0.45) / sh)), v.s * 3);
      return { ...v, s: s2, tx: r.width / 2 - sp.x * s2, ty: r.height * 0.42 - sp.y * s2 };
    });
    setSpot(sp);
  }
  function startTour() {
    if (!cover || !cover.spots.length) return;
    setFix(null);
    setTour({ i: 0 });
    showSpot(cover.spots[0]);
    stage.current && stage.current.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function tourGo(d) {
    if (!tour || !cover) return;
    const i = Math.max(0, Math.min(cover.spots.length - 1, tour.i + d));
    setTour({ i }); showSpot(cover.spots[i]);
  }
  function endTour() { setTour(null); setSpot(null); }
  // "Adjust": work out the changes, preview them
  function startFix() {
    setTour(null); setSpot(null); setBusy("fixing");
    setTimeout(() => {
      try { setFix(planDryFix(design.data, design.base) || { changes: [], adds: [], unfixed: [], before: cover ? cover.pct : 100, after: cover ? cover.pct : 100 }); }
      catch { setFix({ error: true }); }
      setBusy("");
      stage.current && stage.current.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 30);
  }
  function applyFix() {
    if (!fix || !fix.newData) return;
    const before = design.data;
    change(() => fix.newData);
    setFixUndo({ data: before });
    setFix(null);
  }
  function undoFix() { if (!fixUndo) return; change(() => fixUndo.data); setFixUndo(null); }
  useEffect(() => { if (!fixUndo) return; const t = setTimeout(() => setFixUndo(null), 20000); return () => clearTimeout(t); }, [fixUndo]);

  // ---------- Find driveway & lawn: the AI outlines them, you check them, then Keep ----------
  async function findAreas() {
    if (!design || (find && find.busy)) return;
    setFind({ busy: true });
    setSelected(null);
    try {
      const { plain } = await aiImages();
      let provider = "";
      try { provider = localStorage.getItem("design_ai_provider") || ""; } catch { /* private mode */ }
      const { data, error } = await supabase.functions.invoke("design-render", { body: { action: "find_areas", design_id: design.id, plain, ...(provider ? { provider } : {}) } });
      if (error) {
        let m = "";
        try { const j = await error.context.json(); m = (j && j.error) || ""; } catch { /* not json */ }
        setFind({ error: `Couldn't find the areas${m ? `: ${m}` : ". The AI couldn't be reached."} Your design is unchanged.` });
        return;
      }
      const found = parseAreas(data && data.text, design.base);
      if (!found.dry.length && !found.lawn.length && !found.beds.length && !found.fences.length) { setFind({ error: "The AI didn't find a driveway or lawn it was sure about. Draw them with the Outline tool. Your design is unchanged." }); return; }
      setFind({ ...found, model: data.model });
    } catch {
      setFind({ error: "Couldn't find the areas. The AI couldn't be reached. Your design is unchanged." });
    }
  }
  function keepFound(replace) {
    const f = find;
    change((d) => {
      const merge = (key) => [...(replace ? [] : d[key] || []), ...(f[key] || [])];
      return { ...d, dry: merge("dry"), lawn: merge("lawn"), beds: merge("beds"), fences: merge("fences") };
    });
    setFind(null);
    setMsg("");
  }
  const dropFound = (kind, id) => setFind((f) => {
    const next = { ...f, [kind]: f[kind].filter((a) => a.id !== id) };
    return next.dry.length || next.lawn.length || (next.beds || []).length || (next.fences || []).length ? next : null;
  });
  const duplicateSel = () => {
    const { on, ...rest } = sel; // eslint-disable-line no-unused-vars
    const copy = { ...rest, id: uid(), x: (sel.x || 0) + 30, y: (sel.y || 0) + 30 }; // the copy isn't joined to anything
    change((d) => ({ ...d, [listKey]: [...d[listKey], copy] }));
    setSelected({ kind: selected.kind, id: copy.id });
  };

  // ---------- zones ----------
  // ---------- clean base picture ----------
  async function setBase(nb) {
    setDesign((d) => ({ ...d, base: nb }));
    const err = await saveDesign(account, design.id, { base: nb });
    if (err) setMsg(`Couldn't save: ${err}`);
    setImgUrl(await baseImageUrl(nb));
    setOrigUrl(nb.clean && nb.clean.path ? await baseImageUrl(nb, { original: true }) : null);
  }
  async function makeClean(look) {
    const prev = clean && clean.made;
    setClean((c) => ({ ...(c || {}), step: "making", look, error: "" }));
    try {
      if (prev) await dropCleanBase(prev.path);
      let provider = "";
      try { provider = localStorage.getItem("design_ai_provider") || ""; } catch { /* private mode */ }
      const made = await makeCleanBase({ account, design, look, provider });
      setClean({ step: "preview", look, made, error: "" });
    } catch (e) {
      setClean({ step: "pick", look, error: e.message || "Couldn't make the clean picture." });
    }
  }
  async function useCleanPic() {
    const made = clean && clean.made;
    if (!made) return;
    const old = design.base.clean && design.base.clean.path;
    const { url, ...keep } = made; // eslint-disable-line no-unused-vars
    await setBase({ ...design.base, clean: keep, useClean: true });
    if (old && old !== made.path) await dropCleanBase(old);
    setCleanMix(1);
    setClean(null);
    if (outlinesOf(design.data).length) setOutlineFlash(true); // so you can see they match
  }
  async function cancelClean() {
    if (clean && clean.made) await dropCleanBase(clean.made.path);
    setClean(null);
  }
  const drawOnClean = (on) => setBase({ ...design.base, useClean: on });
  async function removeClean() {
    const old = design.base.clean && design.base.clean.path;
    await setBase({ ...design.base, clean: null, useClean: false });
    if (old) await dropCleanBase(old);
    setClean(null);
  }
  function offCleanOffer() {
    setCleanOfferOff(true);
    try { localStorage.setItem(`crewly_clean_offer_off:${design.id}`, "1"); } catch { /* private mode */ }
  }

  function addZone() {
    const n = design.data.zones.length;
    const z = { id: uid(), name: `Zone ${n + 1}`, color: ZONE_COLORS[n % ZONE_COLORS.length] };
    change((d) => ({ ...d, zones: [...d.zones, z] }));
    setZoneId(z.id);
  }

  // ---------- export ----------
  async function exportPng() {
    const base = design.base;
    const counts = countDesign(design.data, base);
    const k = Math.max(base.w, base.h) / 700;
    const svg = renderToStaticMarkup(<DesignSvg data={design.data} base={base} k={k} />);
    const footer = Math.round(base.h * 0.16);
    const canvas = document.createElement("canvas");
    canvas.width = base.w;
    canvas.height = base.h + footer;
    const ctx = canvas.getContext("2d");
    const load = (src, cors) => new Promise((res, rej) => { const im = new Image(); if (cors) im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = rej; im.src = src; });
    const photo = await load(imgUrl, !imgUrl.startsWith("data:"));
    ctx.drawImage(photo, 0, 0, base.w, base.h);
    const over = await load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg), false);
    ctx.drawImage(over, 0, 0, base.w, base.h);
    // footer: who, where, what
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(0, base.h, base.w, footer);
    const fs = Math.round(footer / 5.2);
    ctx.fillStyle = "#fff";
    ctx.font = `800 ${fs}px system-ui, sans-serif`;
    ctx.fillText(`${design.name}${client ? ` · ${client.name}` : ""}`, fs * 0.8, base.h + fs * 1.5);
    ctx.font = `500 ${Math.round(fs * 0.8)}px system-ui, sans-serif`;
    ctx.fillStyle = "#cbd5e1";
    const bits = [
      counts.byType.spray && `${counts.byType.spray} spray`, counts.byType.rotor && `${counts.byType.rotor} rotor`,
      counts.byType.drip && `${counts.byType.drip} drip`, counts.valvesTotal && `${counts.valvesTotal} valves`,
      `${design.data.zones.length} zone${design.data.zones.length === 1 ? "" : "s"}`, counts.mainFt && `~${counts.mainFt} ft main`, counts.lateralFt && `~${counts.lateralFt} ft lateral`,
    ].filter(Boolean).join(" · ");
    ctx.fillText(bits, fs * 0.8, base.h + fs * 2.9);
    ctx.fillText(`${(client && client.address) || ""}  ${new Date().toLocaleDateString()}`.trim(), fs * 0.8, base.h + fs * 4.2);
    // zone legend on the right
    let x = base.w - fs * 0.8;
    ctx.textAlign = "right";
    ctx.font = `700 ${Math.round(fs * 0.75)}px system-ui, sans-serif`;
    for (const z of [...design.data.zones].reverse()) {
      ctx.fillStyle = "#fff";
      ctx.fillText(z.name, x, base.h + fs * 1.5);
      const w = ctx.measureText(z.name).width;
      ctx.fillStyle = z.color;
      ctx.fillRect(x - w - fs * 0.9, base.h + fs * 0.9, fs * 0.6, fs * 0.6);
      x -= w + fs * 1.6;
    }
    return new Promise((res) => canvas.toBlob(res, "image/png"));
  }

  // for the AI render: the aerial photo alone, and with the drawing on it (JPEG, at most 1280 px)
  async function aiImages(opts) {
    const base = design.base;
    const scale = Math.min(1, 1280 / Math.max(base.w, base.h));
    const W = Math.round(base.w * scale);
    const H = Math.round(base.h * scale);
    const load = (src, cors) => new Promise((res, rej) => { const im = new Image(); if (cors) im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = rej; im.src = src; });
    const photo = await load(imgUrl, !imgUrl.startsWith("data:"));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(photo, 0, 0, W, H);
    const plain = canvas.toDataURL("image/jpeg", 0.88);
    // the guide: the plan, dry areas in dashed red and a numbered yellow dot at every head (the AI is told not to draw them)
    const svg = renderToStaticMarkup(<DesignSvg data={design.data} base={base} k={Math.max(base.w, base.h) / 700} />);
    const over = await load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg), false);
    ctx.drawImage(over, 0, 0, W, H);
    const rect = { ox: 0, oy: 0, dw: W, dh: H };
    drawLawn(ctx, design.data, rect, base, { color: "#22c55e", labels: false, k: W / 700 });
    drawBeds(ctx, design.data, rect, base, { color: "#b45309", labels: false, k: W / 700 });
    drawFences(ctx, design.data, rect, base, { k: W / 700 });
    drawDry(ctx, design.data, rect, base, { color: "#ef4444", labels: false, k: W / 700 });
    drawHeadNumbers(ctx, design.data, rect, base);
    const drawn = canvas.toDataURL("image/jpeg", 0.88);
    return { plain, drawn, ...(opts && opts.mask ? { mask: editMaskPng(design.data, base, W, H) } : {}) };
  }

  async function saveImage() {
    setBusy("image");
    try {
      const blob = await exportPng();
      const name = `${(design.name || "design").replace(/[^\w-]+/g, "-")}.png`;
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: design.name }).catch(() => {});
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
    } catch {
      setMsg("Couldn't make the image. Try again in a moment.");
    }
    setBusy("");
  }

  async function printPdf() {
    setBusy("pdf");
    try {
      const blob = await exportPng();
      setPrintUrl(URL.createObjectURL(blob));
      setTimeout(() => { window.print(); setBusy(""); }, 400);
    } catch {
      setMsg("Couldn't make the PDF. Try again in a moment.");
      setBusy("");
    }
  }

  // opened from the Design Studio list (?from=list): back and delete return there instead of the client
  const [fromList, setFromList] = useState(false);
  useEffect(() => { setFromList(new URLSearchParams(window.location.search).get("from") === "list"); }, []);
  const backHref = fromList ? "/designs" : design && design.customer_id ? `/customers/${design.customer_id}` : "/customers";

  const removeDesign = () => setSheet("delete");

  if (!account || (!design && !missing)) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!design) return <div className="page"><p className="auth-msg">{missing}</p><Link href="/customers" className="link">Back to clients</Link></div>;
  // landscaping, fence & deck and Christmas lights designs open in the drawing studio
  if (studioOf(design) !== "sprinkler") return <PhotoStudio account={account} initial={design} client={client} backHref={backHref} fromList={fromList} canWrite={canWrite} />;

  const counts = countDesign(design.data, design.base);
  const k = 1 / view.s;
  // see-through: remembered per design (design.data.view), not part of the undo list
  const vopts = design.data.view || {};
  const photoFade = [1, 0.5, 0.15].includes(vopts.photo) ? vopts.photo : 1;
  const gridOn = !!vopts.grid;
  const setV = (patch) => change((d) => ({ ...d, view: { ...(d.view || {}), ...patch } }), false);
  const cyclePhoto = () => setV({ photo: photoFade === 1 ? 0.5 : photoFade === 0.5 ? 0.15 : 1 });
  const toggleGrid = () => setV({ grid: !gridOn });
  // "Joined to the main line" etc. for the selected pipe or head
  const nameOf = (l) => {
    if (!l) return "";
    if (l.kind === "pipe") { const p = design.data.pipes.find((x) => x.id === l.id); return p && p.kind === "main" ? "the main line" : "a lateral"; }
    if (l.kind === "head") { const h = design.data.heads.find((x) => x.id === l.id); return h ? `a ${HEAD_TYPES[h.type].label.toLowerCase()}` : "a head"; }
    const p = design.data.parts.find((x) => x.id === l.id); return p ? `the ${PART_TYPES[p.type].label.toLowerCase()}` : "a part";
  };
  const joinNote = !sel ? "" : selected.kind === "head" && sel.on ? `On ${nameOf({ kind: "pipe", id: sel.on.id })}. Drag it along the line, or pull it away to take it off.`
    : selected.kind === "pipe" && (sel.from || sel.to) ? [sel.from && `Starts at ${nameOf(sel.from)}`, sel.to && `ends at ${nameOf(sel.to)}`].filter(Boolean).join(", ").replace(/^ends/, "Ends") + ". Drag the white dots to reshape it."
    : selected.kind === "pipe" ? "Drag the white dots to reshape it." : "";
  const ft = (px) => { const v = pxToFt(px, design.base); return v == null ? null : Math.round(v); };
  const zoneColor = (zid) => (design.data.zones.find((z) => z.id === zid) || {}).color || "#94a3b8";
  const curZone = design.data.zones.find((z) => z.id === zoneId);

  return (
    <div className="page dz-page">
      <header className="page-top dz-top">
        <Link href={backHref} className="icon-plain" aria-label={fromList ? "Back to Design Studio" : "Back to client"}><ArrowLeft size={22} /></Link>
        <input className="dz-name grow" value={design.name} onChange={(e) => setDesign((d) => ({ ...d, name: e.target.value }))} disabled={!canWrite} aria-label="Design name" />
        <span className={`dz-save ${saveState}`}>{saveState === "saving" ? "Saving…" : saveState === "error" ? "Not saved" : "Saved"}</span>
      </header>
      {client && <p className="muted small dz-client">{client.name}{client.address ? ` · ${client.address}` : ""}</p>}
      {canWrite && <DesignTourOffer kind="editor" />}
      {cloud && canWrite && (
        <div className="dz-bigacts">
          <button className="dz-ai" data-tour="dz-ai" onClick={() => { setAiOpen(true); setAiMin(false); }} disabled={!imgUrl}><Sparkles size={17} /> AI render</button>
          {imgUrl && (
            <button className={`ghost-sm${usesClean(design.base) ? " on" : ""}`} onClick={() => setClean({ step: design.base.clean ? "manage" : "pick", look: (design.base.clean && design.base.clean.look) || "photo" })}
              title="Clean base picture" data-act="clean-base"><Wand2 size={16} /> {design.base.clean ? (usesClean(design.base) ? "Clean picture" : "Satellite photo") : "Clean picture"}</button>
          )}
          <button className="ghost-sm" data-tour="dz-share" onClick={() => setSheet("share")}><Share2 size={16} /> {design.share_token ? "Shared with client" : "Share with client"}</button>
          {design.client_opened_at && <span className="muted small dz-opened"><Eye size={14} /> Opened {new Date(design.client_opened_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</span>}
        </div>
      )}
      {msg && <p className="auth-msg">{msg}</p>}
      {cloud && canWrite && imgUrl && !design.base.clean && !cleanOfferOff && !(design.data.heads || []).length && !(design.data.pipes || []).length && design.base.source !== "photo" && (
        <div className="dz-clean-offer" data-act="clean-offer">
          <span><b>Satellite photo blurry?</b> Let the AI draw a clean, clear picture of the house to draw on. It lines up exactly.</span>
          <span className="dz-spot-nav">
            <button className="ghost-sm" onClick={offCleanOffer} data-act="clean-offer-x">No thanks</button>
            <button className="primary-sm" onClick={() => setClean({ step: "pick", look: "photo" })} data-act="clean-offer-go"><Wand2 size={14} /> Make a clean base picture</button>
          </span>
        </div>
      )}

      <div className={`dz-stage${outlineFlash ? " dz-outline-flash" : ""}`} data-tour="dz-stage" ref={stage} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp} onWheel={onWheel} data-mode={mode}>
        <div className="dz-world" style={{ width: design.base.w, height: design.base.h, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})` }}>
          {usesClean(design.base) && origUrl && cleanMix < 1 && (
            <img src={origUrl} alt="" draggable={false} width={design.base.w} height={design.base.h} crossOrigin="anonymous" className="dz-base-under" data-act="base-photo"
              style={photoFade < 1 ? { opacity: photoFade } : undefined} />
          )}
          {imgUrl ? <img src={imgUrl} alt="" draggable={false} width={design.base.w} height={design.base.h} crossOrigin={imgUrl.startsWith("data:") ? undefined : "anonymous"}
            className={usesClean(design.base) ? "dz-base-clean" : undefined} data-act={usesClean(design.base) ? "base-clean" : undefined}
            style={(photoFade < 1 || (usesClean(design.base) && cleanMix < 1)) ? { opacity: photoFade * (usesClean(design.base) ? cleanMix : 1) } : undefined} /> : <div className="dz-noimg" />}
          {gridOn && <DrawGrid base={design.base} k={k} />}
          <DesignSvg data={fix && fix.newData ? fix.newData : design.data} base={design.base} k={k} selected={selected} draft={draft} draftKind={pipeKindNow} draftSnaps={draftSnaps} snap={snap} interactive editing={canWrite}
            showDry dryDraft={dryDraft} warn={warnSet} preview={find && find.dry ? find : null} spot={spot}
            glow={fix && fix.newData ? new Set([...fix.changes.map((c) => c.id), ...fix.adds.map((a) => a.head.id)]) : null} />
        </div>
        <div className="dz-zoom dz-overlay-ui">
          <button onClick={() => zoomCenter(1.3)} aria-label="Zoom in"><Plus size={18} /></button>
          <button onClick={() => zoomCenter(1 / 1.3)} aria-label="Zoom out"><Minus size={18} /></button>
          <button onClick={fit} aria-label="Fit to screen"><Maximize size={16} /></button>
          {/* trees in the way: fade the photo (100 → 50 → 15%) and/or a grid. Only for drawing, not the render or exports */}
          <button onClick={cyclePhoto} aria-label={`Photo ${Math.round(photoFade * 100)}%: tap to fade it`} title="Fade the photo" data-tour="dz-seethrough" data-act="photo-fade"
            className={photoFade < 1 ? "on" : ""}><Contrast size={16} /><small>{Math.round(photoFade * 100)}%</small></button>
          <button onClick={toggleGrid} aria-label={gridOn ? "Hide the grid" : "Show a grid"} aria-pressed={gridOn} title="Grid" data-act="grid" className={gridOn ? "on" : ""}><Grid3x3 size={16} /></button>
        </div>
        {canWrite && (
          <div className="dz-actions dz-overlay-ui">
            <button onClick={undo} disabled={history.current.length === 0} aria-label="Undo"><Undo2 size={18} /></button>
            <button className="dz-counts-btn" data-tour="dz-parts" onClick={() => setSheet("counts")}><ListChecks size={17} /> {counts.heads} heads</button>
            <button className="dz-eq-btn" data-tour="dz-equipment" onClick={() => setSheet("equipment")} aria-label="Equipment"><Wrench size={17} /><span> Equipment</span></button>
          </div>
        )}
        {tour && cover && cover.spots[tour.i] && (() => {
          const sp = cover.spots[tour.i];
          return (
            <div className="dz-spot-card dz-overlay-ui" data-act="spot-card" role="status">
              <span><b>Dry spot {tour.i + 1} of {cover.spots.length}</b> · {sp.text}{sp.near && sp.near.length ? ` · nearest head${sp.near.length > 1 ? "s" : ""} ${sp.near.join(" and ")}` : ""}</span>
              <span className="dz-spot-nav">
                <button className="ghost-sm" onClick={() => tourGo(-1)} disabled={tour.i === 0} aria-label="Back" data-act="spot-prev"><ChevronLeft size={16} /></button>
                <button className="ghost-sm" onClick={() => tourGo(1)} disabled={tour.i >= cover.spots.length - 1} aria-label="Next" data-act="spot-next"><ChevronRight size={16} /></button>
                <button className="primary-sm" onClick={endTour} data-act="spot-done">Done</button>
              </span>
            </div>
          );
        })()}
        {fix && (
          <div className="dz-fix-card dz-overlay-ui" data-act="fix-card" role="dialog" aria-label="Adjust heads">
            {fix.error ? <p className="small">Couldn&rsquo;t work out the changes. Try again.</p> : (
              <>
                <b data-act="fix-pct">Lawn covered {fix.before}% &rarr; {fix.after}%</b>
                {fix.changes.length + fix.adds.length === 0 && !fix.unfixed.length && <p className="small">Nothing to change.</p>}
                <ul className="dz-fix-list">
                  {fix.changes.map((c) => <li key={c.id} data-act="fix-change">{c.text}</li>)}
                  {addGroups(fix.adds).map((g) => <li key={g.key} data-act="fix-add">{g.text}</li>)}
                  {fix.unfixed.map((u) => <li key={u.spot} className="warn" data-act="fix-unfixed"><button className="link" onClick={() => jumpToSpot({ x: u.x, y: u.y })}>{u.text}</button></li>)}
                </ul>
              </>
            )}
            <span className="dz-spot-nav">
              <button className="ghost-sm" onClick={() => setFix(null)} data-act="fix-cancel">Cancel</button>
              {fix.newData && fix.changes.length + fix.adds.length > 0 && <button className="primary-sm" onClick={applyFix} data-act="fix-apply"><Check size={15} /> Apply</button>}
            </span>
          </div>
        )}
        {fixUndo && !fix && (
          <div className="dz-fix-undo dz-overlay-ui" role="status" data-act="fix-undo-bar">
            <span>Heads adjusted.</span>
            <button className="ghost-sm" onClick={undoFix} data-act="fix-undo"><Undo2 size={15} /> Undo</button>
          </div>
        )}
        {eqAsk && !(draft && draft.length) && (mode !== "pipe" || eqAsk.kind === "pipe" || eqAsk.kind === "dripline") && !tour && !fix && (() => {
          const last = lastPick(eqAsk.kind);
          const lastTxt = last ? (eqAsk.kind === "pipe" ? last : eqAsk.kind === "dripline" ? `${last.size}" tubing${last.brand ? ` · ${last.brand}` : ""}` : eqText(eqAsk.kind, last)) : "";
          const n = eqAsk.ids.length;
          return (
            <div className="dz-eq-ask dz-overlay-ui" data-act="eq-ask" role="status">
              <span><b>{eqAsk.kind === "pipe" ? "What pipe?" : eqAsk.kind === "dripline" ? "Which drip tubing?" : eqAsk.kind === "controller" ? "What timer?" : `Which ${EQ_KINDS[eqAsk.kind].toLowerCase().replace(/s$/, "").replace("heads", "head")}?`}</b>
                {n > 1 ? ` For the ${n} just placed.` : ""}</span>
              <span className="dz-spot-nav">
                <button className="ghost-sm" onClick={() => setEqAsk(null)} data-act="eq-ask-skip">Skip</button>
                <button className="ghost-sm" onClick={() => setEqPick({ kind: eqAsk.kind, ids: eqAsk.ids, value: null })} data-act="eq-ask-choose">Choose</button>
                {last && <button className="primary-sm" onClick={() => { rememberPick(eqAsk.kind, last); applyEq(eqAsk.kind, eqAsk.ids, last); }} data-act="eq-ask-same" title="Same as last time"><Check size={14} /> {lastTxt.length > 22 ? `${lastTxt.slice(0, 21)}…` : lastTxt}</button>}
              </span>
            </div>
          );
        })()}
        {draft && !(eqAsk && (eqAsk.kind === "pipe" || eqAsk.kind === "dripline") && !draft.length && !tour && !fix) && (
          <div className="dz-pipe-bar dz-overlay-ui">
            <span>{draft.length === 0 ? (pipeKindNow === "lateral" ? "Tap the main line, a valve box or a lateral to start" : pipeKindNow === "drip" ? "Tap the main line or a valve to start the drip line" : "Tap the water source to start") : draft.length < 2 ? "Tap to add pipe points" : `${draft.length} points${ft(pipeLength(draft)) != null ? ` · ~${ft(pipeLength(draft))} ft` : ""}`}</span>
            <button className="ghost-sm" onClick={() => { setDraft(mode === "pipe" ? [] : null); setDraftSnaps([]); setSnap(null); }}>Cancel</button>
            <button className="primary-sm" onClick={finishPipe} disabled={draft.length < 2}><Check size={15} /> Done</button>
          </div>
        )}
        {dryDraft && (
          <div className="dz-pipe-bar dz-overlay-ui" data-act="dry-bar">
            <span>{isFence
              ? (dryDraft.length === 0 ? "Tap along the fence" : dryDraft.length < 2 ? "Tap the next post" : `${dryDraft.length} points${ft(lineLength(dryDraft)) != null ? ` · ~${ft(lineLength(dryDraft))} ft` : ""} · Done when finished`)
              : dryDraft.length === 0 ? `Tap around the ${outlineKind.toLowerCase()}` : dryDraft.length < 3 ? "Tap the next corner" : `${dryDraft.length} points · tap the first point or Done`}</span>
            <button className="ghost-sm" onClick={() => setDryDraft([])}>Cancel</button>
            <button className="primary-sm" onClick={finishDry} disabled={dryDraft.length < (isFence ? 2 : 3)} data-act="dry-done"><Check size={15} /> Done</button>
          </div>
        )}
        {find && find.busy && (
          <div className="dz-find-chip dz-overlay-ui" role="status" data-act="find-busy"><Loader2 size={15} className="spin" /> Finding areas&hellip; about 10 seconds</div>
        )}
        {find && find.dry && (
          <section className="panel dz-props dz-find dz-overlay-ui" role="dialog" aria-label="Found areas" data-act="find-preview">
            <div className="dz-props-head"><b><Wand2 size={16} /> Found: {foundSummary(find)}</b><span className="grow" />
              <button className="icon-plain" onClick={() => setFind(null)} aria-label="Cancel"><X size={18} /></button></div>
            <p className="muted small dz-joined">Check the outlines (in yellow), then Keep or Cancel. Tap &times; to leave one out.</p>
            <div className="dz-found">
              {find.dry.map((a) => <span key={a.id} className="dz-found-chip"><Ban size={13} /> {a.label}<button onClick={() => dropFound("dry", a.id)} aria-label={`Leave out ${a.label}`} data-act="find-remove"><X size={13} /></button></span>)}
              {find.lawn.map((a) => <span key={a.id} className="dz-found-chip lawn"><Sprout size={13} /> {a.label}<button onClick={() => dropFound("lawn", a.id)} aria-label={`Leave out ${a.label}`} data-act="find-remove"><X size={13} /></button></span>)}
              {(find.beds || []).map((a) => <span key={a.id} className="dz-found-chip bed"><Flower2 size={13} /> {a.name || "Garden bed"}<button onClick={() => dropFound("beds", a.id)} aria-label={`Leave out ${a.name || "Garden bed"}`} data-act="find-remove"><X size={13} /></button></span>)}
              {(find.fences || []).map((a) => <span key={a.id} className="dz-found-chip fence"><FenceIcon size={13} /> Fence<button onClick={() => dropFound("fences", a.id)} aria-label="Leave out Fence" data-act="find-remove"><X size={13} /></button></span>)}
            </div>
            {["dry", "lawn", "beds", "fences"].some((k) => (design.data[k] || []).length) ? (
              <>
                <p className="small dz-joined">This design already has areas. Replace what&rsquo;s there or add to it?</p>
                <div className="dz-sheet-btns">
                  <button className="primary-sm" onClick={() => keepFound(true)} data-act="find-replace"><Check size={15} /> Replace</button>
                  <button className="ghost-sm" onClick={() => keepFound(false)} data-act="find-add"><Plus size={15} /> Add to it</button>
                  <button className="ghost-sm" onClick={() => setFind(null)} data-act="find-cancel">Cancel</button>
                </div>
              </>
            ) : (
              <div className="dz-sheet-btns">
                <button className="primary-sm" onClick={() => keepFound(false)} data-act="find-keep"><Check size={15} /> Keep</button>
                <button className="ghost-sm" onClick={() => setFind(null)} data-act="find-cancel">Cancel</button>
              </div>
            )}
          </section>
        )}
        {/* selected item */}
        {sel && canWrite && (
          <section className={`panel dz-props dz-overlay-ui${peek ? " peek" : ""}${panelMin ? " min" : ""}`} role="dialog" aria-label="Edit" data-act="edit-panel">
            <div className="dz-props-head">
              <b>{selected.kind === "head" ? `${HEAD_TYPES[sel.type].label} ${nums.get(sel.id) || ""}` : selected.kind === "part" ? PART_TYPES[sel.type].label
                : LIST[selected.kind] ? `Outline: ${selected.kind === "bed" && sel.name ? sel.name : selected.kind === "lawn" && sel.label && sel.label !== "Lawn" ? sel.label : kindOf(LIST[selected.kind], sel)}` : PIPE_KINDS[pipeKind(sel)].label}</b>
              {selected.kind === "pipe" && ft(pipeLength(sel.pts)) != null && <span className="muted small">~{ft(pipeLength(sel.pts))} ft</span>}
              <span className="grow" />
              {selected.kind !== "pipe" && !LIST[selected.kind] && <button className="icon-plain" onClick={duplicateSel} aria-label="Duplicate"><Copy size={17} /></button>}
              <button className="icon-plain del" onClick={deleteSel} aria-label="Delete"><Trash2 size={17} /></button>
              <button className="icon-plain" onClick={() => setPanelMin((m) => !m)} aria-label={panelMin ? "Show the settings" : "Make the panel smaller"} aria-expanded={!panelMin} data-act="panel-min">
                {panelMin ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
              <button className="icon-plain" onClick={() => setSelected(null)} aria-label="Close"><X size={18} /></button>
            </div>
            {joinNote && <p className="muted small dz-joined">{joinNote}</p>}
            {(selected.kind === "head" || (selected.kind === "part" && sel.type !== "water") || selected.kind === "pipe") && (() => {
              const k = selected.kind === "head" ? sel.type : selected.kind === "part" ? sel.type : pipeKind(sel) === "drip" ? "dripline" : "pipe";
              const cur = selected.kind === "head" ? headEq(sel, design.data) : selected.kind === "part" ? partEq(sel, design.data) : null;
              const txt = selected.kind === "pipe" ? (pipeKind(sel) === "drip" ? [sel.size ? `${sel.size}" tubing` : "", sel.eq && sel.eq.brand].filter(Boolean).join(" · ") : pipeSize(sel, design.data)) : cur ? eqText(k, cur) : "";
              const val = selected.kind === "pipe" ? (pipeKind(sel) === "drip" ? { size: sel.size, ...(sel.eq || {}) } : sel.size || "") : sel.eq || null;
              return (
                <p className="dz-eq-row" data-act="eq-row">
                  <span className="muted small">{selected.kind === "pipe" ? "Pipe" : "Equipment"}:</span> <b>{txt || "Not set"}</b>
                  <button className="ghost-sm" onClick={() => setEqPick({ kind: k, ids: [sel.id], value: val })} data-act="eq-change">{txt ? "Change" : "Set"}</button>
                </p>
              );
            })()}
            {selected.kind === "head" && warns.filter((w) => w.head === sel.id).map((w) => (
              <p key={w.area} className="dz-warn-line" data-act="head-warn"><AlertTriangle size={14} /> {w.past ? "Sprays past the fence" : `Sprays the ${w.label}`}: {w.amount}. Turn it, narrow the arc or shorten the throw.</p>
            ))}
            {LIST[selected.kind] && (
              <>
                {selected.kind !== "fence" && (
                  <div className="dz-row">
                    <span>What is it?</span>
                    <div className="dz-arcs dz-drylabels">
                      {[...OUTLINE_KINDS.filter((x) => !x.line), ...MORE_KINDS].filter((x) => x.key !== "Other" || selected.kind === "dry").map((x) => {
                        const on = kindOf(LIST[selected.kind], sel) === x.key;
                        return <button key={x.key} className={on ? "on" : ""} onClick={() => !on && changeKind(x.key)} data-act={`kind-${x.key.toLowerCase().replace(/\s+/g, "-")}`}>{x.key}</button>;
                      })}
                    </div>
                  </div>
                )}
                {selected.kind === "bed" && (
                  <>
                    <label className="dz-field"><span>Name (optional)</span>
                      <input value={sel.name || ""} placeholder="Front bed, Vegetable garden…" maxLength={40} onFocus={() => patchSel({}, true)} onChange={(e) => patchSel({ name: e.target.value }, false)} data-act="bed-name" /></label>
                    <p className="small dz-joined" data-act="bed-watered">{(() => {
                      const hs = bedWater[sel.id] || [], dl = (bedDripInfo[sel.id] && bedDripInfo[sel.id].lines) || [];
                      const bits = [...dl.map((l) => `${l.label}${l.ft != null ? `, ~${l.ft} ft` : ""}`), ...(hs.length ? [`head${hs.length === 1 ? "" : "s"} ${hs.join(", ")}`] : [])];
                      return bits.length ? `Watered by: ${bits.join(" · ")}` : "Not watered yet";
                    })()}</p>
                  </>
                )}
                {selected.kind === "fence" && (
                  <>
                    <label className="toggle-row dz-toggle"><input type="checkbox" checked={sel.property !== false} onChange={(e) => patchSel({ property: e.target.checked })} data-act="fence-property" /> Property line</label>
                    <p className="muted small dz-joined" data-act="fence-length">{ft(lineLength(sel.pts)) != null ? `~${ft(lineLength(sel.pts))} ft of fence. ` : ""}{sel.property !== false ? "Heads that spray past it get a warning, and the AI keeps water on this side." : "Just drawn for reference: no warnings."}</p>
                  </>
                )}
                <p className="muted small dz-joined">{selected.kind === "lawn" ? "The grass that gets watered: used for the \u201cLawn covered\u201d check and tells the AI where the water lands. "
                  : selected.kind === "dry" ? "Nothing should spray here. " : selected.kind === "bed" ? "Sprays may water it; drip line is often better. " : ""}Drag the white dots to reshape it. Only you see it: not on the plan sheet or the client&rsquo;s page unless you switch on &ldquo;Areas&rdquo; there.</p>
              </>
            )}
            {selected.kind === "head" && (
              <div className="dz-row">
                <span>Head type</span>
                <div className="dz-arcs">
                  {Object.keys(HEAD_TYPES).map((t) => (
                    <button key={t} className={sel.type === t ? "on" : ""}
                      onClick={() => sel.type !== t && patchSel({ type: t, r: defaultRadius(t, design.base), ...(t === "drip" ? { arc: 360 } : sel.type === "drip" ? { arc: 180 } : {}) })}>{HEAD_TYPES[t].label.split(" ")[0]}</button>
                  ))}
                </div>
              </div>
            )}
            {selected.kind === "pipe" && (
              <div className="dz-row">
                <span>Pipe type</span>
                <div className="dz-arcs">
                  {Object.entries(PIPE_KINDS).map(([kk, v]) => (
                    <button key={kk} className={pipeKind(sel) === kk ? "on" : ""} onClick={() => { patchSel(kk === "main" ? { kind: kk, zone: null } : kk === "drip" ? { ...DRIP_DEFAULTS, ...pickDrip(sel), kind: kk, zone: sel.zone || zoneId } : { kind: kk, zone: sel.zone || zoneId }); setSelected(null); }}>{v.label}</button>
                  ))}
                </div>
              </div>
            )}
            {selected.kind === "pipe" && pipeKind(sel) === "drip" && (() => {
              const d = dripOf(sel), info = dripInfo(sel, design.base);
              return (
                <div className="dz-drip" data-act="drip-settings">
                  <div className="dz-row"><span>Hose size</span>
                    <div className="dz-arcs">{Object.entries(DRIP_SIZES).map(([k2, v]) => <button key={k2} className={d.size === k2 ? "on" : ""} onClick={() => patchSel({ size: k2 })} data-act={`drip-size-${k2.replace("/", "-")}`}>{v}</button>)}</div>
                  </div>
                  <div className="dz-row"><span>Hole spacing</span>
                    <div className="dz-arcs">{DRIP_SPACINGS.map((v) => <button key={v} className={d.spacing === v ? "on" : ""} onClick={() => patchSel({ spacing: v })} data-act={`drip-spacing-${v}`}>{v}&Prime;</button>)}</div>
                  </div>
                  <div className="dz-row"><span>Flow per hole</span>
                    <div className="dz-arcs">{DRIP_FLOWS.map((v) => <button key={v} className={d.gph === v ? "on" : ""} onClick={() => patchSel({ gph: v })} data-act={`drip-gph-${String(v).replace(".", "-")}`}>{v} GPH</button>)}</div>
                  </div>
                  <p className="small dz-joined" data-act="drip-info">
                    {info.ft != null ? `~${info.ft} ft · ${info.holes} holes · ${info.gph} GPH (${Math.round((info.gph / 60) * 100) / 100} GPM)` : "Length isn't measured on a photo with no scale."}
                  </p>
                </div>
              );
            })()}
            {selected.kind === "part" && sel.type === "valvebox" && (
              <div className="dz-row">
                <span>Valves in this box</span>
                <div className="dz-step">
                  <button onClick={() => patchSel({ valves: Math.max(1, (Number(sel.valves) || 1) - 1) })} aria-label="Fewer valves"><Minus size={16} /></button>
                  <b>{Math.max(1, Number(sel.valves) || 1)}</b>
                  <button onClick={() => patchSel({ valves: Math.min(24, (Number(sel.valves) || 1) + 1) })} aria-label="More valves"><Plus size={16} /></button>
                </div>
              </div>
            )}
            {((selected.kind === "pipe" && pipeKind(sel) !== "main") || selected.kind === "head" || (selected.kind === "part" && sel.type === "valve")) && (
              <div className="dz-zone-pick">
                {design.data.zones.map((z) => (
                  <button key={z.id} className={sel.zone === z.id ? "on" : ""} style={{ "--z": z.color }} onClick={() => patchSel({ zone: z.id })}>{z.name}</button>
                ))}
              </div>
            )}
            {selected.kind === "head" && sel.type !== "drip" && (
              <>
                <div className="dz-row">
                  <span>Spray pattern</span>
                  <div className="dz-arcs">
                    {ARCS.map((a) => <button key={a} className={sel.arc === a ? "on" : ""} onClick={() => patchSel({ arc: a })}>{a === 360 ? "Full" : `${a}°`}</button>)}
                  </div>
                </div>
                <label className={`dz-slider${peek === "arc" ? " dz-peek-keep" : ""}`}><span>Arc {sel.arc}°</span>
                  <input type="range" min={20} max={360} step={5} value={sel.arc} onPointerDown={() => { patchSel({}, true); setPeek("arc"); }} onChange={(e) => patchSel({ arc: Number(e.target.value) }, false)} />
                </label>
                <label className={`dz-slider${peek === "rot" ? " dz-peek-keep" : ""}`}><span>Direction {Math.round(sel.rot)}°</span>
                  <input type="range" min={0} max={359} step={1} value={sel.rot} onPointerDown={() => { patchSel({}, true); setPeek("rot"); }} onChange={(e) => patchSel({ rot: Number(e.target.value) }, false)} />
                </label>
              </>
            )}
            {selected.kind === "head" && (
              <label className={`dz-slider${peek === "r" ? " dz-peek-keep" : ""}`}><span>{ft(sel.r) != null ? `Throw ${ft(sel.r)} ft` : "Spray size"}</span>
                <input type="range" min={Math.max(2, defaultRadius("drip", design.base) * 0.5)} max={defaultRadius("rotor", design.base) * 2.2} step={0.5}
                  value={sel.r} onPointerDown={() => { patchSel({}, true); setPeek("r"); }} onChange={(e) => patchSel({ r: Number(e.target.value) }, false)} />
              </label>
            )}
          </section>
        )}
      </div>
      {design.base.attribution && <p className="muted dz-attr">{design.base.attribution}</p>}


      {/* tools */}
      {canWrite ? (
        <div className="dz-tools">
          <div className="dz-toolrow">
            {TOOLS.map((t) => {
              const Icon = t.icon;
              return (
                <button key={t.key} data-tour={`dz-tool-${t.key === "pipe:drip" ? "dripline" : t.key.replace("pipe:", "")}`} className={mode === t.key || (mode === "pipe" && t.key === `pipe:${pipeKindNow}`) ? "on" : ""} onClick={() => pickTool(t.key)}>
                  {Icon ? <Icon size={16} /> : <ToolGlyph type={t.key} color={curZone ? curZone.color : "#3b82f6"} />}
                  {t.label}
                </button>
              );
            })}
            {cloud && (
              <button className="dz-find-btn" onClick={findAreas} disabled={!imgUrl || (find && find.busy)} data-act="find-areas" data-tour="dz-find">
                {find && find.busy ? <Loader2 size={16} className="spin" /> : <Wand2 size={16} />} Find driveway &amp; lawn
              </button>
            )}
          </div>
          {mode === "outline" && (
            <div className="dz-kinds" role="radiogroup" aria-label="What you're outlining" data-tour="dz-kinds">
              {OUTLINE_KINDS.map((x) => { const I = kindIcon(x.key); return (
                <button key={x.key} role="radio" aria-checked={outlineKind === x.key} className={outlineKind === x.key ? "on" : ""}
                  onClick={() => { if (dryDraft && dryDraft.length >= (isFence ? 2 : 3)) finishDry(); setOutlineKind(x.key); setDryDraft([]); }} data-act={`chip-${x.key.toLowerCase().replace(/\s+/g, "-")}`}><I size={14} /> {x.key}</button>
              ); })}
            </div>
          )}
          {find && find.error && <p className="auth-msg dz-find-err" data-act="find-error">{find.error}</p>}
          <div className="dz-zonerow" data-tour="dz-zones">
            {design.data.zones.map((z) => (
              <button key={z.id} className={zoneId === z.id ? "on" : ""} style={{ "--z": z.color }}
                onClick={() => (zoneId === z.id ? setSheet("zone") : setZoneId(z.id))}>
                <i />{z.name}{zoneId === z.id && <Pencil size={12} />}
              </button>
            ))}
            <button className="add" onClick={addZone}><Plus size={14} /> Zone</button>
          </div>
          <p className="dz-hint muted small">
            {mode === "move" ? "Drag heads to move them. Tap a head, part or pipe to change it. One finger moves the picture, two fingers zoom."
              : mode === "pipe" ? (pipeKindNow === "main" ? "Tap from the water source along the main line to the valve box, then Done. Taps on a head, part or line join to it."
                : pipeKindNow === "drip" ? "Start on the main line or a valve, then tap along the garden bed, hedge or planter row, then Done. Tap the drip line later to set its hose size, hole spacing and flow."
                : "Start on the main line, a valve box or another lateral, tap along to the heads, then Done. Taps on a line, head or valve box join to it (green dot).")
              : mode === "outline" ? (isFence ? "Tap along the fence, then Done. Heads that spray past it get an orange warning."
                : outlineKind === "Lawn" ? "Tap around the lawn (roughly is fine), then tap the first point or Done. It's used for the Lawn covered check and tells the AI where water lands."
                : outlineKind === "Garden bed" ? "Tap around the garden bed, then tap the first point or Done. Tap it later with Move to name it and see which heads water it."
                : `Tap around the ${outlineKind.toLowerCase()}, then tap the first point or Done. Heads that spray it get an orange warning.`)
              : HEAD_TYPES[mode] ? `Tap the lawn to add a ${HEAD_TYPES[mode].label.toLowerCase()} in ${curZone ? curZone.name : "this zone"}, or tap a line to put it right on the line. Tap a head to change it.`
              : `Tap the picture to add a ${PART_TYPES[mode].label.toLowerCase()}. Tap one that's there to change it.`}
          </p>
          {warns.length > 0 && (
            <div className="dz-warns" data-tour="dz-warns" role="list" aria-label="Heads spraying where they shouldn't">
              <b><AlertTriangle size={15} /> {warns.length === 1 ? "1 warning: a head sprays where it shouldn't" : `${warns.length} warnings: heads spraying where they shouldn't`}</b>
              {warns.map((w) => (
                <button key={`${w.head}-${w.area}`} role="listitem" onClick={() => jumpToHead(w.head)} data-act="warn">{w.text}</button>
              ))}
            </div>
          )}
          {dripWarns.length > 0 && (
            <div className="dz-warns dz-drip-warns" role="list" aria-label="Drip line warnings">
              <b><AlertTriangle size={15} /> Drip line</b>
              {dripWarns.map((w) => (
                <button key={w.text} role="listitem" data-act="drip-warn" onClick={() => w.at && jumpToSpot({ x: w.at[0], y: w.at[1] })}>{w.text}</button>
              ))}
            </div>
          )}
          {cover && (
            <div className="dz-cover" data-tour="dz-cover" aria-label="Lawn coverage">
              <b className={cover.pct >= 95 ? "good" : ""} data-act="lawn-covered"><Sprout size={15} /> Lawn covered: about {cover.pct}%</b>
              {cover.spots.length > 0 && <span className="muted small" data-act="dry-spots">Dry spots: {cover.spots.length}</span>}
              {cover.spots.length > 0 && canWrite && (
                <span className="dz-cover-acts">
                  <button className="primary-sm" onClick={startTour} data-act="dry-show"><Eye size={14} /> Show me</button>
                  <button className="ghost-sm" onClick={startFix} disabled={busy === "fixing"} data-act="dry-adjust">{busy === "fixing" ? <Loader2 size={14} className="spin" /> : <Wand2 size={14} />} Adjust</button>
                </span>
              )}
              {cover.spots.slice(0, 5).map((sp, i) => (
                <button key={i} onClick={() => jumpToSpot(sp)} data-act="spot">Dry spot {i + 1}: {sp.text}</button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="muted small">View only. Owners, managers and sales reps can edit designs.</p>
      )}

      {eqNote && <p className="auth-msg" data-act="eq-note">{eqNote}</p>}

      {/* clean base picture sheet */}
      {clean && (
        <div className="dash-overlay" onClick={() => { if (clean.step === "pick" || clean.step === "manage") setClean(null); }}>
          <div className="dash-sheet glass dz-clean-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Clean base picture" data-act="clean-sheet">
            <div className="grab" />
            {clean.step !== "making" && <button type="button" className="icon-plain sheet-x" onClick={() => (clean.step === "preview" ? cancelClean() : setClean(null))} aria-label="Close"><X size={22} /></button>}
            <h2><Wand2 size={18} /> Clean base picture</h2>
            {(clean.step === "pick" || clean.step === "manage") && (
              <>
                {clean.step === "manage" && (
                  <div className="dz-clean-manage">
                    <div className="dz-row"><span>Draw on</span>
                      <div className="dz-arcs">
                        <button className={usesClean(design.base) ? "on" : ""} onClick={() => drawOnClean(true)} data-act="base-use-clean">Clean picture</button>
                        <button className={!usesClean(design.base) ? "on" : ""} onClick={() => drawOnClean(false)} data-act="base-use-photo">Satellite photo</button>
                      </div>
                    </div>
                    <p className="muted small">This also picks the picture used for AI renders, the plan sheet and the client&rsquo;s link.</p>
                    {usesClean(design.base) && (
                      <label className="dz-clean-blend">
                        <span>Satellite</span>
                        <input type="range" min={0} max={100} step={5} value={Math.round(cleanMix * 100)} onChange={(e) => setCleanMix(Number(e.target.value) / 100)} data-act="base-blend" aria-label="Fade between the satellite photo and the clean picture" />
                        <span>Clean</span>
                      </label>
                    )}
                    {usesClean(design.base) && <p className="muted small">The fade is only for drawing on this screen.</p>}
                  </div>
                )}
                {(() => {
                  const sum = outlineSummary(design.data);
                  return (
                    <div className={`dz-clean-outlines${sum ? "" : " none"}`} data-act="clean-outlines">
                      {sum
                        ? <span><b>The AI will follow your outlines:</b> {sum}</span>
                        : <span><b>Tip:</b> roughly outline the house, driveway, lawn and fences first, and the AI will follow them. A few taps per shape is fine.</span>}
                      <button className="ghost-sm" onClick={() => { setClean(null); pickTool("outline"); stage.current && stage.current.scrollIntoView({ block: "center", behavior: "smooth" }); }} data-act="clean-outline-first"><PenLine size={14} /> Outline more first</button>
                    </div>
                  );
                })()}
                <div className="dz-row"><span>Look</span>
                  <div className="dz-arcs">
                    {Object.entries(CLEAN_LOOKS).map(([k2, v]) => <button key={k2} className={clean.look === k2 ? "on" : ""} onClick={() => setClean((c) => ({ ...c, look: k2 }))} data-act={`clean-look-${k2}`}>{v}</button>)}
                  </div>
                </div>
                <p className="muted small">{clean.look === "plan" ? "A simple, flat landscape-plan drawing: clear roof, driveway, walkways, lawn, beds, trees and fences." : "A sharp, realistic aerial picture of the same yard: clear roof lines, driveway, fences, trees, lawn and beds."} Same framing and scale, so everything you draw lines up. No sprinklers, water, cars or text.</p>
                {clean.error && <p className="auth-msg" data-act="clean-error">{clean.error}</p>}
                <div className="dz-spot-nav">
                  {clean.step === "manage" && <button className="ghost-sm danger" onClick={removeClean} data-act="clean-remove">Remove clean picture</button>}
                  <button className="primary-sm" onClick={() => makeClean(clean.look)} data-act="clean-make"><Sparkles size={15} /> {clean.step === "manage" ? "Make a new one" : "Make a clean base picture"}</button>
                </div>
                <p className="muted small">Uses 1 AI render.</p>
              </>
            )}
            {clean.step === "making" && <p className="dz-clean-busy" data-act="clean-busy"><Loader2 size={18} className="spin" /> Making the clean picture&hellip; about 20 seconds</p>}
            {clean.step === "preview" && clean.made && (
              <>
                <div className="dz-clean-compare">
                  <figure><img src={origUrl || imgUrl} alt="Satellite photo" crossOrigin="anonymous" /><figcaption>Satellite photo</figcaption></figure>
                  <figure><img src={clean.made.url} alt="Clean picture" data-act="clean-preview" /><figcaption>{CLEAN_LOOKS[clean.look]}{clean.made.guided ? " · followed your outlines" : ""}{clean.made.removedWater ? " · took out a pool the AI made up" : ""}{clean.made.fit && clean.made.fit.moved ? " · lined up" : ""}</figcaption></figure>
                </div>
                <div className="dz-spot-nav">
                  <button className="ghost-sm" onClick={cancelClean} data-act="clean-cancel">Cancel</button>
                  <button className="ghost-sm" onClick={() => makeClean(clean.look)} data-act="clean-again"><RotateCcw size={15} /> Try again</button>
                  <button className="primary-sm" onClick={useCleanPic} data-act="clean-use"><Check size={15} /> Use this</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* counts sheet */}
      {sheet === "counts" && (
        <div className="dash-overlay" onClick={() => { setSheet(null); if (busy === "armed") setBusy(""); }}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Parts list">
            <div className="grab" />
            <button type="button" className="icon-plain sheet-x" onClick={() => setSheet(null)} aria-label="Close"><X size={22} /></button>
            <h2>Parts list</h2>
            <div className="dz-totals">
              {Object.keys(HEAD_TYPES).map((t) => <div key={t}><b>{counts.byType[t]}</b><span>{HEAD_TYPES[t].plural}</span></div>)}
              {Object.keys(PART_TYPES).filter((t) => t !== "valve").map((t) => <div key={t}><b>{counts.parts[t]}</b><span>{PART_TYPES[t].plural}</span></div>)}
              <div><b>{counts.valvesTotal}</b><span>Zone valves{counts.boxValves ? ` (${counts.boxValves} in boxes)` : ""}</span></div>
              {counts.mainFt != null && <div><b>~{counts.mainFt}</b><span>Feet of main line</span></div>}
              {counts.lateralFt != null && <div><b>~{counts.lateralFt}</b><span>Feet of lateral</span></div>}
              {counts.drip.lines > 0 && <>
                {counts.dripFt != null && <div data-act="count-drip-ft"><b>~{counts.dripFt}</b><span>Feet of drip line</span></div>}
                <div><b>{counts.drip.regulators}</b><span>Drip pressure regulators</span></div>
                <div><b>{counts.drip.filters}</b><span>Drip filters</span></div>
                <div><b>{counts.drip.endCaps}</b><span>Drip end caps</span></div>
                {counts.drip.stakes > 0 && <div><b>{counts.drip.stakes}</b><span>Drip line stakes</span></div>}
              </>}
              <div><b>{counts.tees}</b><span>Tees / fittings</span></div>
            </div>
            {Object.keys(counts.byZone).length > 0 && (
              <table className="dz-table">
                <thead><tr><th>Zone</th><th>Spray</th><th>Rotor</th><th>Drip</th></tr></thead>
                <tbody>
                  {design.data.zones.filter((z) => counts.byZone[z.name]).map((z) => (
                    <tr key={z.id}><td><i style={{ background: z.color }} />{z.name}</td><td>{counts.byZone[z.name].spray}</td><td>{counts.byZone[z.name].rotor}</td><td>{counts.byZone[z.name].drip}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
            {counts.pipeFt == null && design.base.source === "photo" && <p className="muted small">Pipe length isn&rsquo;t measured on photos (only on satellite views).</p>}
            <div className="dz-sheet-btns">
              {cloud && design.customer_id ? (
                <button className="primary-sm" onClick={() => setSheet("toquote")} data-act="add-to-quote"><FileText size={16} /> Add to quote</button>
              ) : (
                <span className="muted small">Sign in to turn this into a quote.</span>
              )}
              <button className="ghost-sm" onClick={saveImage} disabled={!!busy && busy !== "armed"}>{busy === "image" ? <Loader2 size={16} className="spin" /> : <ImageIcon size={16} />} Image</button>
              {canWrite && <button className="ghost-sm" onClick={() => setSheet("equipment")}><Wrench size={16} /> Equipment</button>}
              <button className="ghost-sm" onClick={printPdf} disabled={!!busy && busy !== "armed"}>{busy === "pdf" ? <Loader2 size={16} className="spin" /> : <Printer size={16} />} PDF</button>
            </div>
            <button className="danger-btn wide" onClick={removeDesign} data-act="delete-design">
              <Trash2 size={15} /> Delete design
            </button>
          </div>
        </div>
      )}

      {sheet === "equipment" && (
        <EquipmentSheet design={design} canWrite={canWrite} onClose={() => setSheet(null)}
          onChange={(kind, ids, value) => setEqPick({ kind, ids, value })} />
      )}
      {/* the picker sits on top of the Equipment sheet when opened from it */}
      {eqPick && (
        <EquipPicker kind={eqPick.kind} count={eqPick.ids.length} value={eqPick.value} cat={cat} onCat={updateCat}
          onPick={(v) => applyEq(eqPick.kind, eqPick.ids, v)} onClose={() => setEqPick(null)} />
      )}
      {sheet === "toquote" && (
        <AddToQuote account={account} design={design} clientName={client ? client.name : ""} onClose={() => setSheet(null)}
          onAdded={(q) => setDesign((d) => ({ ...d, quote_id: q.id }))} />
      )}
      {sheet === "delete" && (
        <DeleteDesign account={account} design={design} clientName={client ? client.name : ""} onClose={() => setSheet(null)}
          onDone={() => router.replace(backHref)} />
      )}

      {sheet === "zone" && curZone && (
        <ZoneSheet zone={curZone} used={design.data.heads.some((h) => h.zone === curZone.id) || design.data.pipes.some((p) => p.zone === curZone.id)}
          canDelete={design.data.zones.length > 1}
          onClose={() => setSheet(null)}
          onSave={(patch) => { change((d) => ({ ...d, zones: d.zones.map((z) => (z.id === curZone.id ? { ...z, ...patch } : z)) })); setSheet(null); }}
          onDelete={() => {
            const other = design.data.zones.find((z) => z.id !== curZone.id);
            change((d) => ({
              ...d, zones: d.zones.filter((z) => z.id !== curZone.id),
              heads: d.heads.map((h) => (h.zone === curZone.id ? { ...h, zone: other.id } : h)),
              parts: d.parts.map((p) => (p.zone === curZone.id ? { ...p, zone: other.id } : p)),
              pipes: d.pipes.map((p) => (p.zone === curZone.id ? { ...p, zone: other.id } : p)),
            }));
            setZoneId(other.id);
            setSheet(null);
          }} />
      )}

      {aiOpen && (
        <RenderPanel account={account} design={design} images={aiImages} onClose={() => { setAiOpen(false); setAiMin(false); }}
          onFindAreas={cloud ? () => { setAiOpen(false); setAiMin(false); findAreas(); } : null}
          minimized={aiMin} onMinimize={setAiMin}
          client={client ? client.name : ""} address={client ? client.address : ""}
          onChosen={(rid) => setDesign((d) => ({ ...d, chosen_render_id: rid }))}
          onData={(fn) => change(fn)} onSheet={(path) => setDesign((d) => ({ ...d, sheet_path: path }))}
          onShared={(patch) => setDesign((d) => ({ ...d, ...patch }))} />
      )}
      {sheet === "share" && (
        <ShareDesign design={design} client={client} onClose={() => setSheet(null)}
          onChange={(patch) => setDesign((d) => ({ ...d, ...patch }))} />
      )}

      {printUrl && <div className="dz-print"><img src={printUrl} alt="" /></div>}
    </div>
  );
}

function ToolGlyph({ type, color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {type === "spray" && <><path d="M8 8 L2 8 A6 6 0 0 1 14 8 Z" fill={color} opacity=".35" /><circle cx="8" cy="8" r="3" fill="#fff" stroke={color} strokeWidth="1.5" /></>}
      {type === "rotor" && <><circle cx="8" cy="8" r="7" fill={color} opacity=".25" /><circle cx="8" cy="8" r="3.2" fill="#fff" stroke={color} strokeWidth="1.5" /></>}
      {type === "drip" && <path d="M8 2c-2.5 3.5-4 5.6-4 7.5a4 4 0 0 0 8 0C12 7.6 10.5 5.5 8 2z" fill={color} />}
      {type === "valve" && <><rect x="2" y="2" width="12" height="12" rx="3" fill={color} /><text x="8" y="11.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">V</text></>}
      {type === "controller" && <><rect x="2" y="2" width="12" height="12" rx="3" fill="#0f172a" stroke="#fff" /><text x="8" y="11.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">C</text></>}
      {type === "backflow" && <><rect x="2" y="2" width="12" height="12" rx="3" fill="#7c2d12" stroke="#fff" /><text x="8" y="11.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">B</text></>}
      {type === "valvebox" && <><rect x="1" y="3" width="14" height="10" rx="2.5" fill="#166534" stroke="#fff" /><text x="8" y="11" textAnchor="middle" fontSize="7" fontWeight="800" fill="#fff">VB</text></>}
      {type === "water" && <><circle cx="8" cy="8" r="7" fill="#0369a1" stroke="#fff" /><path d="M8 3.5c-1.8 2.5-2.8 4-2.8 5.2a2.8 2.8 0 0 0 5.6 0C10.8 7.5 9.8 6 8 3.5z" fill="#fff" /></>}
    </svg>
  );
}

function ZoneSheet({ zone, canDelete, onClose, onSave, onDelete }) {
  const [name, setName] = useState(zone.name);
  const [color, setColor] = useState(zone.color);
  const [armed, setArmed] = useState(false);
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Zone">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Zone</h2>
        <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoFocus /></label>
        <div className="field"><span>Colour</span>
          <div className="tag-colors">
            {ZONE_COLORS.map((c) => <button type="button" key={c} className={color === c ? "on" : ""} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />)}
          </div>
        </div>
        <button className="primary" onClick={() => onSave({ name: name.trim() || zone.name, color })}>Save zone</button>
        {canDelete && (
          <button className={`danger-btn wide${armed ? " armed" : ""}`} onClick={() => (armed ? onDelete() : setArmed(true))}>
            <Trash2 size={15} /> {armed ? "Tap again: its heads move to another zone" : "Delete zone"}
          </button>
        )}
      </div>
    </div>
  );
}

// A light grid over the picture for lining things up where trees hide the ground: every 10 ft on a measured
// (satellite) picture, every 5% of the width on a photo.
function DrawGrid({ base, k }) {
  const step = base.ftPerPx ? 10 / base.ftPerPx : base.w * 0.05;
  const id = `dzgrid-${Math.round(step * 100)}`;
  return (
    <svg className="dz-grid" viewBox={`0 0 ${base.w} ${base.h}`} width={base.w} height={base.h} aria-hidden="true">
      <defs>
        <pattern id={id} width={step} height={step} patternUnits="userSpaceOnUse">
          <path d={`M ${step} 0 L 0 0 0 ${step}`} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={1.1 * k} />
        </pattern>
        <pattern id={`${id}-5`} width={step * 5} height={step * 5} patternUnits="userSpaceOnUse">
          <path d={`M ${step * 5} 0 L 0 0 0 ${step * 5}`} fill="none" stroke="rgba(255,255,255,.85)" strokeWidth={2 * k} />
        </pattern>
      </defs>
      <rect width={base.w} height={base.h} fill={`url(#${id})`} />
      <rect width={base.w} height={base.h} fill={`url(#${id}-5)`} />
    </svg>
  );
}
