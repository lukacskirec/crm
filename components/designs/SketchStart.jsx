"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X, Loader2, Camera, Upload, Plus, ChevronLeft, Check, Sparkles, PencilLine, RotateCcw, Trash2, Image as ImageIcon } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { STUDIOS, blankStudioData, checkSig, toolOf } from "@/lib/studios";
import { createDesign, photoBase } from "@/lib/designs";
import { parseSketch, filePages, nameOf, toolForName, followUps, matchTyped, toShape, ALL_NAMES, writtenStyle } from "@/lib/sketch";
import { centroid, midpoint } from "@/lib/studioDraw";

async function fnError(error) {
  try { const j = await error.context.json(); return j || {}; } catch { return { error: error.message || "Something went wrong." }; }
}
const b64 = (url) => String(url).replace(/^data:image\/\w+;base64,/, "");
const pinAt = (o) => (o.pts.length >= 3 && o.form === "area" ? centroid(o.pts) : o.pts.length >= 2 ? midpoint(o.pts) : o.pts[0]);
const P = (pts) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
const YARDS = [["back", "Backyard"], ["front", "Front yard"]];

// The drawing with numbered pins. current: the object being asked about (highlighted).
function Drawing({ page, answers, current, onPin }) {
  const u = Math.max(page.w, page.h) / 100;
  return (
    <div className="sk-draw" style={{ aspectRatio: `${page.w} / ${page.h}` }}>
      <img src={page.url} alt="Your drawing" draggable={false} />
      <svg viewBox={`0 0 ${page.w} ${page.h}`} preserveAspectRatio="none" aria-hidden="true">
        {page.read && page.read.objects.map((o) => {
          const on = current === o.id;
          const a = answers[`${page.id}:${o.id}`];
          const col = on ? "#f59e0b" : a ? (a.ignore ? "#94a3b8" : "#22c55e") : "#3b82f6";
          return (
            <g key={o.id} opacity={current && !on ? 0.55 : 1}>
              {o.pts.length >= 2 && (o.form === "area" && o.pts.length >= 3
                ? <polygon points={P(o.pts)} fill={col} fillOpacity={on ? 0.28 : 0.12} stroke={col} strokeWidth={(on ? 0.7 : 0.4) * u} strokeLinejoin="round" />
                : <polyline points={P(o.pts)} fill="none" stroke={col} strokeWidth={(on ? 0.9 : 0.5) * u} strokeLinecap="round" />)}
            </g>
          );
        })}
      </svg>
      {page.read && page.read.objects.map((o, i) => {
        const [x, y] = pinAt(o);
        const a = answers[`${page.id}:${o.id}`];
        return (
          <button type="button" key={o.id} className={`sk-pin${current === o.id ? " on" : ""}${a ? (a.ignore ? " ign" : " done") : ""}`} style={{ left: `${(x / page.w) * 100}%`, top: `${(y / page.h) * 100}%` }}
            onClick={onPin ? () => onPin(o) : undefined} tabIndex={onPin ? 0 : -1} aria-label={`Item ${i + 1}`} data-act="sk-pin">{i + 1}</button>
        );
      })}
    </div>
  );
}

