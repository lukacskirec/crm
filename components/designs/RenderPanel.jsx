"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Sparkles, RotateCcw, Check, Trash2, Info, Download, UserCheck, FileImage, Tag, Droplets, Minus, FileText, Ban, Scissors, Wand2, Paintbrush, Route, Send, Crop, CircleDot } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { renderPrompt, renderAspect, renderUrls, shareLink, newShareToken } from "@/lib/designs";
import { hasPipes, withFooter } from "@/lib/pipeOverlay";
import { propertyLine, PROPERTY_LOOKS } from "@/lib/property";
import { hasHeads, headsOn } from "@/lib/headMarkers";
import { copyText } from "@/lib/copy";
import { setupMsg } from "@/lib/dbUpdates";
import RenderOverlay, { ZoneLegend } from "@/components/designs/RenderOverlay";
import PlanSheet from "@/components/designs/PlanSheet";
import AddToQuote from "@/components/designs/AddToQuote";
import { renderWithOverlay, saveFile, saveToClient, toBlob, fileName, loadImage } from "@/lib/designSheet";
import { trimToSpray, cleanWhole } from "@/lib/designAccuracy";
import { paintWater, sharpen, waterLift, boostWater, WATER, WATER_LABEL } from "@/lib/waterPaint";
import { useShell, canWriteWork } from "@/components/AppShell";

const NOTE = "AI picture for illustration. Exact layout is in the drawing.";
const PROVIDER_LABEL = { gemini: "Google", openai: "ChatGPT" };
const madeBy = (model) => (model === "crewly-water" ? "Crewly" : /^gpt|chatgpt|dall/i.test(model || "") ? "ChatGPT" : model ? "Google" : "");
const isWater = (r) => r && (r.live || r.model === "crewly-water");
const WATER_NOTE = "Water painted by Crewly at your heads. No AI used.";
const LIVE = { id: "crewly-live", model: "crewly-water", path: "crewly-live", live: true }; // painted now, not saved yet

// read the JSON error a function sent back (supabase.functions.invoke hides it in error.context)
async function fnError(error) {
  try { const j = await error.context.json(); return j || {}; } catch { return { error: error.message || "Something went wrong." }; }
}

