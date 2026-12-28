"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Sparkles, RotateCcw, Check, Trash2, ChevronsLeftRight, Minus, Plus, ListChecks, Pencil, ChevronLeft, ChevronRight, PenLine } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { renderAspect, renderUrls, baseImageUrl } from "@/lib/designs";
import { loadImage } from "@/lib/designSheet";
import { setupMsg } from "@/lib/dbUpdates";
import { changesText } from "@/lib/studioChange";
import { STUDIOS, TIMES, VARIANTS, studioPrompt, studioCounts, checkSig, checkSummary, isStepSet } from "@/lib/studios";
import { studioGuide, studioMap } from "@/lib/studioDraw";
import RenderChange from "@/components/designs/RenderChange";

const MAX_SIDE = 1600;
async function fnError(error) {
  try { const j = await error.context.json(); return j || {}; } catch { return { error: error.message || "Something went wrong." }; }
}
// a picture as a JPEG data URL, at most MAX_SIDE pixels
function jpeg(canvasOrImg) {
  const W = canvasOrImg.naturalWidth || canvasOrImg.width, H = canvasOrImg.naturalHeight || canvasOrImg.height;
  const k = Math.min(1, MAX_SIDE / Math.max(W, H));
  const c = document.createElement("canvas");
  c.width = Math.round(W * k); c.height = Math.round(H * k);
  c.getContext("2d").drawImage(canvasOrImg, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.88);
}