// Start from a drawing: photos or a PDF of a pencil plan → the AI reads it → confirm each thing → render.
export default function SketchStart({ account, client, site, kind: kindIn, name, from, onClose }) {
  const router = useRouter();
  const kind = kindIn && kindIn !== "sprinkler" ? kindIn : "landscape";
  const [pages, setPages] = useState([]); // { id, url, blob, w, h, read, error, yard, photo: { file, url } }
  const [step, setStep] = useState("pick"); // pick → reading → ask → summary → making
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [answers, setAnswers] = useState({});
  const [at, setAt] = useState(0); // which object in the walk-through
  const [phase, setPhase] = useState("name"); // name | typed | follow
  const [typed, setTyped] = useState("");
  const [editOne, setEditOne] = useState(false); // came from Edit on the summary: back there after this one
  const [extras, setExtras] = useState(false);
  const cam = useRef(null), up = useRef(null), retake = useRef(null), photoIn = useRef(null);
  const retakeFor = useRef(null), photoFor = useRef(null);
  const cloud = account && account.mode === "cloud";

  const queue = useMemo(() => pages.filter((p) => p.read && p.read.readable).flatMap((p) => p.read.objects.map((o, i) => ({ page: p, obj: o, n: i + 1 }))), [pages]);
  const cur = queue[at] || null;
  const key = cur ? `${cur.page.id}:${cur.obj.id}` : "";
  const ans = answers[key] || null;
  const bad = pages.filter((p) => p.read && !p.read.readable || p.error);

  // keep the page from scrolling behind the full-screen flow
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);

  async function addFiles(e, replaceId = null) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setBusy("files"); setErr("");
    try {
      const got = [];
      for (const f of files) got.push(...(await filePages(f)));
      if (replaceId) {
        setPages((ps) => ps.map((p) => (p.id === replaceId ? { ...got[0], yard: p.yard } : p)));
        if (step !== "pick") await readAll(pages.map((p) => (p.id === replaceId ? { ...got[0], yard: p.yard } : p)), [got[0].id]);
      } else setPages((ps) => [...ps, ...got].slice(0, 8));
    } catch (x) { setErr(x.message || "Couldn't use that file."); }
    setBusy("");
  }

  async function readOne(p) {
    const { data, error } = await supabase.functions.invoke("design-render", { body: { action: "read_sketch", plain: b64(p.url) } });
    if (error || !data || !data.text) { const j = error ? await fnError(error) : {}; return { ...p, error: j.code === "setup" ? "AI isn't set up yet, so drawings can't be read." : j.error || "The AI didn't answer. Try again." }; }
    const read = parseSketch(data.text, p.w, p.h);
    return { ...p, read, error: "", yard: p.yard || read.yard || "back" };
  }
  async function readAll(list = pages, only = null) {
    setStep("reading"); setErr("");
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (only && !only.includes(p.id) && p.read && p.read.readable) { out.push(p); continue; }
      setBusy(`Reading drawing ${i + 1} of ${list.length}…`);
      out.push(await readOne(p));
    }
    setPages(out); setBusy("");
    const ok = out.filter((p) => p.read && p.read.readable);
    if (out.some((p) => p.error || !p.read || !p.read.readable)) { setStep("problem"); return; }
    if (ok.length) { setAt(0); setPhase("name"); setStep("ask"); }
  }

  // ---------- walk-through ----------
  function answer(a) {
    const next = { ...(answers[key] || {}), ...a };
    setAnswers((s) => ({ ...s, [key]: next }));
    const tool = next.name ? toolForName(kind, next.name) : null;
    if (!next.ignore && tool && followUps(kind, tool).length && phase !== "follow") { setPhase("follow"); return; }
    advance();
  }
  function advance() {
    setPhase("name"); setTyped("");
    if (editOne) { setEditOne(false); setStep("summary"); return; }
    if (at + 1 < queue.length) setAt(at + 1); else setStep("summary");
  }
  function back() {
    setTyped("");
    if (phase !== "name") { setPhase("name"); return; }
    if (editOne) { setEditOne(false); setStep("summary"); return; }
    if (at > 0) setAt(at - 1);
  }
  function skip() { // keep the AI's guess
    if (!answers[key]) setAnswers((s) => ({ ...s, [key]: { name: cur.obj.guess === "other" ? null : cur.obj.guess, typed: cur.obj.guess === "other" ? cur.obj.name : "", skipped: true } }));
    advance();
  }
  function takeTyped() {
    const t = typed.trim();
    if (!t) return;
    const m = matchTyped(t);
    answer(m ? { name: m, typed: "", ignore: false } : { name: null, typed: t.slice(0, 60), ignore: false });
  }
  const setFollow = (k, v) => setAnswers((s) => ({ ...s, [key]: { ...s[key], style: { ...((s[key] || {}).style || {}), [k]: v }, ai: false } }));

  // ---------- make the designs ----------
  async function make(traceOnly = null) {
    setStep("making"); setErr("");
    try {
      const made = [];
      const list = traceOnly ? [traceOnly] : pages.filter((p) => p.read && p.read.readable);
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        setBusy(list.length > 1 ? `Saving drawing ${i + 1} of ${list.length}…` : "Saving your drawing…");
        const base = await photoBase(account, p.blob);
        const photo = !traceOnly && p.photo ? await photoBase(account, p.photo.file) : null;
        const shapes = traceOnly ? [] : p.read.objects.map((o, j) => toShape(kind, o, answers[`${p.id}:${o.id}`] || { name: o.guess === "other" ? null : o.guess, typed: o.guess === "other" ? o.name : "" }, `s${Date.now().toString(36)}${i}${j}`)).filter(Boolean);
        const yardWord = p.yard === "front" ? "front yard" : "backyard";
        const data = { ...blankStudioData(kind), shapes, sketch: { yard: p.yard || "back", photo: photo ? { path: photo.path, w: photo.w, h: photo.h } : null, extras, traced: !!traceOnly, at: new Date().toISOString() } };
        if (!traceOnly) data.check = { sig: checkSig({ base, data }), at: new Date().toISOString() };
        const nm = (name || STUDIOS[kind].defaultName).trim();
        const d = await createDesign(account, {
          customer_id: client.id, property_id: site ? site.id : null, base, data,
          name: list.length > 1 ? `${nm} – ${yardWord}` : nm,
        });
        made.push(d);
      }
      try { localStorage.setItem("crewly_design_kind", kind); } catch { /* private mode */ }
      const qs = new URLSearchParams();
      if (!traceOnly) qs.set("render", "1");
      if (from) qs.set("from", from);
      if (made.length > 1) qs.set("more", String(made.length - 1));
      router.push(`/designs/${made[0].id}${qs.toString() ? `?${qs}` : ""}`);
    } catch (x) {
      console.error("sketch make", x);
      setErr(x.message || "Couldn't save it. Try again.");
      setStep(traceOnly ? "problem" : "summary"); setBusy("");
    }
  }

  const head = (title, sub) => (
    <div className="sk-head">
      {step === "ask" ? <button type="button" className="icon-plain" onClick={back} disabled={at === 0 && phase === "name" && !editOne} aria-label="Back" data-act="sk-back"><ChevronLeft size={22} /></button> : <span />}
      <div className="grow"><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div>
      <button type="button" className="icon-plain" onClick={onClose} disabled={step === "making"} aria-label="Close" data-act="sk-x"><X size={22} /></button>
    </div>
  );

  let body;
  if (!cloud) {
    body = <>{head("Start from a drawing")}<p className="muted">Reading drawings uses the AI, so it needs you signed in to Crewly online.</p></>;
  } else if (step === "pick") {
    body = (
      <>
        {head("Start from a drawing", `For ${client.name}${site && site.label ? ` · ${site.label}` : ""}`)}
        <p className="muted small">Take a photo of a pencil drawing of the yard, or upload a picture or PDF of one. More than one page is fine: each page is its own drawing. The AI reads it, then asks you what each thing is before it renders.</p>
        <div className="dz-new-opts">
          <button type="button" className="dz-opt" onClick={() => cam.current && cam.current.click()} disabled={!!busy} data-act="sk-camera"><Camera size={22} /><b>Take a photo</b><span>Lay the drawing flat in good light</span></button>
          <button type="button" className="dz-opt" onClick={() => up.current && up.current.click()} disabled={!!busy} data-act="sk-upload"><Upload size={22} /><b>Upload picture or PDF</b><span>One or more pages</span></button>
        </div>
        {busy && <p className="muted small"><Loader2 size={14} className="spin" /> Getting the pages ready…</p>}
        {pages.length > 0 && (
          <>
            <ul className="sk-pages" data-act="sk-pages">
              {pages.map((p, i) => (
                <li key={p.id}>
                  <img src={p.url} alt={`Page ${i + 1}`} />
                  <span>Drawing {i + 1}</span>
                  <button type="button" className="icon-plain" onClick={() => setPages((ps) => ps.filter((x) => x.id !== p.id))} aria-label={`Remove drawing ${i + 1}`} data-act="sk-page-x"><Trash2 size={16} /></button>
                </li>
              ))}
            </ul>
            <div className="sk-acts">
              <button type="button" className="ghost-sm" onClick={() => up.current && up.current.click()} disabled={!!busy} data-act="sk-add-page"><Plus size={15} /> Add another page</button>
              <button type="button" className="primary" onClick={() => readAll()} disabled={!!busy} data-act="sk-read"><Sparkles size={17} /> Read my drawing{pages.length > 1 ? "s" : ""}</button>
            </div>
          </>
        )}
      </>
    );
  } else if (step === "reading" || step === "making") {
    body = (
      <>
        {head(step === "making" ? "Setting up your design" : "Reading your drawing")}
        <div className="sk-wait" role="status" data-act="sk-wait"><Loader2 size={28} className="spin" /><b>{busy || "Working…"}</b><span className="muted small">{step === "making" ? "Then the AI renders it." : "Finding each thing drawn on it. Usually 10–30 seconds."}</span></div>
      </>
    );
  } else if (step === "problem") {
    body = (
      <>
        {head("Couldn't read a drawing")}
        {bad.map((p) => (
          <div key={p.id} className="sk-problem panel" data-act="sk-problem">
            <img src={p.url} alt="" />
            <div className="grow">
              <b>Drawing {pages.indexOf(p) + 1}</b>
              <p>{p.error || p.read.problem}</p>
              <div className="sk-acts">
                <button type="button" className="ghost-sm" onClick={() => { retakeFor.current = p.id; retake.current && retake.current.click(); }} data-act="sk-retake"><RotateCcw size={15} /> Retake photo</button>
                <button type="button" className="ghost-sm" onClick={() => make(p)} data-act="sk-trace"><PencilLine size={15} /> Draw over it myself</button>
                {pages.length > 1 && <button type="button" className="ghost-sm" onClick={() => { const left = pages.filter((x) => x.id !== p.id); setPages(left); if (!left.some((x) => !x.read || !x.read.readable || x.error) && left.length) { setAt(0); setStep("ask"); } }} data-act="sk-skip-page">Skip this page</button>}
              </div>
            </div>
          </div>
        ))}
        {!bad.length && <button type="button" className="primary" onClick={() => { setAt(0); setStep("ask"); }}>Continue</button>}
      </>
    );
  } else if (step === "ask" && cur) {
    const o = cur.obj;
    const pageNo = pages.indexOf(cur.page) + 1;
    const choices = [o.guess, ...o.others].filter((k, i, l) => k && k !== "other" && l.indexOf(k) === i).slice(0, 4);
    const tool = ans && ans.name ? toolForName(kind, ans.name) : null;
    const fu = tool ? followUps(kind, tool) : [];
    const pre = tool ? { ...writtenStyle(kind, tool, o), ...((ans && ans.style) || {}) } : {};
    const said = o.text ? ` (it says “${o.text}”)` : "";
    body = (
      <>
        {head(`${at + 1} of ${queue.length}`, pages.filter((p) => p.read && p.read.readable).length > 1 ? `Drawing ${pageNo} of ${pages.length}` : "")}
        <Drawing page={cur.page} answers={answers} current={o.id} />
        <div className="sk-q panel" data-act="sk-q">
          {phase === "name" && (
            <>
              <p className="sk-ask"><span className="st-num">{cur.n}</span> {o.guess === "other" ? `What is this${said}?` : o.sure ? <>I think this is {/^[aeiou]/i.test(nameOf(o.guess)) ? "an" : "a"} <b>{nameOf(o.guess).replace(/ \(keep\)$/, "").toLowerCase()}</b>{said}, is that right?</> : <>Is this {/^[aeiou]/i.test(nameOf(o.guess)) ? "an" : "a"} <b>{nameOf(o.guess).replace(/ \(keep\)$/, "").toLowerCase()}</b>{said}?</>}</p>
              <div className="sk-choices">
                {choices.map((k, i) => (
                  <button type="button" key={k} className={`sk-choice${i === 0 && o.guess !== "other" ? " best" : ""}${ans && ans.name === k && !ans.ignore ? " on" : ""}`} onClick={() => answer({ name: k, typed: "", ignore: false })} data-act={i === 0 && o.guess !== "other" ? "sk-yes" : "sk-choice"}>
                    {i === 0 && o.guess !== "other" && <Check size={15} />} {nameOf(k)}
                  </button>
                ))}
                <button type="button" className="sk-choice" onClick={() => { setTyped(ans && ans.typed ? ans.typed : ""); setPhase("typed"); }} data-act="sk-else">Something else…</button>
                <button type="button" className={`sk-choice ghosty${ans && ans.ignore ? " on" : ""}`} onClick={() => answer({ ignore: true })} data-act="sk-ignore">Ignore this</button>
              </div>
              <div className="sk-nav">
                <button type="button" className="ghost-sm" onClick={back} disabled={at === 0 && !editOne} data-act="sk-prev"><ChevronLeft size={15} /> Back</button>
                <button type="button" className="ghost-sm" onClick={skip} data-act="sk-skip">Skip</button>
              </div>
            </>
          )}
          {phase === "typed" && (
            <>
              <p className="sk-ask"><span className="st-num">{cur.n}</span> What is it?</p>
              <input className="sk-typed" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") takeTyped(); }} placeholder="e.g. playground, shed, pond" autoFocus maxLength={60} data-act="sk-typed" style={{ fontSize: 16 }} />
              {typed.trim().length > 0 && (
                <div className="sk-choices small">
                  {ALL_NAMES.filter((k) => nameOf(k).toLowerCase().includes(typed.trim().toLowerCase())).slice(0, 5).map((k) => (
                    <button type="button" key={k} className="sk-choice" onClick={() => answer({ name: k, typed: "", ignore: false })} data-act="sk-suggest">{nameOf(k)}</button>
                  ))}
                </div>
              )}
              <div className="sk-nav">
                <button type="button" className="ghost-sm" onClick={() => setPhase("name")} data-act="sk-typed-back"><ChevronLeft size={15} /> Back</button>
                <button type="button" className="primary-sm" onClick={takeTyped} disabled={!typed.trim()} data-act="sk-typed-use">Use this</button>
              </div>
            </>
          )}
          {phase === "follow" && tool && (
            <>
              <p className="sk-ask"><span className="st-num">{cur.n}</span> {toolOf(kind, tool).label}: anything to choose? <em className="muted small">(optional)</em></p>
              {fu.map((opt) => (
                <div key={opt.key} className="st-style">
                  <span className="muted small">{opt.label}</span>
                  <div className="eqp-chips">
                    {opt.options.map((v) => (
                      <button type="button" key={v} className={`eqp-chip${pre[opt.key] === v ? " on" : ""}`} onClick={() => setFollow(opt.key, v)} data-act={`sk-opt-${opt.key}`}>{v}</button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="sk-nav">
                <button type="button" className="ghost-sm" onClick={() => { setAnswers((s) => ({ ...s, [key]: { ...s[key], style: {}, ai: true } })); advance(); }} data-act="sk-ai-choose"><Sparkles size={15} /> Let the AI choose</button>
                <button type="button" className="primary-sm" onClick={() => { setAnswers((s) => ({ ...s, [key]: { ...s[key], style: { ...pre, ...((s[key] || {}).style || {}) } } })); advance(); }} data-act="sk-next">Next</button>
              </div>
            </>
          )}
        </div>
      </>
    );
  } else if (step === "summary") {
    const ok = pages.filter((p) => p.read && p.read.readable);
    body = (
      <>
        {head("Check your drawing", "Tap Edit to change anything, then render it.")}
        {ok.map((p, pi) => (
          <section key={p.id} className="sk-sum panel" data-act="sk-summary">
            {ok.length > 1 && <h3>Drawing {pi + 1}</h3>}
            <Drawing page={p} answers={answers} onPin={(o) => { setAt(queue.findIndex((q) => q.page.id === p.id && q.obj.id === o.id)); setPhase("name"); setEditOne(true); setStep("ask"); }} />
            <ul className="sk-rows">
              {p.read.objects.map((o, i) => {
                const a = answers[`${p.id}:${o.id}`] || {};
                const nm = a.ignore ? "Ignored" : a.typed || (a.name ? nameOf(a.name) : o.guess === "other" ? o.name : nameOf(o.guess));
                const st = a.style ? Object.values(a.style).join(", ") : a.ai ? "AI picks the style" : "";
                return (
                  <li key={o.id} className={a.ignore ? "ign" : ""}>
                    <span className="st-num">{i + 1}</span>
                    <span className="grow"><b>{nm}</b>{st && <em className="muted small"> · {st}</em>}{o.size && !a.ignore && !/high|tall/i.test(o.size) && <em className="muted small"> · {o.size}</em>}</span>
                    <button type="button" className="link" onClick={() => { setAt(queue.findIndex((q) => q.page.id === p.id && q.obj.id === o.id)); setPhase("name"); setEditOne(true); setStep("ask"); }} data-act="sk-edit">Edit</button>
                  </li>
                );
              })}
            </ul>
            <div className="field"><span>Which yard?</span>
              <div className="lead-chips">
                {YARDS.map(([k, l]) => <button type="button" key={k} className={p.yard === k ? "on" : ""} onClick={() => setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, yard: k } : x)))} data-act={`sk-yard-${k}`}>{l}</button>)}
              </div>
            </div>
            <div className="sk-photo">
              {p.photo ? (
                <div className="sk-photo-on"><img src={p.photo.url} alt="Photo of the yard" /><span className="grow small">The render will match this photo of the yard.</span>
                  <button type="button" className="icon-plain" onClick={() => setPages((ps) => ps.map((x) => (x.id === p.id ? { ...x, photo: null } : x)))} aria-label="Remove the photo" data-act="sk-photo-x"><Trash2 size={16} /></button></div>
              ) : (
                <button type="button" className="ghost-sm" onClick={() => { photoFor.current = p.id; photoIn.current && photoIn.current.click(); }} data-act="sk-photo"><ImageIcon size={15} /> Add a photo of the actual yard (optional)</button>
              )}
            </div>
          </section>
        ))}
        <label className="sk-check" data-act="sk-extras"><input type="checkbox" checked={extras} onChange={(e) => setExtras(e.target.checked)} /> <span>Add plants and finishing touches<em className="muted small"> — otherwise only what's drawn</em></span></label>
        {err && <p className="auth-msg" role="alert">{err}</p>}
        <button type="button" className="primary sk-go" onClick={() => make()} data-act="sk-render"><Sparkles size={17} /> Render design</button>
      </>
    );
  } else body = head("Start from a drawing");

  return createPortal(
    <div className="sk-overlay" role="dialog" aria-label="Start from a drawing" data-act="sk">
      <div className="sk-sheet glass">
        {body}
        {err && step !== "summary" && <p className="auth-msg" role="alert" data-act="sk-err">{err}</p>}
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addFiles(e)} />
      <input ref={up} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => addFiles(e)} />
      <input ref={retake} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addFiles(e, retakeFor.current)} />
      <input ref={photoIn} type="file" accept="image/*" hidden onChange={(e) => {
        const f = e.target.files && e.target.files[0]; e.target.value = "";
        if (f) setPages((ps) => ps.map((x) => (x.id === photoFor.current ? { ...x, photo: { file: f, url: URL.createObjectURL(f) } } : x)));
      }} />
    </div>,
    document.body,
  );
}
