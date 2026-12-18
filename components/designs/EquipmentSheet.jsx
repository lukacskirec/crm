"use client";

import { X, Wrench, Pencil } from "lucide-react";
import { HEAD_TYPES } from "@/lib/designs";
import { headGroups, partGroups, pipeGroups, EQ_KINDS } from "@/lib/equipment";
import { summaryRows } from "@/lib/designSheet";

const PART_KINDS = [["controller", "Timer / controller"], ["valve", "Zone valves"], ["valvebox", "Valve boxes"], ["backflow", "Backflow"]];
const PIPE_NAME = { main: "Main line", lateral: "Lateral pipe", drip: "Drip line" };

// Equipment in this design, by brand and model, with counts. "Change" sets a whole group at once (several heads),
// "All" changes every head of a kind. onChange(kind, ids, value) opens the picker.
export default function EquipmentSheet({ design, canWrite, onChange, onClose }) {
  const data = design.data || {};
  const ft = (px) => (design.base && design.base.ftPerPx ? Math.round(px * design.base.ftPerPx) : null);
  const heads = headGroups(data);
  const pipes = pipeGroups(data);
  const rows = summaryRows(design);
  const btn = (label, kind, ids, value, act) => canWrite && (
    <button className="ghost-sm" onClick={() => onChange(kind, ids, value)} data-act={act}><Pencil size={13} /> {label}</button>
  );
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass eq-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Equipment" data-act="equipment-sheet">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2><Wrench size={19} /> Equipment</h2>
        <p className="muted small">Everything in this design by brand and model. Change a group to set them all at once; tap any head, pipe or part in the drawing to change just that one.</p>

        {heads.length > 0 && <h3 className="eq-h">Heads</h3>}
        {Object.keys(HEAD_TYPES).map((t) => {
          const gs = heads.filter((g) => g.type === t);
          if (!gs.length) return null;
          const all = gs.flatMap((g) => g.ids);
          return (
            <div key={t} className="eq-group" data-act={`eq-group-${t}`}>
              {gs.map((g) => (
                <div key={g.name || "none"} className="eq-line" data-act="eq-line">
                  <span className="grow"><b>{g.name || <em className="muted">Not set</em>}</b>{g.nozzles.length ? <span className="muted small"> · {g.nozzles.join(", ")} nozzle{g.nozzles.length > 1 ? "s" : ""}</span> : null}
                    <span className="muted small"> · {g.count} {HEAD_TYPES[t][g.count === 1 ? "label" : "plural"].toLowerCase()}</span></span>
                  {btn(g.name ? "Change" : "Set", t, g.ids, g.brand ? { brand: g.brand, model: g.model } : null, `eq-change-${t}`)}
                </div>
              ))}
              {gs.length > 1 && <div className="eq-line all">{btn(`All ${all.length} ${HEAD_TYPES[t].plural.toLowerCase()}`, t, all, null, `eq-all-${t}`)}</div>}
            </div>
          );
        })}

        {pipes.length > 0 && <h3 className="eq-h">Pipe</h3>}
        {pipes.map((g) => (
          <div key={`${g.kind}|${g.size}`} className="eq-line" data-act="eq-pipe-line">
            <span className="grow"><b>{PIPE_NAME[g.kind]}</b> · {g.size || <em className="muted">size not set</em>}{ft(g.px) != null ? <span className="muted small"> · ~{ft(g.px)} ft</span> : null}</span>
            {btn(g.size ? "Change" : "Set", g.kind === "drip" ? "dripline" : "pipe", g.ids, g.kind === "drip" ? null : g.size, `eq-pipe-${g.kind}`)}
          </div>
        ))}

        {PART_KINDS.some(([k]) => (data.parts || []).some((p) => p.type === k)) && <h3 className="eq-h">Timer, valves and backflow</h3>}
        {PART_KINDS.map(([k, label]) => partGroups(data, k).map((g) => (
          <div key={`${k}|${g.text}`} className="eq-line" data-act={`eq-part-${k}`}>
            <span className="grow"><b>{label}</b> · {g.text || <em className="muted">not set</em>}{g.count > 1 ? <span className="muted small"> · {g.count}</span> : null}</span>
            {btn(g.text ? "Change" : "Set", k, g.ids, g.brand ? { brand: g.brand, model: g.model } : null, `eq-change-${k}`)}
          </div>
        )))}

        {rows.length > 0 && (
          <>
            <h3 className="eq-h">On the plan sheet</h3>
            <table className="eq-table"><tbody>{rows.map(([l, v], i) => <tr key={i} className={l.startsWith("  ") ? "sub" : ""}><td>{l.trim()}</td><td>{v}</td></tr>)}</tbody></table>
          </>
        )}
        {!heads.length && !pipes.length && <p className="muted">Nothing placed yet. As you place heads, pipe and parts, Crewly asks which equipment ({Object.values(EQ_KINDS).slice(0, 3).join(", ").toLowerCase()}…).</p>}
      </div>
    </div>
  );
}
