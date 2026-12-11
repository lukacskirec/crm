"use client";

import { useEffect, useState } from "react";
import { X, Loader2, Check, Wrench } from "lucide-react";
import { EQUIPMENT, cleanEquipment, equipmentDefaults, summaryRows } from "@/lib/designSheet";
import useKeyboardFit from "@/lib/useKeyboardFit";

// Equipment: brands and models for the heads, valves, controller, backflow and pipe sizes. Starts from the
// company's last answers (the most recent design that has some), so the next design is filled in already.
export default function EquipmentSheet({ account, design, canWrite, onSave, onClose }) {
  const [form, setForm] = useState(null);
  const [fromLast, setFromLast] = useState(false);
  const kbFit = useKeyboardFit();
  const used = new Set((design.data.heads || []).map((h) => h.type));

  useEffect(() => {
    const mine = cleanEquipment(design.data.equipment);
    if (Object.keys(mine).length) { setForm(mine); return; }
    equipmentDefaults(account, design.id).then((d) => { setForm(d); setFromLast(Object.keys(d).length > 0); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = () => { onSave(cleanEquipment(form)); onClose(); };
  // heads not in this design are still shown (so the company default covers them), just after the ones in use
  const fields = [...EQUIPMENT].sort((a, b) => (a.for && !used.has(a.for) ? 1 : 0) - (b.for && !used.has(b.for) ? 1 : 0));
  const preview = form ? summaryRows({ ...design, data: { ...design.data, equipment: form } }) : [];

  return (
    <div className="dash-overlay" style={kbFit} onClick={onClose}>
      <div className="dash-sheet glass eq-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Equipment">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2><Wrench size={19} /> Equipment</h2>
        <p className="muted small">Brands and models for this system. They go in the plan sheet&rsquo;s table{fromLast ? ". Filled in from your last design" : ""}.</p>
        {!form ? <Loader2 className="spin" /> : (
          <>
            {fields.map((f) => (
              <div className={`eq-field${f.for && !used.has(f.for) ? " unused" : ""}`} key={f.key}>
                <label htmlFor={`eq-${f.key}`}>{f.label}{f.for && !used.has(f.for) ? <em> · none in this design</em> : null}</label>
                <div className="eq-picks">
                  {f.picks.map((p) => (
                    <button type="button" key={p} className={form[f.key] === p ? "on" : ""} disabled={!canWrite} onClick={() => set(f.key, form[f.key] === p ? "" : p)}>{p}</button>
                  ))}
                </div>
                <input id={`eq-${f.key}`} value={form[f.key] || ""} onChange={(e) => set(f.key, e.target.value)} disabled={!canWrite} maxLength={60}
                  placeholder={`Or type the ${f.key.endsWith("Size") ? "size" : "brand and model"}`} />
              </div>
            ))}
            {preview.length > 0 && (
              <>
                <h3 className="eq-h">Summary</h3>
                <table className="eq-table">
                  <tbody>{preview.map(([l, v], i) => <tr key={i} className={l.startsWith("  ") ? "sub" : ""}><td>{l.trim()}</td><td>{v}</td></tr>)}</tbody>
                </table>
              </>
            )}
            {canWrite && <button className="primary" onClick={save} data-act="save-equipment"><Check size={18} /> Save equipment</button>}
          </>
        )}
      </div>
    </div>
  );
}
