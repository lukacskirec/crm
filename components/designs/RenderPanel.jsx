"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Sparkles, RotateCcw, Check, Trash2, Info, Download, UserCheck, FileImage, Tag, Droplets, Minus, FileText, Ban, Scissors, Wand2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { renderPrompt, renderAspect, renderUrls } from "@/lib/designs";
import { setupMsg } from "@/lib/dbUpdates";
import RenderOverlay, { ZoneLegend } from "@/components/designs/RenderOverlay";
import PlanSheet from "@/components/designs/PlanSheet";
import AddToQuote from "@/components/designs/AddToQuote";
import { renderWithOverlay, saveFile, saveToClient, toBlob, fileName, loadImage } from "@/lib/designSheet";
import { trimToSpray } from "@/lib/designAccuracy";
import { useShell } from "@/components/AppShell";

const NOTE = "AI picture for illustration. Exact layout is in the drawing.";
const PROVIDER_LABEL = { gemini: "Google", openai: "ChatGPT" };
const madeBy = (model) => (/^gpt|chatgpt|dall/i.test(model || "") ? "ChatGPT" : model ? "Google" : "");

// read the JSON error a function sent back (supabase.functions.invoke hides it in error.context)
async function fnError(error) {
  try { const j = await error.context.json(); return j || {}; } catch { return { error: error.message || "Something went wrong." }; }
}

