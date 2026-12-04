"use client";

import { useMemo, useState } from "react";
import { X, Calculator, Plus } from "lucide-react";

const up = (n, step = 1) => Math.ceil((Number(n) || 0) / step - 1e-9) * step;
const yards = (sqft, inches) => (sqft * (inches / 12)) / 27;
const KINDS = [
  { key: "interlock", label: "Interlock" },
  { key: "sod", label: "Sod" },
  { key: "bulk", label: "Mulch, soil, gravel" },
];

// Area in, quantities out. Every assumption is shown and editable; nothing is hidden.
export default function MaterialCalc({ memory, onAdd, onClose }) {
  const [kind, setKind] = useState("interlock");
  const [len, setLen] = useState("");
  const [wid, setWid] = useState("");
  const [area, setArea] = useState("");
  const [a, setA] = useState({ base: 6, waste: 7, pallet: 110, polyBag: 50, sodRoll: 10, sodWaste: 5, topsoil: 2, depth: 3, material: "Mulch" });
  const set = (k) => (e) => setA({ ...a, [k]: e.target.value });

  const sqft = Number(area) || (Number(len) * Number(wid)) || 0;
  const perim = Number(len) && Number(wid) ? 2 * (Number(len) + Number(wid)) : 0;
  const price = (name) => { const m = (memory.items || []).find((x) => x.name.toLowerCase() === name.toLowerCase()); return m ? m.price : ""; };

  const lines = useMemo(() => {
    if (!sqft) return [];
    if (kind === "interlock") {
      const pavers = up(sqft * (1 + Number(a.waste) / 100));
      const baseT = up(yards(sqft, Number(a.base)) * 1.15 * 1.4, 0.5); // +15% for compaction, ~1.4 t per cubic yard
      const bedYd = up(yards(sqft, 1) * 1.1, 0.5);
      return [
        { description: "Interlock pavers", qty: pavers, unit: "sq ft", note: `${sqft} sq ft + ${a.waste}% cuts · about ${up(pavers / (Number(a.pallet) || 110))} pallets` },
        { description: "Granular A base", qty: baseT, unit: "ton", note: `${a.base}" deep, +15% for compaction` },
        { description: "Bedding (HPB)", qty: bedYd, unit: "yard", note: '1" bedding layer' },
        { description: "Polymeric sand", qty: up(sqft / (Number(a.polyBag) || 50)), unit: "bag", note: `1 bag per ${a.polyBag} sq ft` },
        ...(perim ? [{ description: "Edge restraint", qty: up(perim), unit: "linear ft", note: "perimeter of the area" }] : []),
      ];
    }
    if (kind === "sod") {
      return [
        { description: "Sod", qty: up((sqft * (1 + Number(a.sodWaste) / 100)) / (Number(a.sodRoll) || 10)), unit: "roll", note: `${a.sodRoll} sq ft a roll + ${a.sodWaste}%` },
        ...(Number(a.topsoil) > 0 ? [{ description: "Topsoil", qty: up(yards(sqft, Number(a.topsoil)), 0.5), unit: "yard", note: `${a.topsoil}" under the sod` }] : []),
      ];
    }
    return [{ description: a.material || "Mulch", qty: up(yards(sqft, Number(a.depth)), 0.5), unit: "yard", note: `${a.depth}" deep` }];
  }, [kind, sqft, perim, a]);

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Material calculator">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2><Calculator size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Material calculator</h2>
        <div className="segx" role="tablist">{KINDS.map((k) => <button key={k.key} className={kind === k.key ? "on" : ""} onClick={() => setKind(k.key)}>{k.label}</button>)}</div>
        <div className="mc-grid">
          <label><span>Length (ft)</span><input type="number" inputMode="decimal" min="0" value={len} onChange={(e) => { setLen(e.target.value); setArea(""); }} /></label>
          <label><span>Width (ft)</span><input type="number" inputMode="decimal" min="0" value={wid} onChange={(e) => { setWid(e.target.value); setArea(""); }} /></label>
          <label><span>or Area (sq ft)</span><input type="number" inputMode="decimal" min="0" value={area} placeholder={Number(len) * Number(wid) ? String(Number(len) * Number(wid)) : ""} onChange={(e) => setArea(e.target.value)} /></label>
        </div>
        <details className="mc-assume"><summary>Assumptions</summary>
          <div className="mc-grid">
            {kind === "interlock" && <>
              <label><span>Base depth (in)</span><input type="number" value={a.base} onChange={set("base")} /></label>
              <label><span>Cuts / waste %</span><input type="number" value={a.waste} onChange={set("waste")} /></label>
              <label><span>Sq ft per pallet</span><input type="number" value={a.pallet} onChange={set("pallet")} /></label>
              <label><span>Sq ft per poly sand bag</span><input type="number" value={a.polyBag} onChange={set("polyBag")} /></label>
            </>}
            {kind === "sod" && <>
              <label><span>Sq ft per roll</span><input type="number" value={a.sodRoll} onChange={set("sodRoll")} /></label>
              <label><span>Extra %</span><input type="number" value={a.sodWaste} onChange={set("sodWaste")} /></label>
              <label><span>Topsoil (in, 0 = none)</span><input type="number" value={a.topsoil} onChange={set("topsoil")} /></label>
            </>}
            {kind === "bulk" && <>
              <label><span>Material</span><input value={a.material} onChange={set("material")} /></label>
              <label><span>Depth (in)</span><input type="number" value={a.depth} onChange={set("depth")} /></label>
            </>}
          </div>
          <small className="muted">Check these against your supplier: paver pallets and poly sand coverage vary by product.</small>
        </details>
        {lines.length > 0 ? (
          <ul className="jp-list mc-out">
            {lines.map((l) => <li key={l.description}><span className="grow"><b>{l.description}</b><small className="muted"> · {l.note}</small></span><b>{l.qty} {l.unit}</b></li>)}
          </ul>
        ) : <p className="muted small">Enter length and width, or the area.</p>}
        <button className="abtn" disabled={!lines.length} onClick={() => onAdd(lines.map((l) => ({ description: l.description, qty: l.qty, unit: l.unit, price: price(l.description), details: "" })))}>
          <Plus size={18} /> Add {lines.length || ""} line{lines.length === 1 ? "" : "s"} to the quote
        </button>
        <small className="muted">Prices come from your library when you&rsquo;ve quoted the item before. Otherwise fill them in.</small>
      </div>
    </div>
  );
}