// The AI makes 3 takes on the drawn plan. Pick one, try again (all 3, or just one), compare with the photo.
export default function StudioRender({ account, design, imgUrl, kind, onData, onChosen, onClose, autoStart = false }) {
  const S = STUDIOS[kind];
  const data = design.data;
  const meta = data.renders || {};
  const [list, setList] = useState(null); // design_renders rows, newest first
  const [urls, setUrls] = useState({});
  const [status, setStatus] = useState(null);
  const [slots, setSlots] = useState({}); // variant key → { busy, error } for the batch being made
  const [batch, setBatch] = useState(data.lastBatch || null);
  const [err, setErr] = useState("");
  const [viewing, setViewing] = useState(null); // a render row
  const [changing, setChanging] = useState(null); // render id: "Change this render" is open on it
  const [chosen, setChosen] = useState(design.chosen_render_id || null);
  const [secs, setSecs] = useState(0);
  const [checking, setChecking] = useState(false); // "Check before the AI starts"
  const checked = !!(data.check && data.check.sig === checkSig(design)); // Done, and nothing changed since
  const tick = useRef(null);
  const busy = Object.values(slots).some((s) => s && s.busy);
  const left = status ? Math.max(0, (status.limit || 30) - (status.used || 0)) : null;
  const time = data.time || S.defaultTime || "day";

  useEffect(() => {
    let live = true;
    (async () => {
      const { data: rows, error } = await supabase.from("design_renders").select("*").eq("design_id", design.id).order("created_at", { ascending: false }).limit(30);
      if (!live) return;
      if (error) { setErr(/design_renders|schema cache|does not exist/.test(error.message) ? setupMsg("058") : error.message); setList([]); return; }
      setList(rows || []);
      setUrls(await renderUrls((rows || []).map((r) => r.path)));
    })();
    supabase.functions.invoke("design-render", { body: { action: "status" } }).then(({ data: st, error }) => setStatus(error ? { configured: false, unreachable: true, used: 0, limit: 30 } : st));
    return () => { live = false; clearInterval(tick.current); };
  }, [design.id]);

  // the cards: the newest render of each option in this batch; everything else is an earlier render
  const inBatch = (list || []).filter((r) => batch && meta[r.id] && meta[r.id].batch === batch && !meta[r.id].from);
  const byVariant = {};
  for (const r of inBatch) if (!byVariant[meta[r.id].variant]) byVariant[meta[r.id].variant] = r; // list is newest first
  const shownIds = new Set(Object.values(byVariant).map((r) => r.id));
  const older = (list || []).filter((r) => !shownIds.has(r.id));

  // the photo and the guide (the photo with the plan drawn on it, numbered)
  // From a pencil drawing: the guide is the drawing; image 1 is the photo of the yard when there is one, else the drawing
  const yardPhoto = data.sketch && data.sketch.photo ? data.sketch.photo : null;
  async function pictures() {
    const img = await loadImage(imgUrl);
    const guide = await studioGuide(img, data, design.base, kind);
    // image 3, the flat colour map, only once the AI server knows about it (older servers take two pictures)
    const map = status && status.takes_map ? jpeg(await studioMap(data, design.base, kind, img.naturalWidth || img.width, img.naturalHeight || img.height)) : null;
    const first = yardPhoto ? await loadImage(await baseImageUrl({ source: "photo", path: yardPhoto.path })) : img;
    return { plain: jpeg(first), drawn: jpeg(guide), map };
  }
  const aspect = yardPhoto && yardPhoto.w ? renderAspect({ w: yardPhoto.w, h: yardPhoto.h }) : renderAspect(design.base);
  // opened from "Render design" (Start from a drawing): start straight away
  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current || !status || status.configured === false || list === null) return;
    started.current = true;
    if ((list || []).length) return; // already rendered once
    if (checked) make(); else setChecking(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, status, list]);

  async function one(v, pics, batchId) {
    setSlots((s) => ({ ...s, [v.key]: { busy: true } }));
    const { data: res, error } = await supabase.functions.invoke("design-render", {
      body: { action: "render", design_id: design.id, plain: pics.plain, drawn: pics.drawn, ...(pics.map ? { map: pics.map } : {}), prompt: studioPrompt(design, v, { time, map: !!pics.map }), aspect },
    });
    if (error || !res || !res.render) {
      const j = error ? await fnError(error) : {};
      setSlots((s) => ({ ...s, [v.key]: { error: j.error || "This one didn't work. Try it again." } }));
      if (j.code === "limit") setStatus((st) => (st ? { ...st, used: st.limit } : st));
      return null;
    }
    const r = res.render;
    setList((l) => [r, ...(l || [])]);
    setUrls((u) => ({ ...u, [r.path]: r.url }));
    onData((d) => ({ ...d, renders: { ...(d.renders || {}), [r.id]: { variant: v.key, batch: batchId, time } }, lastBatch: batchId }));
    setStatus((st) => (st ? { ...st, used: (st.used || 0) + 1 } : st));
    setSlots((s) => ({ ...s, [v.key]: null }));
    return r;
  }

  async function make(which = VARIANTS) {
    setErr("");
    if (!(data.shapes || []).length) { setErr("Draw something on the photo first: pick a tool under the picture."); return; }
    let pics;
    try { pics = await pictures(); } catch { setErr("Couldn't read the photo to send it. Reload the design and try again."); return; }
    const batchId = which.length === VARIANTS.length || !batch ? `${Date.now()}` : batch;
    setBatch(batchId);
    setSecs(0); clearInterval(tick.current); tick.current = setInterval(() => setSecs((x) => x + 1), 1000);
    const room = left == null ? which.length : Math.min(which.length, left);
    if (room < which.length) setErr(room ? `Only ${room} AI ${room === 1 ? "render" : "renders"} left today, so making ${room}.` : "No AI renders left today. Try again tomorrow.");
    await Promise.all(which.slice(0, room).map((v) => one(v, pics, batchId)));
    clearInterval(tick.current);
  }

  async function choose(r) {
    const { error } = await supabase.from("designs").update({ chosen_render_id: r.id }).eq("id", design.id);
    if (error) { setErr(error.message); return; }
    await supabase.from("design_renders").update({ chosen: false }).eq("design_id", design.id).neq("id", r.id);
    await supabase.from("design_renders").update({ chosen: true }).eq("id", r.id);
    setChosen(r.id); onChosen(r.id);
  }
  async function remove(r) {
    const { error } = await supabase.from("design_renders").delete().eq("id", r.id);
    if (error) { setErr(error.message); return; }
    await supabase.storage.from("property-photos").remove([r.path]);
    setList((l) => l.filter((x) => x.id !== r.id));
    if (chosen === r.id) { await supabase.from("designs").update({ chosen_render_id: null }).eq("id", design.id); setChosen(null); onChosen(null); }
    if (viewing && viewing.id === r.id) setViewing(null);
  }

  const label = (r) => { const m = meta[r.id]; if (m && m.from) return "Changed render"; const v = m && VARIANTS.find((x) => x.key === m.variant); return v ? v.label : "AI render"; };

  return createPortal(
    <div className="dash-overlay st-overlay" onClick={() => !busy && onClose()}>
      <div className="dash-sheet glass st-render" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="AI render" data-act="st-render">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close" data-act="st-render-x"><X size={22} /></button>
        <h2><Sparkles size={18} style={{ verticalAlign: -3 }} /> AI render · 3 options</h2>
        <p className="muted small">The AI builds your plan into the photo three ways. Pick the one you like for the client.</p>

        <div className="st-style">
          <span className="muted small">Time of day</span>
          <div className="eqp-chips">
            {Object.entries(TIMES).filter(([k]) => kind !== "christmas" || k !== "golden").map(([k, l]) => (
              <button key={k} className={`eqp-chip${time === k ? " on" : ""}`} onClick={() => onData((d) => ({ ...d, time: k }))} data-act={`st-time-${k}`}>{l}</button>
            ))}
          </div>
        </div>
        <label className="st-note"><span className="muted small">Notes for the AI</span>
          <textarea rows={2} value={data.notes || ""} onChange={(e) => onData((d) => ({ ...d, notes: e.target.value.slice(0, 600) }))}
            placeholder={kind === "christmas" ? "e.g. classic warm look, keep the porch lights on" : "e.g. modern look, keep the big maple"} data-act="st-notes" style={{ fontSize: 16 }} />
        </label>

        {checked && !checking && (
          <div className="cc-sum panel" data-act="cc-summary">
            <div className="cc-sum-head"><b><Check size={15} /> Checked</b><button className="qb-mini" onClick={() => setChecking(true)} data-act="cc-edit"><Pencil size={13} /> Edit</button></div>
            <ul>{checkSummary(design).map((l) => <li key={l}>{l}</li>)}</ul>
          </div>
        )}
        <div className="st-go">
          <button className="primary-sm" onClick={() => { setErr(""); if (!(data.shapes || []).length) { setErr("Draw something on the photo first: pick a tool under the picture."); return; } if (checked) make(); else setChecking(true); }} disabled={busy || checking || !status || status.configured === false || left === 0} data-act="st-make">
            {busy ? <Loader2 size={15} className="spin" /> : inBatch.length ? <RotateCcw size={15} /> : <Sparkles size={15} />} {inBatch.length ? "Try again (3 new)" : "Make 3 options"}
          </button>
          <span className="muted small" data-act="st-uses">{!status ? "Checking…" : status.configured === false ? (status.unreachable ? "Can't reach the AI right now." : "AI render isn't set up yet.") : `Uses 3 AI renders · ${left} left today`}</span>
        </div>
        {checking && (
          <CountCheck design={design} kind={kind} onData={onData} onBack={() => setChecking(false)}
            onDone={() => { onData((d) => ({ ...d, check: { sig: checkSig({ ...design, data: d }), at: new Date().toISOString() } })); setChecking(false); }} />
        )}
        {busy && <p className="muted small st-progress" data-act="st-progress"><Loader2 size={14} className="spin" /> The AI is building your plan… {secs}s (usually 20–60s)</p>}
        {err && <p className="auth-msg" data-act="st-err">{err}</p>}

        {(batch || busy) && (
          <div className="st-cards" data-act="st-cards">
            {VARIANTS.map((v) => {
              const r = byVariant[v.key], slot = slots[v.key];
              return (
                <div key={v.key} className={`st-card${r && chosen === r.id ? " chosen" : ""}`} data-act={`st-card-${v.key}`} data-rid={r ? r.id : ""}>
                  <div className="st-card-img" style={{ aspectRatio: `${design.base.w} / ${design.base.h}` }}>
                    {slot && slot.busy ? <span className="st-wait"><Loader2 className="spin" /></span>
                      : r && urls[r.path] ? <button onClick={() => setViewing(r)} aria-label={`Open ${v.label}`} data-act="st-open"><img src={urls[r.path]} alt={v.label} /></button>
                        : <span className="st-wait muted small">{slot && slot.error ? slot.error : "Not made"}</span>}
                  </div>
                  <b>{v.label}</b>
                  <div className="st-card-btns">
                    {r && (chosen === r.id
                      ? <span className="dr-chosen" data-act="st-chosen"><Check size={14} /> Chosen</span>
                      : <button className="primary-sm" onClick={() => choose(r)} data-act="st-use"><Check size={14} /> Use this one</button>)}
                    {r && chosen === r.id && <button className="ghost-sm" onClick={() => setChanging(r.id)} disabled={busy} data-act="st-change"><PenLine size={14} /> Change this render</button>}
                    <button className="ghost-sm" onClick={() => make([v])} disabled={busy || left === 0} data-act="st-again-one"><RotateCcw size={14} /> {r ? "Try again" : "Retry"}</button>
                    {r && <button className="icon-plain del" onClick={() => remove(r)} aria-label="Delete" data-act="st-del-render"><Trash2 size={16} /></button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {chosen && !shownIds.has(chosen) && (list || []).some((r) => r.id === chosen) && (
          <div className="st-chosen-row" data-act="st-chosen-row">
            {(() => { const r = list.find((x) => x.id === chosen); return urls[r.path] ? <img src={urls[r.path]} alt="" /> : null; })()}
            <span><b>Your chosen render</b><br /><em className="muted small">{meta[chosen] && meta[chosen].from ? `Changed: ${changesText(meta[chosen].marks)}` : label(list.find((x) => x.id === chosen))}</em></span>
            <button className="ghost-sm" onClick={() => setChanging(chosen)} disabled={busy} data-act="st-change"><PenLine size={14} /> Change this render</button>
          </div>
        )}
        {older.length > 0 && (
          <>
            <h3 className="eq-h">Earlier renders</h3>
            <div className="dr-strip st-history" data-act="st-history">
              {older.map((r) => (
                <button key={r.id} className={chosen === r.id ? "chosen" : ""} onClick={() => setViewing(r)} data-act="st-hist">
                  {urls[r.path] ? <img src={urls[r.path]} alt="" /> : <Loader2 className="spin" size={14} />}
                  {chosen === r.id && <i><Check size={11} /></i>}
                </button>
              ))}
            </div>
          </>
        )}
        {list === null && <Loader2 className="spin" />}
      </div>

      {viewing && (
        <BeforeAfter before={imgUrl} after={urls[viewing.path]} title={label(viewing)} chosen={chosen === viewing.id}
          onUse={() => choose(viewing)} onDelete={() => remove(viewing)} onClose={() => setViewing(null)}
          onChange={() => { setChanging(viewing.id); setViewing(null); }} />
      )}
      {changing && (
        <RenderChange design={design} kind={kind} startId={changing} list={list} urls={urls} meta={meta} status={status} setStatus={setStatus} chosen={chosen}
          onAdd={(r) => { setList((l) => [r, ...(l || [])]); setUrls((u) => ({ ...u, [r.path]: r.url })); }}
          onData={onData} onChoose={choose} onClose={() => setChanging(null)} BeforeAfter={BeforeAfter} />
      )}
    </div>,
    document.body,
  );
}

// Before the AI starts: 1) how many of each (never below what's drawn; 0 means "none, do not add any"),
// 2) the details the AI needs for each, 3) Done. The AI only starts from "Make 3 options".
function CountCheck({ design, kind, onData, onBack, onDone }) {
  const rows = studioCounts(design);
  const on = rows.filter((r) => r.want > 0);
  const off = rows.filter((r) => r.want === 0);
  const cards = on.filter((r) => (r.tool.styles || []).length);
  const [step, setStep] = useState("count");
  const [card, setCard] = useState(0);
  const [wide, setWide] = useState(false);
  const box = useRef(null);
  useEffect(() => { if (box.current && box.current.scrollIntoView) box.current.scrollIntoView({ block: "start", behavior: "smooth" }); }, [step, card]);
  useEffect(() => { const m = window.matchMedia("(min-width: 720px)"); const f = () => setWide(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const set = (key, n) => onData((d) => ({ ...d, counts: { ...(d.counts || {}), [key]: n } }));

  if (step === "details" && cards.length) {
    const shown = wide ? cards : [cards[Math.min(card, cards.length - 1)]];
    const last = wide || card >= cards.length - 1;
    return (
      <div className="cc panel" data-act="count-check" data-step="details" ref={box}>
        <h3><ListChecks size={17} /> Details for the AI</h3>
        <p className="muted small">{wide ? "Pick what each one should be." : `${Math.min(card, cards.length - 1) + 1} of ${cards.length}`}</p>
        <div className={`cc-cards${wide ? " wide" : ""}`}>
          {shown.map((r) => <DetailCard key={r.key} row={r} design={design} kind={kind} onData={onData} />)}
        </div>
        <div className="cc-go">
          <button className="ghost-sm" onClick={() => (!wide && card > 0 ? setCard(card - 1) : setStep("count"))} data-act="cc-prev"><ChevronLeft size={15} /> Back</button>
          {last
            ? <button className="primary-sm" onClick={onDone} data-act="cc-done"><Check size={15} /> Done</button>
            : <button className="primary-sm" onClick={() => setCard(card + 1)} data-act="cc-card-next">Next <ChevronRight size={15} /></button>}
        </div>
      </div>
    );
  }

  const row = (r) => (
    <li key={r.key} className="cc-row" data-act={`cc-${r.key}`}>
      <span className="grow"><b>{r.label}</b>{r.drawn ? <small className="muted"> {r.drawn} drawn{r.want > r.drawn ? `, +${r.want - r.drawn} more` : ""}</small> : r.want ? <small className="muted"> not drawn, the AI places them</small> : null}</span>
      <button className="cc-step" onClick={() => set(r.key, r.want - 1)} disabled={r.want <= r.drawn} aria-label={`Fewer ${r.label}`} data-act="cc-minus"><Minus size={15} /></button>
      <em className="cc-n" data-act="cc-n">{r.want}</em>
      <button className="cc-step" onClick={() => set(r.key, r.want + 1)} aria-label={`More ${r.label}`} data-act="cc-plus"><Plus size={15} /></button>
    </li>
  );
  return (
    <div className="cc panel" data-act="count-check" data-step="count" ref={box}>
      <h3><ListChecks size={17} /> Check before the AI starts</h3>
      <p className="muted small">How many of each? The AI builds exactly these, and nothing else. Tap + if you want more than you drew.</p>
      <ul className="cc-list">{on.map(row)}</ul>
      {off.length > 0 && (
        <>
          <p className="muted small cc-none-h">Not on the plan: the AI won&rsquo;t add any of these</p>
          <div className="cc-none" data-act="cc-none">
            {off.map((r) => <button key={r.key} onClick={() => set(r.key, 1)} data-act={`cc-add-${r.key}`}><Plus size={13} /> {r.label}</button>)}
          </div>
        </>
      )}
      <div className="cc-go">
        <button className="ghost-sm" onClick={onBack} data-act="cc-back">Back</button>
        {cards.length
          ? <button className="primary-sm" onClick={() => { setCard(0); setStep("details"); }} data-act="cc-next">Next: details <ChevronRight size={15} /></button>
          : <button className="primary-sm" onClick={onDone} data-act="cc-done"><Check size={15} /> Done</button>}
      </div>
    </div>
  );
}

// One kind of thing: its options, for all of them at once ("Same for all") or each one on its own.
function DetailCard({ row, design, kind, onData }) {
  const t = row.tool;
  const shapes = (design.data.shapes || []).filter((x) => x.tool === row.key);
  const entries = [
    ...shapes.map((x, i) => ({ id: x.id, name: `${t.label} ${i + 1}`, sub: `item ${design.data.shapes.indexOf(x) + 1} on the plan${isStepSet(x) ? ` · ${x.lines.length} ${x.lines.length === 1 ? "step" : "steps"} drawn` : ""}`, style: x.style || {}, set: isStepSet(x) })),
    ...row.extras.map((e, i) => ({ extra: i, name: `Added ${t.label.toLowerCase()} ${i + 1}`, sub: "the AI places it", style: ((design.data.extras || {})[row.key] || [])[i] || {} })),
  ];
  const full = (st) => Object.fromEntries(t.styles.filter((o) => o.key !== "count" || !shapes.some(isStepSet)).map((o) => [o.key, st[o.key] || o.options[0]]));
  const same = entries.every((e) => JSON.stringify(full(e.style)) === JSON.stringify(full(entries[0].style)));
  const [each, setEach] = useState(!same);
  const setOne = (e, k, v) => onData((d) => {
    if (e.id) return { ...d, shapes: d.shapes.map((x) => (x.id === e.id ? { ...x, style: { ...full(x.style || {}), [k]: v } } : x)) };
    const list = [...(((d.extras || {})[row.key]) || [])];
    while (list.length <= e.extra) list.push({});
    list[e.extra] = { ...full(list[e.extra] || {}), [k]: v };
    return { ...d, extras: { ...(d.extras || {}), [row.key]: list } };
  });
  const setAll = (k, v) => onData((d) => {
    const list = [...(((d.extras || {})[row.key]) || [])];
    for (let i = 0; i < row.extras.length; i++) list[i] = { ...full(list[i] || {}), [k]: v };
    return { ...d, shapes: d.shapes.map((x) => (x.tool === row.key ? { ...x, style: { ...full(x.style || {}), [k]: v } } : x)), extras: { ...(d.extras || {}), [row.key]: list } };
  });
  const defaulted = (st) => t.styles.some((o) => !st[o.key] && !(o.key === "count" && shapes.some(isStepSet)));
  // a drawn set of steps gets its number of steps from the lines, so that option is hidden for it
  const opts = (sets) => t.styles.filter((o) => !(sets && o.key === "count"));
  const editor = (st, onPick, scope, sets) => opts(sets).map((o) => (
    <div key={o.key} className="st-style">
      <span className="muted small">{o.label}</span>
      <div className="eqp-chips">
        {o.options.map((v) => (
          <button key={v} className={`eqp-chip${(st[o.key] || o.options[0]) === v ? " on" : ""}`} onClick={() => onPick(o.key, v)}
            data-act={`cc-opt-${scope}-${o.key}-${v.replace(/[^\w]+/g, "-")}`}>{v}</button>
        ))}
      </div>
    </div>
  ));
  return (
    <section className="cc-card" data-act={`cc-card-${row.key}`}>
      <div className="cc-card-head">
        <b>{row.label} <em>· {row.want}</em></b>
        {entries.length > 1 && (
          <div className="cc-mode" role="tablist">
            <button className={each ? "" : "on"} onClick={() => setEach(false)} data-act="cc-mode-same">Same for all {entries.length}</button>
            <button className={each ? "on" : ""} onClick={() => setEach(true)} data-act="cc-mode-each">Each one</button>
          </div>
        )}
      </div>
      {!each || entries.length === 1 ? (
        <>
          {entries.some((e) => defaulted(e.style)) && <span className="cc-default" data-act="cc-default">using default where not picked</span>}
          {!same && entries.length > 1 && <p className="muted small">They&rsquo;re different now. Picking here sets every one.</p>}
          {editor(entries[0].style, (k, v) => (entries.length === 1 ? setOne(entries[0], k, v) : setAll(k, v)), "all", entries.some((e) => e.set))}
        </>
      ) : entries.map((e, i) => (
        <div key={e.id || `x${e.extra}`} className="cc-each" data-act={`cc-entry-${i}`}>
          <b>{e.name}</b> <small className="muted">· {e.sub}</small>{defaulted(e.style) && <span className="cc-default"> using default</span>}
          {editor(e.style, (k, v) => setOne(e, k, v), `e${i}`, e.set)}
        </div>
      ))}
    </section>
  );
}

// Full screen: drag the handle to compare the photo (left) with the AI render (right).
export function BeforeAfter({ before, after, title, chosen, onUse, onDelete, onClose, onChange }) {
  const [at, setAt] = useState(50);
  const box = useRef(null);
  const drag = (e) => {
    const r = box.current.getBoundingClientRect();
    setAt(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div className="sv st-ba" role="dialog" aria-label={`${title}: before and after`} onClick={(e) => { e.stopPropagation(); onClose(); }} data-act="st-ba">
      <button className="sf-round sv-x" onClick={onClose} aria-label="Close" data-act="st-ba-x"><X size={22} /></button>
      <div className="sv-body" onClick={(e) => e.stopPropagation()}>
        <div className="st-ba-box" ref={box} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => { if (e.buttons || e.pointerType === "touch") drag(e); }}>
          <img src={after} alt="After" draggable={false} />
          <div className="st-ba-before" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}><img src={before} alt="Before" draggable={false} /></div>
          <div className="st-ba-line" style={{ left: `${at}%` }}><span><ChevronsLeftRight size={16} /></span></div>
          <em className="st-ba-tag l">Before</em><em className="st-ba-tag r">After</em>
        </div>
        <input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Before and after" data-act="st-ba-slider" className="st-ba-range" />
      </div>
      <div className="sv-nav st-ba-btns" onClick={(e) => e.stopPropagation()}>
        <span>{title}</span>
        {chosen ? <span className="dr-chosen"><Check size={14} /> Chosen</span> : <button className="primary-sm" onClick={onUse} data-act="st-ba-use"><Check size={14} /> Use this one</button>}
        {onChange && <button className="ghost-sm" onClick={onChange} data-act="st-ba-change"><PenLine size={14} /> Change this render</button>}
        {onDelete && <button className="icon-plain del" onClick={onDelete} aria-label="Delete" data-act="st-ba-del"><Trash2 size={16} /></button>}
      </div>
    </div>
  );
}