// AI render: a realistic picture of the client's house with the system on it, made from the aerial photo
// and the drawing. `images()` returns { plain, drawn } JPEG data URLs from the editor.
// account, client/address: for saving and the plan sheet. onData(fn) changes the design's data (label spots,
// Labels/Coverage switches). onSheet(path) = a picture was saved for the client.
// minimized: shown as a small chip at the bottom (onMinimize(true/false)); a render keeps going while minimized.
export default function RenderPanel({ account, design, client, address, images, onChosen, onData, onSheet, onClose, minimized = false, onMinimize = () => {}, onFindAreas = null }) {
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
  const keepInside = !settings || settings.designKeepInside !== false; // Settings → Design Studio (on unless turned off)
  const hasDry = ["dry", "lawn", "beds", "fences"].some((k) => ((design.data && design.data[k]) || []).length > 0); // any outlines
  const opts = { labels: true, coverage: true, dry: false, ...((design.data && design.data.renderOpts) || {}) };
  const setOpt = (k) => onData((d) => ({ ...d, renderOpts: { ...opts, [k]: !opts[k] } }));
  const moveLabel = (id, xy) => onData((d) => ({ ...d, labels: { ...(d.labels || {}), [id]: xy } }));

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("design_renders").select("*").eq("design_id", design.id).order("created_at", { ascending: false }).limit(12);
    if (error) { setErr(/design_renders|schema cache|does not exist/.test(error.message) ? setupMsg("058") : error.message); setList([]); return; }
    setList(data || []);
    setUrls(await renderUrls((data || []).map((r) => r.path)));
    setShowId((cur) => cur || (design.chosen_render_id && (data || []).some((r) => r.id === design.chosen_render_id) ? design.chosen_render_id : (data && data[0] ? data[0].id : null)));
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
      const { plain, drawn, mask } = await images({ mask: keepInside });
      const { data, error } = await supabase.functions.invoke("design-render", {
        body: { action: "render", design_id: design.id, plain, drawn, prompt: renderPrompt(design), aspect: renderAspect(design.base), provider: provider || undefined,
          ...(mask ? { mask } : {}) },
      });
      if (error) {
        const j = await fnError(error);
        if (j.code === "setup") setSetup(true);
        setErr(j.error || "The AI render didn't work. Your drawing is untouched. Try again in a moment.");
      } else if (data && data.render) {
        const r = keepInside ? await keepToSpray(data.render, plain) : data.render;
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
  async function keepToSpray(r, plain) {
    try {
      const [ai, photo] = await Promise.all([loadImage(r.url), loadImage(plain)]);
      const { canvas } = trimToSpray(ai, photo, design.data, design.base, photo.naturalWidth, photo.naturalHeight);
      const blob = await toBlob(canvas, "image/jpeg", 0.92);
      const path = r.path.replace(/\.\w+$/, "") + "-kept.jpg";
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
  async function shownPicture() { return renderWithOverlay(urls[shown.path], design, opts); }
  async function download() {
    setBusy("download"); setErr(""); setMsg("");
    try { const r = await saveFile(await toBlob(await shownPicture(), "image/jpeg", 0.92), fileName(design, "render", "jpg")); if (r === "downloaded") setMsg("Downloaded."); }
    catch (e) { setErr(e.message || "Couldn't make the picture."); }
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

  const shown = (list || []).find((r) => r.id === showId) || (list || [])[0] || null;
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
    const thumb = shown && urls[shown.path];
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
            <b>Rendering{provider && status && (status.providers || []).length > 1 ? ` with ${PROVIDER_LABEL[provider]}` : ""}&hellip; about 20 seconds</b>
            <span className="muted small">{secs}s · your drawing stays exactly as it is</span>
          </div>
        ) : shown ? (
          <figure className="dr-main">
            {urls[shown.path]
              ? <RenderOverlay src={urls[shown.path]} alt="AI picture of the property with the sprinkler system" data={design.data} base={design.base}
                  labels={opts.labels} coverage={opts.coverage} dry={opts.dry} onMoveLabel={moveLabel} />
              : <div className="dr-img-wait"><Loader2 className="spin" /></div>}
            <div className="dr-toggles" role="group" aria-label="Show on the picture">
              <button className={opts.labels ? "on" : ""} aria-pressed={opts.labels} onClick={() => setOpt("labels")} data-act="labels"><Tag size={14} /> Labels</button>
              <button className={opts.coverage ? "on" : ""} aria-pressed={opts.coverage} onClick={() => setOpt("coverage")} data-act="coverage"><Droplets size={14} /> Coverage</button>
              {hasDry && <button className={opts.dry ? "on" : ""} aria-pressed={opts.dry} onClick={() => setOpt("dry")} data-act="show-dry"><Ban size={14} /> Areas</button>}
              {opts.labels && <span className="muted small">Drag a label to move it.</span>}
            </div>
            <ZoneLegend data={design.data} />
            <figcaption>{NOTE}{madeBy(shown.model) ? ` Made with ${madeBy(shown.model)}.` : ""}{/-kept\.jpg$/.test(shown.path) ? <span className="dr-kept" data-act="kept-note"><Scissors size={12} /> Kept inside the spray areas</span> : null}</figcaption>
            <div className="dr-acts">
              {design.chosen_render_id === shown.id
                ? <span className="dr-chosen"><Check size={15} /> Shown to the client</span>
                : <button className="primary-sm" onClick={() => choose(shown)} disabled={!!busy}>{busy === `choose-${shown.id}` ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Use this one</button>}
              <button className="ghost-sm" onClick={render} disabled={!!busy || notReady || left === 0}><RotateCcw size={15} /> Try again</button>
              <button className="ghost-sm danger" onClick={() => remove(shown)} disabled={!!busy}>{busy === `del-${shown.id}` ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} Delete</button>
            </div>
            <div className="dr-acts dr-out">
              <button className="ghost-sm" onClick={download} disabled={!!busy || !urls[shown.path]} data-act="download">{busy === "download" ? <Loader2 size={15} className="spin" /> : <Download size={15} />} Download</button>
              {onClient
                ? <span className="dr-chosen" data-act="on-client"><Check size={15} /> On {client ? `${client.split(" ")[0]}'s` : "the client's"} designs</span>
                : <button className="ghost-sm" onClick={toClient} disabled={!!busy || !urls[shown.path]} data-act="save">{busy === "save" ? <Loader2 size={15} className="spin" /> : <UserCheck size={15} />} Add to client&rsquo;s designs</button>}
              {design.customer_id && <button className="ghost-sm" onClick={() => setQuoteOpen(true)} disabled={!!busy || !urls[shown.path]} data-act="quote"><FileText size={15} /> Add to quote</button>}
              <button className="primary-sm" onClick={() => setSheetOpen(true)} disabled={!!busy || !urls[shown.path]} data-act="sheet"><FileImage size={15} /> Make plan sheet</button>
            </div>
            {msg && <p className="auth-msg ok"><Check size={15} /> {msg}</p>}
          </figure>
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

        {(list || []).length > 1 && (
          <div className="dr-strip" aria-label="Earlier renders">
            {list.map((r) => (
              <button key={r.id} className={`${shown && shown.id === r.id ? "on" : ""}${design.chosen_render_id === r.id ? " chosen" : ""}`} onClick={() => setShowId(r.id)}
                aria-label={`${madeBy(r.model) || "Render"} from ${new Date(r.created_at).toLocaleString()}`}>
                {urls[r.path] ? <img src={urls[r.path]} alt="" /> : <span />}
                {madeBy(r.model) && <em>{madeBy(r.model) === "ChatGPT" ? "GPT" : "G"}</em>}
                {design.chosen_render_id === r.id && <i><Check size={11} /></i>}
              </button>
            ))}
          </div>
        )}
        {left != null && <p className="muted small dr-left">{left} AI render{left === 1 ? "" : "s"} left today for your company.</p>}
      </div>
      {quoteOpen && shown && urls[shown.path] && (
        <AddToQuote account={account} design={design} clientName={client} onClose={() => setQuoteOpen(false)}
          getBlob={async () => toBlob(await shownPicture(), "image/jpeg", 0.9)} />
      )}
      {sheetOpen && shown && urls[shown.path] && (
        <PlanSheet account={account} design={design} renderUrl={urls[shown.path]} client={client} address={address} opts={opts}
          onSaved={(path) => onSheet(path)} onClose={() => setSheetOpen(false)} />
      )}
    </div>,
    document.body,
  );
}
