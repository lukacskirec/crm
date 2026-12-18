"use client";

import { useState } from "react";
import { X, Check, Plus, Star, History } from "lucide-react";
import { EQ_KINDS, TIMER_TYPES, NOZZLES, brandsFor, modelsFor, pipeSizes, lastPick, rememberPick, eqText, favouriteOf, modelId } from "@/lib/equipment";
import useKeyboardFit from "@/lib/useKeyboardFit";

const TITLE = { rotor: "Which rotor?", spray: "Which spray head?", drip: "Which drip emitter?", dripline: "Drip line tubing", pipe: "What pipe?", controller: "What timer?", valve: "Which valve?", valvebox: "Which valve box?", backflow: "Which backflow?" };
const isHead = (k) => k === "rotor" || k === "spray" || k === "drip";

// The quick picker: brand → model (+ add your own), nozzle for heads, type and stations for a timer, size for pipe.
// value: { brand, model, nozzle, kind, stations } — for "pipe" a size string. onPick(value) with the choice.
export default function EquipPicker({ kind, count = 1, value, cat, onCat, onPick, onClose }) {
  const kbFit = useKeyboardFit();
  const fav = favouriteOf(cat, kind);
  const start = kind === "pipe" ? { size: value || "" } : { brand: "", model: "", nozzle: "", kind: "", stations: "", ...(value || (fav ? { brand: fav.brand, model: fav.model } : {})) };
  const [v, setV] = useState(start);
  const [adding, setAdding] = useState(""); // "brand" | "model" | "size"
  const [text, setText] = useState("");
  const last = lastPick(kind);
  const set = (k, x) => setV((o) => ({ ...o, [k]: x }));
  const brands = kind === "pipe" ? [] : brandsFor(cat, kind);
  const models = kind === "pipe" ? [] : modelsFor(cat, kind).filter((m) => !m.hidden && m.brand === v.brand);
  const sizes = kind === "pipe" ? pipeSizes(cat) : kind === "dripline" ? ["1/2", "1/4"] : [];

  function addNew() {
    const t = text.trim().slice(0, 40);
    if (!t) return setAdding("");
    if (adding === "size") { onCat({ ...cat, pipeSizes: [...(cat.pipeSizes || []), t] }); set("size", t); }
    if (adding === "brand") { onCat({ ...cat, brands: { ...(cat.brands || {}), [kind]: [...((cat.brands || {})[kind] || []), t] } }); setV((o) => ({ ...o, brand: t, model: "" })); }
    if (adding === "model" && v.brand) { onCat({ ...cat, custom: [...(cat.custom || []), { id: modelId(kind, v.brand, t), kind, brand: v.brand, model: t }] }); set("model", t); }
    setAdding(""); setText("");
  }
  const ready = kind === "pipe" ? !!v.size : kind === "dripline" ? !!v.size : !!v.brand;
  const out = () => (kind === "pipe" ? v.size : kind === "dripline" ? { size: v.size, brand: v.brand || "", model: v.model || "" }
    : { brand: v.brand, model: v.model || "", ...(isHead(kind) && v.nozzle ? { nozzle: v.nozzle } : {}), ...(kind === "controller" ? { kind: v.kind || "", stations: v.stations ? Number(v.stations) : "" } : {}) });
  const use = (val) => { rememberPick(kind, val); onPick(val); };
  const lastText = last ? (kind === "pipe" ? last : kind === "dripline" ? `${last.size}" tubing${last.brand ? ` · ${last.brand}` : ""}` : eqText(kind, last)) : "";

  const addBox = (what) => (adding === what ? (
    <span className="eqp-add">
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addNew(); if (e.key === "Escape") setAdding(""); }}
        placeholder={what === "size" ? 'e.g. 1½" poly' : what === "brand" ? "Brand name" : "Model name"} maxLength={40} data-act={`eqp-add-${what}-input`} style={{ fontSize: 16 }} />
      <button className="primary-sm" onClick={addNew} data-act={`eqp-add-${what}-ok`}><Check size={15} /></button>
    </span>
  ) : <button className="eqp-chip add" onClick={() => { setAdding(what); setText(""); }} data-act={`eqp-add-${what}`}><Plus size={13} /> Add {what}</button>);

  return (
    <div className="dash-overlay" style={kbFit} onClick={onClose}>
      <div className="dash-sheet glass eqp-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={TITLE[kind]} data-act="eq-picker">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{TITLE[kind]}</h2>
        <p className="muted small">{count > 1 ? `For ${count} ${EQ_KINDS[kind].toLowerCase()}.` : EQ_KINDS[kind]}</p>
        {last && <button className="eqp-last" onClick={() => use(last)} data-act="eqp-same"><History size={16} /> Same as last time: <b>{lastText}</b></button>}

        {(kind === "pipe" || kind === "dripline") && (
          <div className="eqp-sec"><b>Size</b>
            <div className="eqp-chips">
              {sizes.map((s) => <button key={s} className={`eqp-chip${v.size === s ? " on" : ""}`} onClick={() => set("size", s)} data-act={`eqp-size-${s.replace(/[^\w]+/g, "-")}`}>{kind === "dripline" ? `${s === "1/2" ? "½" : "¼"}" tubing` : s}</button>)}
              {kind === "pipe" && addBox("size")}
            </div>
          </div>
        )}
        {kind !== "pipe" && (
          <div className="eqp-sec"><b>Brand{kind === "dripline" ? " (optional)" : ""}</b>
            <div className="eqp-chips">
              {brands.map((b) => <button key={b} className={`eqp-chip${v.brand === b ? " on" : ""}`} onClick={() => setV((o) => ({ ...o, brand: o.brand === b ? "" : b, model: "", nozzle: o.brand === b ? o.nozzle : "" }))} data-act={`eqp-brand-${b.replace(/[^\w]+/g, "-")}`}>{b}</button>)}
              {addBox("brand")}
            </div>
          </div>
        )}
        {kind !== "pipe" && v.brand && (
          <div className="eqp-sec"><b>Model</b>
            <div className="eqp-chips">
              {models.map((m) => <button key={m.id} className={`eqp-chip${v.model === m.model ? " on" : ""}`} onClick={() => set("model", v.model === m.model ? "" : m.model)} data-act={`eqp-model-${m.model.replace(/[^\w]+/g, "-")}`}>{m.fav && <Star size={12} />}{m.model}{m.price != null ? <em> ${m.price}</em> : null}</button>)}
              {addBox("model")}
            </div>
          </div>
        )}
        {isHead(kind) && kind !== "drip" && v.brand && (
          <div className="eqp-sec"><b>Nozzle (optional)</b>
            <div className="eqp-chips">
              {(NOZZLES[kind] || []).map((n) => <button key={n} className={`eqp-chip${v.nozzle === n ? " on" : ""}`} onClick={() => set("nozzle", v.nozzle === n ? "" : n)} data-act={`eqp-nozzle-${n}`}>{n}</button>)}
              <input className="eqp-in" value={v.nozzle || ""} onChange={(e) => set("nozzle", e.target.value.slice(0, 20))} placeholder="Other" aria-label="Nozzle" style={{ fontSize: 16 }} data-act="eqp-nozzle-in" />
            </div>
          </div>
        )}
        {kind === "controller" && (
          <div className="eqp-sec"><b>Type</b>
            <div className="eqp-chips">
              {Object.entries(TIMER_TYPES).map(([k, t]) => <button key={k} className={`eqp-chip${v.kind === k ? " on" : ""}`} onClick={() => set("kind", v.kind === k ? "" : k)} data-act={`eqp-type-${k}`}>{t}</button>)}
            </div>
            <label className="eqp-stations">Stations <input type="number" inputMode="numeric" min={1} max={48} value={v.stations || ""} onChange={(e) => set("stations", e.target.value.replace(/\D/g, "").slice(0, 2))} data-act="eqp-stations" style={{ fontSize: 16 }} /></label>
          </div>
        )}
        <div className="eqp-acts">
          <button className="ghost-sm" onClick={onClose} data-act="eqp-skip">Skip</button>
          <button className="primary-sm" onClick={() => use(out())} disabled={!ready} data-act="eqp-use"><Check size={15} /> Use{count > 1 ? ` for all ${count}` : ""}</button>
        </div>
      </div>
    </div>
  );
}