// AI render: a realistic picture of the client's house with the system on it, made from the aerial photo
// and the drawing. `images()` returns { plain, drawn } JPEG data URLs from the editor.
// account, client/address: for saving and the plan sheet. onData(fn) changes the design's data (label spots,
// Labels/Coverage switches). onSheet(path) = a picture was saved for the client.
// minimized: shown as a small chip at the bottom (onMinimize(true/false)); a render keeps going while minimized.
export default function RenderPanel({ account, design, client, address, images, onChosen, onData, onSheet, onShared = () => {}, onClose, minimized = false, onMinimize = () => {}, onFindAreas = null }) {
  const [offerFind, setOfferFind] = useState(false); // "Find the driveway and lawn first?"
  const [status, setStatus] = useState(null); // { configured, used, limit }
  const [list, setList] = useState(null);
  const [urls, setUrls] = useState({});
  const [showId, setShowId] = useState(null);
  const [busy, setBusy] = useState("");
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState("");
  const [setup, setSetup] = useState(false);
  const [provider, setProvider] = useState(""); // which AI, when both are set up
  const [sheetOpen, setSheetOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [onClient, setOnClient] = useState(false); // added to the client's designs this time
  const [msg, setMsg] = useState("");
  const [readyFlag, setReadyFlag] = useState(false); // finished while minimized: "Ready – tap to see"
  const minRef = useRef(minimized);
  minRef.current = minimized;
  const chip = useRef(null);
  const [lift, setLift] = useState(0);
  const tick = useRef(null);
  const { settings } = useShell() || {};
  // Settings → Design Studio → AI render look: "whole" (the AI's whole clean picture, made-up water taken out) or
  // "inside" (only the spray areas from the AI, the rest is the real photo)
  const inside = !!settings && settings.designAiLook === "inside";
  const hasDry = ["dry", "lawn", "beds", "fences"].some((k) => ((design.data && design.data[k]) || []).length > 0); // any outlines
  // Coverage starts off, so the first thing you see is the water itself
  // Settings → Design Studio → outside the property: crop (default), fade or blank. Saved with the design too, so the
  // client's link and copies look the same as here.
  const propLook = settings && PROPERTY_LOOKS[settings.designPropertyLook] ? settings.designPropertyLook : "crop";
  const opts = { labels: true, coverage: false, dry: false, pipes: false, water: "normal", ...((design.data && design.data.renderOpts) || {}), propertyLook: propLook };
  const propLine = propertyLine(design.data, design.base);
  const propOn = !!propLine && opts.property !== false;
  const water = WATER[opts.water] ? opts.water : "normal";
  // "Crewly water": the photo (lightly sharpened) with water painted at every head, made right here, no AI
  const [live, setLive] = useState(null); // { url, painted, sharp, plain, W, H }
  const liveKey = JSON.stringify([design.data && design.data.heads, design.data && design.data.dry, design.data && design.data.fences, design.data && (design.data.pipes || []).filter((p) => p.kind === "drip"), design.base && design.base.path, water]);
  useEffect(() => {
    if (!(design.data.heads || []).length && !(design.data.pipes || []).some((p) => p.kind === "drip")) { setLive(null); return; }
    let dead = false;
    const t = setTimeout(async () => {
      try {
        const { plain } = await images();
        const photo = await loadImage(plain);
        const W = photo.naturalWidth, H = photo.naturalHeight;
        const sharp = sharpen(photo, W, H);
        const painted = paintWater(sharp, design.data, design.base, { strength: water, W, H, sharpenPhoto: false });
        const blob = await toBlob(painted, "image/jpeg", 0.92);
        if (dead) return;
        setLive((old) => { if (old && old.url) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(blob), blob, painted, sharp, plain, W, H }; });
      } catch { /* the photo couldn't be read: the AI render still works */ }
    }, 150);
    return () => { dead = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey]);
  const setOpt = (k) => onData((d) => ({ ...d, renderOpts: { ...opts, [k]: !opts[k] } }));
  const setProperty = () => onData((d) => ({ ...d, renderOpts: { ...opts, property: !propOn } }));
  const headsShown = headsOn(opts);
  const setHeads = () => onData((d) => ({ ...d, renderOpts: { ...opts, heads: !headsShown } }));
  useEffect(() => {
    if (!settings || ((design.data && design.data.renderOpts) || {}).propertyLook === propLook) return;
    onData((d) => ({ ...d, renderOpts: { ...((d && d.renderOpts) || {}), propertyLook: propLook } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propLook, !!settings]);
  const moveLabel = (id, xy) => onData((d) => ({ ...d, labels: { ...(d.labels || {}), [id]: xy } }));

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("design_renders").select("*").eq("design_id", design.id).order("created_at", { ascending: false }).limit(12);
    if (error) { setErr(/design_renders|schema cache|does not exist/.test(error.message) ? setupMsg("058") : error.message); setList([]); return; }
    setList(data || []);
    setUrls(await renderUrls((data || []).map((r) => r.path)));
    setShowId((cur) => cur || (design.chosen_render_id && (data || []).some((r) => r.id === design.chosen_render_id) ? design.chosen_render_id : null));
  }, [design.id, design.chosen_render_id]);

  useEffect(() => {
    load();
    supabase.functions.invoke("design-render", { body: { action: "status" } }).then(({ data, error }) => {
      if (error) { setStatus({ configured: false, used: 0, limit: 30, unreachable: true }); return; }
      setStatus(data);
      let saved = "";
      try { saved = localStorage.getItem("design_ai_provider") || ""; } catch { /* private mode */ }
      if (data && (data.providers || []).includes(saved)) setProvider(saved);
      else if (data && data.default) setProvider(data.default);
    });
    return () => clearInterval(tick.current);
  }, [load]);

  // Opening AI render on a design with no AI picture yet makes one straight away (Crewly water shows meanwhile, and is
  // what the AI polishes). Once per opening; a design that already has one shows it instead.
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || busy || !settings || !status || list === null) return;
    if ((settings && settings.designAutoAi === false) || !status.configured || (list || []).some((r) => !isWater(r)) || !(design.data.heads || []).length) { autoRan.current = true; return; }
    if (Math.max(0, (status.limit || 30) - (status.used || 0)) === 0) { autoRan.current = true; return; }
    if (!live) return; // wait for Crewly water: it's what's sent
    autoRan.current = true;
    render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, list, live, busy]);

  // first render of a design with no dry or lawn areas: offer to find them first (once; "Render without" is remembered)
  function render() {
    const d = design.data || {};
    if (onFindAreas && !["dry", "lawn", "beds", "fences"].some((k) => (d[k] || []).length) && !d.skipFindOffer) { setOfferFind(true); return; }
    renderNow();
  }
  async function renderNow() {
    setOfferFind(false);
    setErr(""); setSetup(false); setBusy("render"); setSecs(0);
    clearInterval(tick.current);
    tick.current = setInterval(() => setSecs((s) => s + 1), 1000);
    try {
      const { plain, drawn, mask } = await images({ mask: inside });
      // the AI polishes Crewly's painted water (image 1), so every spray is already where it belongs
      const pl = live && live.painted ? live.painted.toDataURL("image/jpeg", 0.9) : plain;
      const { data, error } = await supabase.functions.invoke("design-render", {
        body: { action: "render", design_id: design.id, plain: pl, drawn, prompt: renderPrompt(design, { polish: !!(live && live.painted), water, whole: !inside }), aspect: renderAspect(design.base), provider: provider || undefined,
          ...(mask ? { mask } : {}) },
      });
      if (error) {
        const j = await fnError(error);
        if (j.code === "setup") setSetup(true);
        setErr(j.error || "The AI render didn't work. Your drawing is untouched. Try again in a moment.");
      } else if (data && data.render) {
        const r = await keepToSpray(data.render, live && live.sharp ? live.sharp : plain, live && live.painted);
        setList((l) => [r, ...(l || [])]);
        setUrls((u) => ({ ...u, [r.path]: r.url }));
        setShowId(r.id);
        setStatus((s) => (s ? { ...s, used: (s.used || 0) + 1 } : s));
        if (minRef.current) setReadyFlag(true);
      }
    } catch (e) {
      setErr(/taint|cross|cors|security/i.test(e.message || "") ? "Couldn't read the aerial photo to send it. Reload the design and try again." : "The AI render didn't work. Your drawing is untouched. Try again in a moment.");
    }
    clearInterval(tick.current);
    setBusy("");
  }

  // Keep the AI's picture only inside the spray areas: the rest goes back to the original photo exactly.
  // Saved as the render's picture (the AI's own version is removed). If anything fails, the AI's version stays.
  // If the AI kept less water than Crewly painted, the painted water goes back in underneath at half strength.
  async function keepToSpray(r, photoSrc, painted) {
    try {
      const ai = await loadImage(r.url);
      const photo = typeof photoSrc === "string" ? await loadImage(photoSrc) : photoSrc;
      const W = photo.naturalWidth || photo.width, H = photo.naturalHeight || photo.height;
      let { canvas } = inside ? trimToSpray(ai, photo, design.data, design.base, W, H) : cleanWhole(ai, photo, design.data, design.base, W, H);
      if (painted) {
        const got = waterLift(canvas, photo, design.data, design.base, W, H), want = waterLift(painted, photo, design.data, design.base, W, H);
        if (want > 4 && got < want * 0.6) canvas = boostWater(canvas, painted, design.data, design.base, W, H, 0.5);
      }
      const blob = await toBlob(canvas, "image/jpeg", 0.92);
      const path = r.path.replace(/\.\w+$/, "") + (inside ? "-kept.jpg" : "-clean.jpg");
      const up = await supabase.storage.from("property-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (up.error) return r;
      const { error } = await supabase.from("design_renders").update({ path }).eq("id", r.id);
      if (error) { await supabase.storage.from("property-photos").remove([path]); return r; }
      await supabase.storage.from("property-photos").remove([r.path]);
      return { ...r, path, url: URL.createObjectURL(blob), kept: true };
    } catch {
      return r;
    }
  }

  // "Use this one" on Crewly water: save the painted picture as a render (no AI use), then show it to the client
  async function saveLive() {
    if (!live || !live.blob) return null;
    const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`;
    const path = `${account.company.id}/designs/${design.id}/renders/${id}-water.jpg`;
    const up = await supabase.storage.from("property-photos").upload(path, live.blob, { contentType: "image/jpeg", upsert: false });
    if (up.error) throw new Error(up.error.message || "Couldn't save the picture.");
    const { data, error } = await supabase.from("design_renders").insert({ company_id: account.company.id, design_id: design.id, path, model: "crewly-water", prompt: "Crewly water (painted at the heads, no AI)" }).select().single();
    if (error) { await supabase.storage.from("property-photos").remove([path]); throw new Error(error.message); }
    setList((l) => [data, ...(l || [])]);
    setUrls((u) => ({ ...u, [path]: live.url }));
    return data;
  }
  async function useLive() {
    setBusy("choose-crewly-live"); setErr("");
    try { const r = await saveLive(); if (r) { setShowId(r.id); setBusy(""); await choose(r); return; } }
    catch (e) { setErr(e.message || "Couldn't save the picture."); }
    setBusy("");
  }

  async function choose(r) {
    setBusy(`choose-${r.id}`); setErr("");
    const { error } = await supabase.from("designs").update({ chosen_render_id: r.id }).eq("id", design.id);
    if (!error) {
      await supabase.from("design_renders").update({ chosen: false }).eq("design_id", design.id).neq("id", r.id);
      await supabase.from("design_renders").update({ chosen: true }).eq("id", r.id);
      setList((l) => l.map((x) => ({ ...x, chosen: x.id === r.id })));
      onChosen(r.id);
    } else setErr(error.message);
    setBusy("");
  }

  async function remove(r) {
    if (!window.confirm("Delete this AI picture?")) return;
    setBusy(`del-${r.id}`); setErr("");
    const { error } = await supabase.from("design_renders").delete().eq("id", r.id);
    if (error) { setErr(error.message); setBusy(""); return; }
    await supabase.storage.from("property-photos").remove([r.path]);
    if (design.chosen_render_id === r.id) { await supabase.from("designs").update({ chosen_render_id: null }).eq("id", design.id); onChosen(null); }
    setList((l) => l.filter((x) => x.id !== r.id));
    setShowId((cur) => (cur === r.id ? null : cur));
    setBusy("");
  }

  // the render as shown: with the labels and coverage that are switched on
  async function shownPicture() { return renderWithOverlay(srcOf(shown), design, opts); }
  async function download() {
    setBusy("download"); setErr(""); setMsg("");
    try { const r = await saveFile(await toBlob(await shownPicture(), "image/jpeg", 0.92), fileName(design, "render", "jpg")); if (r === "downloaded") setMsg("Downloaded."); }
    catch (e) { setErr(e.message || "Couldn't make the picture."); }
    setBusy("");
  }
  // Send to client: makes this the picture on their link (and the link itself, the first time), then the iPhone
  // share sheet with the link and the picture (pipes, labels and a footer with the address and your phone), or on a
  // computer copies the link and message.
  async function sendToClient() {
    setBusy("send"); setErr(""); setMsg("");
    try {
      if (!shown.live && design.chosen_render_id !== shown.id) { await choose(shown); setBusy("send"); }
      let token = design.share_token;
      if (!token) {
        token = newShareToken();
        const patch = { share_token: token, shared_at: new Date().toISOString() };
        const { error } = await supabase.from("designs").update(patch).eq("id", design.id);
        if (error) throw new Error(/share_token|schema cache|column/.test(error.message) ? setupMsg("058") : error.message);
        onShared(patch);
      }
      const link = shareLink(token);
      const first = client ? client.trim().split(" ")[0] : "";
      const text = `Hi${first ? ` ${first}` : ""}, here's the sprinkler layout for your property, with where the lines will run: ${link}`;
      const co = (account && account.company) || {};
      const pic = withFooter(await renderWithOverlay(srcOf(shown), design, { ...opts, labels: opts.labels !== false }), { client, address, company: co.name || "", phone: co.phone || "" });
      const file = new File([await toBlob(pic, "image/jpeg", 0.9)], fileName(design, "sprinkler-layout", "jpg"), { type: "image/jpeg" });
      const phone = /iPhone|iPad|Android/i.test(navigator.userAgent);
      if (phone && navigator.share) {
        const withFile = navigator.canShare && navigator.canShare({ files: [file] });
        try { await navigator.share(withFile ? { files: [file], text, title: "Your sprinkler layout" } : { text, url: link, title: "Your sprinkler layout" }); setMsg("Sent."); }
        catch (e) { if (!(e && e.name === "AbortError")) throw e; }
      } else {
        await copyText(text);
        setMsg("Link and message copied. Paste it into a text or email to your client.");
      }
    } catch (e) { setErr(e.message || "Couldn't send it."); }
    setBusy("");
  }
  async function toClient() {
    setBusy("save"); setErr(""); setMsg("");
    try {
      const { path, photo } = await saveToClient(account, design, await toBlob(await shownPicture(), "image/jpeg", 0.9));
      onSheet(path);
      setOnClient(true);
      setMsg(`It's on ${client ? `${client}'s` : "the client's"} Designs list${photo ? " and the job site photos" : ""}, and on the shared link.`);
    } catch (e) { setErr(e.message || "Couldn't save it."); }
    setBusy("");
  }

  const srcOf = (r) => (r && r.live ? live && live.url : r && urls[r.path]);
  const all = [...(live ? [LIVE] : []), ...(list || [])];
  // what's shown: the one picked, else the one the client sees, else Crewly water
  const latestAi = (list || []).find((r) => !isWater(r)) || null;
  const shown = all.find((r) => r.id === showId) || all.find((r) => r.id === design.chosen_render_id) || latestAi || (live ? LIVE : (list || [])[0]) || null;
  // closing while a render is running: it keeps going on the server and shows up in the list next time
  const close = () => {
    if (busy === "render" && !window.confirm("Stop waiting? The render keeps going and will be in the list next time you open AI render.")) return;
    onClose();
  };
  const minimize = () => onMinimize(true);
  const restore = () => { setReadyFlag(false); onMinimize(false); };
  // the chip moves up out of the way of the Done / Cancel bar and the tool row
  useEffect(() => {
    if (!minimized) return;
    const fit = () => {
      const c = chip.current;
      if (!c) return;
      const cr = c.getBoundingClientRect();
      const baseTop = cr.top + lift; // where the chip sits before lifting
      const els = [...document.querySelectorAll(".dz-pipe-bar, .dz-toolrow, .dz-zonerow")].map((el) => el.getBoundingClientRect()).filter((r) => r.right > cr.left && r.left < cr.right);
      let top = baseTop;
      for (let pass = 0; pass < 6; pass++) { // step up past each bar it would cover, until it's clear
        const hit = els.find((r) => r.bottom > top && r.top < top + cr.height);
        if (!hit) break;
        top = hit.top - cr.height - 8;
      }
      if (top < 64) top = baseTop; // no clear spot above: stay at the bottom
      const up = Math.round(baseTop - top);
      if (up !== lift) setLift(up);
    };
    fit();
    const t = setInterval(fit, 400);
    window.addEventListener("scroll", fit, true);
    return () => { clearInterval(t); window.removeEventListener("scroll", fit, true); };
  }, [minimized, lift]);
  const notReady = status && !status.configured;
  const left = status && status.configured ? Math.max(0, (status.limit || 30) - (status.used || 0)) : null;

  if (minimized) {
    const thumb = shown && srcOf(shown);
    return createPortal(
      <button ref={chip} type="button" className={`dr-chip glass${readyFlag ? " ready" : ""}`} style={lift ? { "--lift": `${lift}px` } : undefined}
        onClick={restore} aria-label="Open the AI render again" data-act="ai-chip">
        {busy === "render" ? <Loader2 size={18} className="spin" /> : thumb ? <img src={thumb} alt="" /> : <Sparkles size={18} />}
        <span>{busy === "render" ? `AI render · Rendering ${secs}s…` : readyFlag ? "Ready – tap to see" : shown ? "AI render · ready" : "AI render"}</span>
      </button>,
      document.body,
    );
  }

  return createPortal(
    <div className="dash-overlay" onClick={sheetOpen || quoteOpen ? undefined : busy === "render" ? minimize : onClose}>
      <div className="dash-sheet glass dr-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="AI render">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-min" onClick={minimize} aria-label="Minimize" title="Minimize: keep editing while it works" data-act="ai-min"><Minus size={22} /></button>
        <button type="button" className="icon-plain sheet-x" onClick={close} aria-label="Close" data-act="ai-close"><X size={22} /></button>
        <h2><Sparkles size={20} /> AI render</h2>
        <p className="muted small">A realistic picture of {design.name ? `“${design.name}”` : "this property"} with the system on it, made from the aerial photo and your drawing.</p>

        {(notReady || setup) && (
          <div className="dr-setup">
            <Info size={18} />
            <div>
              <b>AI render isn&rsquo;t set up yet</b>
              <p className="small">The owner adds a Google Gemini key (<code>GEMINI_API_KEY</code>) or an OpenAI key for ChatGPT pictures (<code>OPENAI_API_KEY</code>), or both, in Supabase → Edge Functions → Secrets. The full steps are in <code>docs/DESIGN_AI_SETUP.md</code>. Everything else in the design studio works without it.</p>
            </div>
          </div>
        )}
        {err && <p className="auth-msg">{err}</p>}
        {status && (status.providers || []).length > 1 && busy !== "render" && (
          <div className="dr-which" role="radiogroup" aria-label="Which AI makes the picture">
            <span className="muted small">Make it with</span>
            {status.providers.map((p) => (
              <button key={p} role="radio" aria-checked={provider === p} className={provider === p ? "on" : ""} onClick={() => { setProvider(p); try { localStorage.setItem("design_ai_provider", p); } catch { /* private mode */ } }}>{PROVIDER_LABEL[p] || p}</button>
            ))}
          </div>
        )}

        {offerFind && busy !== "render" && (
          <div className="dr-offer" role="group" aria-label="Find the driveway and lawn first" data-act="find-offer">
            <Wand2 size={20} />
            <div>
              <b>Find the driveway and lawn first?</b>
              <p className="small">It helps the AI keep water off hard surfaces. Takes about 10 seconds, then you check the outlines.</p>
              <div className="dr-acts">
                <button className="primary-sm" onClick={() => { setOfferFind(false); onFindAreas(); }} data-act="offer-find"><Wand2 size={15} /> Find them</button>
                <button className="ghost-sm" onClick={() => { onData((dd) => ({ ...dd, skipFindOffer: true })); renderNow(); }} data-act="offer-skip">Render without</button>
              </div>
            </div>
          </div>
        )}
        {busy === "render" ? (
          <div className="dr-progress">
            <Loader2 size={30} className="spin" />
            <b>Making the AI render{provider && status && (status.providers || []).length > 1 ? ` with ${PROVIDER_LABEL[provider]}` : ""}&hellip; about 20 seconds</b>
            <span className="muted small">{secs}s · your drawing stays exactly as it is</span>
          </div>
        ) : shown ? (
          <>
          <div className="dr-water" role="radiogroup" aria-label="Water strength">
            <span className="muted small">Water</span>
            {Object.keys(WATER).map((k) => (
              <button key={k} role="radio" aria-checked={water === k} className={water === k ? "on" : ""} onClick={() => onData((d) => ({ ...d, renderOpts: { ...opts, water: k } }))} data-act={`water-${k}`}>{WATER_LABEL[k]}</button>
            ))}
          </div>
          {live && (
            <div className="dr-compare" aria-label="Crewly water and the AI version">
              <div className={`dr-card${shown.live ? " on" : ""}`} data-act="card-water">
                <button className="dr-card-pic" onClick={() => setShowId(LIVE.id)} aria-label="Show Crewly water"><img src={live.url} alt="Crewly water: water painted at every head" /></button>
                <b><Paintbrush size={14} /> Crewly water</b>
                <span className="muted small">Instant · exactly at your heads · no AI used</span>
                <button className="primary-sm" onClick={useLive} disabled={!!busy} data-act="use-water">{busy === "choose-crewly-live" ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Use this one</button>
              </div>
              <div className={`dr-card${latestAi && shown.id === latestAi.id ? " on" : ""}`} data-act="card-ai">
                {latestAi && urls[latestAi.path] ? (
                  <>
                    <button className="dr-card-pic" onClick={() => setShowId(latestAi.id)} aria-label="Show the AI version"><img src={urls[latestAi.path]} alt="The AI's photo-real version" /></button>
                    <b><Sparkles size={14} /> AI render{madeBy(latestAi.model) ? ` (${madeBy(latestAi.model)})` : ""}</b>
                    <span className="muted small">{/-kept\.jpg$/.test(latestAi.path) ? "Inside the spray areas" : "The whole yard, cleaned up"}</span>
                    {design.chosen_render_id === latestAi.id
                      ? <span className="dr-chosen"><Check size={15} /> Shown to the client</span>
                      : <button className="primary-sm" onClick={() => choose(latestAi)} disabled={!!busy} data-act="use-ai">{busy === `choose-${latestAi.id}` ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Use this one</button>}
                  </>
                ) : (
                  <div className="dr-card-empty">
                    <Sparkles size={22} />
                    <b>AI render</b>
                    <span className="muted small">The AI turns this into a clean, professional photo of the yard. Uses 1 AI render.</span>
                    <button className="primary-sm" onClick={render} disabled={!!busy || notReady || left === 0} data-act="photo-real"><Sparkles size={15} /> Make the AI render</button>
                  </div>
                )}
              </div>
            </div>
          )}
          <figure className="dr-main">
            {srcOf(shown)
              ? <RenderOverlay src={srcOf(shown)} alt="AI picture of the property with the sprinkler system" data={design.data} base={design.base}
                  labels={opts.labels} coverage={opts.coverage} dry={opts.dry} pipes={opts.pipes} heads={opts.heads} property={opts.property} propertyLook={propLook} onMoveLabel={moveLabel} />
              : <div className="dr-img-wait"><Loader2 className="spin" /></div>}
            <div className="dr-toggles" role="group" aria-label="Show on the picture">
              <button className={opts.labels ? "on" : ""} aria-pressed={opts.labels} onClick={() => setOpt("labels")} data-act="labels"><Tag size={14} /> Labels</button>
              <button className={opts.coverage ? "on" : ""} aria-pressed={opts.coverage} onClick={() => setOpt("coverage")} data-act="coverage"><Droplets size={14} /> Coverage</button>
              {hasDry && <button className={opts.dry ? "on" : ""} aria-pressed={opts.dry} onClick={() => setOpt("dry")} data-act="show-dry"><Ban size={14} /> Areas</button>}
              {hasPipes(design.data) && <button className={opts.pipes ? "on" : ""} aria-pressed={opts.pipes} onClick={() => setOpt("pipes")} data-act="show-pipes"><Route size={14} /> Pipes</button>}
              {hasHeads(design.data) && <button className={headsShown ? "on" : ""} aria-pressed={headsShown} onClick={setHeads} data-act="show-heads"><CircleDot size={14} /> Heads</button>}
              {propLine && <button className={propOn ? "on" : ""} aria-pressed={propOn} onClick={setProperty} data-act="show-property"><Crop size={14} /> Just this property</button>}
              {opts.labels && <span className="muted small">Drag a label to move it.</span>}
              {!propLine && <span className="muted small" data-act="property-hint">To leave out the neighbours, outline the property: Outline → Property line (or draw the property fence).</span>}
            </div>
            <ZoneLegend data={design.data} />
            <figcaption>{isWater(shown) ? WATER_NOTE : NOTE}{!isWater(shown) && madeBy(shown.model) ? ` Made with ${madeBy(shown.model)}.` : ""}{/-kept\.jpg$/.test(shown.path) ? <span className="dr-kept" data-act="kept-note"><Scissors size={12} /> Kept inside the spray areas</span>
              : /-clean\.jpg$/.test(shown.path) ? <span className="dr-kept" data-act="clean-note"><Scissors size={12} /> Made-up water taken out</span> : null}</figcaption>
            <div className="dr-acts">
              {design.chosen_render_id === shown.id
                ? <span className="dr-chosen"><Check size={15} /> Shown to the client</span>
                : <button className="primary-sm" onClick={() => (shown.live ? useLive() : choose(shown))} disabled={!!busy} data-act="use-shown">{busy === `choose-${shown.id}` ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Use this one</button>}
              {isWater(shown)
                ? <button className="ghost-sm" onClick={render} disabled={!!busy || notReady || left === 0} data-act="photo-real-2"><Sparkles size={15} /> Make the AI render</button>
                : <button className="ghost-sm" onClick={render} disabled={!!busy || notReady || left === 0}><RotateCcw size={15} /> Try again</button>}
              {!shown.live && <button className="ghost-sm danger" onClick={() => remove(shown)} disabled={!!busy}>{busy === `del-${shown.id}` ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} Delete</button>}
            </div>
            <div className="dr-acts dr-out">
              <button className="ghost-sm" onClick={download} disabled={!!busy || !srcOf(shown)} data-act="download">{busy === "download" ? <Loader2 size={15} className="spin" /> : <Download size={15} />} Download</button>
              {onClient
                ? <span className="dr-chosen" data-act="on-client"><Check size={15} /> On {client ? `${client.split(" ")[0]}'s` : "the client's"} designs</span>
                : <button className="ghost-sm" onClick={toClient} disabled={!!busy || !srcOf(shown)} data-act="save">{busy === "save" ? <Loader2 size={15} className="spin" /> : <UserCheck size={15} />} Add to client&rsquo;s designs</button>}
              {design.customer_id && <button className="ghost-sm" onClick={() => setQuoteOpen(true)} disabled={!!busy || !srcOf(shown)} data-act="quote"><FileText size={15} /> Add to quote</button>}
              <button className="primary-sm" onClick={() => setSheetOpen(true)} disabled={!!busy || !srcOf(shown)} data-act="sheet"><FileImage size={15} /> Make plan sheet</button>
              {account && account.mode === "cloud" && <button className="primary-sm" onClick={sendToClient} disabled={!!busy || !srcOf(shown)} data-act="send-client">{busy === "send" ? <Loader2 size={15} className="spin" /> : <Send size={15} />} Send to client</button>}
            </div>
            {msg && <p className="auth-msg ok"><Check size={15} /> {msg}</p>}
          </figure>
          </>
        ) : list === null ? <Loader2 className="spin" /> : (
          <div className="dr-empty">
            <p className="small">Draw the heads, pipes and parts first. The AI follows your drawing and keeps the house as it is in the photo.</p>
            {onFindAreas && (
              <button className="ghost-sm dr-find" onClick={onFindAreas} disabled={!!busy || notReady} data-act="panel-find"><Wand2 size={15} /> Find driveway &amp; lawn</button>
            )}
            <button className="primary" onClick={render} disabled={!!busy || notReady || left === 0 || !(design.data.heads || []).length}>
              <Sparkles size={18} /> {(design.data.heads || []).length ? "Make the AI render" : "Add some heads first"}
            </button>
          </div>
        )}

        {all.length > 1 && (
          <div className="dr-strip" aria-label="Earlier renders">
            {all.map((r) => (
              <button key={r.id} className={`${shown && shown.id === r.id ? "on" : ""}${design.chosen_render_id === r.id ? " chosen" : ""}`} onClick={() => setShowId(r.id)}
                aria-label={r.live ? "Crewly water (now)" : `${madeBy(r.model) || "Render"} from ${new Date(r.created_at).toLocaleString()}`}>
                {srcOf(r) ? <img src={srcOf(r)} alt="" /> : <span />}
                {madeBy(r.model) && <em>{madeBy(r.model) === "ChatGPT" ? "GPT" : madeBy(r.model) === "Crewly" ? "C" : "G"}</em>}
                {design.chosen_render_id === r.id && <i><Check size={11} /></i>}
              </button>
            ))}
          </div>
        )}
        {left != null && <p className="muted small dr-left">{left} AI render{left === 1 ? "" : "s"} left today for your company.</p>}
      </div>
      {quoteOpen && shown && srcOf(shown) && (
        <AddToQuote account={account} design={design} clientName={client} onClose={() => setQuoteOpen(false)}
          getBlob={async () => toBlob(await shownPicture(), "image/jpeg", 0.9)} />
      )}
      {sheetOpen && shown && srcOf(shown) && (
        <PlanSheet account={account} design={design} renderUrl={srcOf(shown)} client={client} address={address} opts={opts} onData={canWriteWork(account) ? onData : null}
          onSaved={(path) => onSheet(path)} onClose={() => setSheetOpen(false)} />
      )}
    </div>,
    document.body,
  );
}
