"use client";

import { useRef, useState } from "react";
import { Plus, Trash2, Copy, GripVertical, Link2, Camera, Loader2, X, Sparkles, Star } from "lucide-react";
import { lineTotal, moneyIn } from "@/lib/quoteMath";
import { UNITS, suggestItems, uploadQuotePhoto, mediaUrl, writeColumns } from "@/lib/quoteBuilder";

const uid = () => Math.random().toString(36).slice(2, 10);
export const blankLine = (service = "") => ({ id: uid(), service, description: "", details: "", qty: 1, unit: "each", price: "", link: "", photos: [], optional: false });

// Line items: as many as you like, remembered items, units, links, photos, optional add-ons, drag to reorder.
export default function LineItems({ q, set, canEdit, account, memory, services, TextTools }) {
  const items = q.items || [];
  const cols = { details: true, qty: true, unit: true, ...(q.columns || {}) };
  const cur = q.currency || "CAD";
  const [focus, setFocus] = useState(null); // line id showing suggestions
  const [uploading, setUploading] = useState(null);
  const [err, setErr] = useState("");
  const [dragId, setDragId] = useState(null);
  const refs = useRef({});
  const fileFor = useRef(null);
  const fileInput = useRef(null);
  const Tools = TextTools || (() => null);

  const setItems = (fn) => set({ items: fn(items) });
  const setItem = (id, patch) => setItems((all) => all.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const toggleCol = (k) => {
    const next = { ...cols, [k]: !cols[k] };
    set({ columns: next });
    writeColumns(next);
  };

  function useSuggestion(id, s) {
    setItem(id, { description: s.name, details: s.details || "", unit: s.unit || "each", price: s.price ?? "", service: s.service || q.service || "", link: s.link || "" });
    setFocus(null);
  }

  async function addPhotos(e) {
    const files = [...(e.target.files || [])];
    const id = fileFor.current;
    e.target.value = "";
    if (!files.length || !id) return;
    setUploading(id);
    setErr("");
    try {
      const paths = [];
      for (const f of files.slice(0, 6)) paths.push(await uploadQuotePhoto(account, f));
      setItems((all) => all.map((it) => (it.id === id ? { ...it, photos: [...(it.photos || []), ...paths] } : it)));
    } catch (x) {
      setErr(x.message || "Couldn't add that photo.");
    }
    setUploading(null);
  }

  // drag to reorder (works with a finger or a mouse)
  function startDrag(e, id) {
    e.preventDefault();
    setDragId(id);
    const move = (ev) => {
      const y = ev.clientY;
      const ids = (q.items || []).map((x) => x.id);
      let target = null;
      for (const other of ids) {
        const el = refs.current[other];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (y >= r.top && y <= r.bottom) { target = other; break; }
      }
      if (target && target !== id) {
        set({
          items: ((all) => {
            const from = all.findIndex((x) => x.id === id);
            const to = all.findIndex((x) => x.id === target);
            const next = [...all];
            const [m] = next.splice(from, 1);
            next.splice(to, 0, m);
            return next;
          })(latest.current),
        });
      }
    };
    const up = () => {
      setDragId(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  const latest = useRef(items);
  latest.current = items;

  const upsells = services.filter((s) => !items.some((it) => it.service === s.key)).slice(0, 8);

  return (
    <section className="panel qb-lines">
      <div className="sec-head">
        <h2>Line items</h2>
        {canEdit && (
          <div className="qb-cols" aria-label="Columns to show">
            {[["details", "Description"], ["qty", "Qty"], ["unit", "Unit"]].map(([k, l]) => (
              <button type="button" key={k} className={cols[k] ? "on" : ""} onClick={() => toggleCol(k)} aria-pressed={cols[k]}>{l}</button>
            ))}
          </div>
        )}
      </div>

      <ul className="qb-list">
        {items.map((it) => {
          const sugg = focus === it.id ? suggestItems(memory, it.description, q.service) : [];
          return (
            <li key={it.id} ref={(el) => { refs.current[it.id] = el; }} className={`qb-line${it.optional ? " optional" : ""}${dragId === it.id ? " dragging" : ""}`}>
              <div className="qb-line-top">
                {canEdit && (
                  <button type="button" className="qb-grip" onPointerDown={(e) => startDrag(e, it.id)} aria-label="Drag to reorder"><GripVertical size={18} /></button>
                )}
                <div className="qb-name grow">
                  <input value={it.description} onChange={(e) => setItem(it.id, { description: e.target.value })} disabled={!canEdit}
                    onFocus={() => setFocus(it.id)} onBlur={() => setTimeout(() => setFocus((f) => (f === it.id ? null : f)), 150)}
                    placeholder="Item name" autoComplete="off" aria-label="Item name" />
                  {canEdit && sugg.length > 0 && (
                    <ul className="csuggest qb-suggest">
                      {sugg.map((s) => (
                        <li key={s.name}>
                          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => useSuggestion(it.id, s)}>
                            <span className="grow">
                              <b>{s.name}</b>
                              <span className="muted small">{[s.price !== "" && s.price != null ? `${moneyIn(s.price, cur)}${s.unit && s.unit !== "each" ? ` / ${s.unit}` : ""}` : "", s.count > 1 ? `used ${s.count}×` : ""].filter(Boolean).join(" · ")}</span>
                            </span>
                            {s.count >= 3 && <Star size={14} className="qb-star" />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {it.optional && <span className="qb-opt-tag">Optional</span>}
              </div>

              {cols.details && (
                <>
                  <textarea rows={2} value={it.details || ""} onChange={(e) => setItem(it.id, { details: e.target.value })} disabled={!canEdit}
                    placeholder="Description (optional)" spellCheck aria-label="Description" />
                  {canEdit && it.details && <Tools value={it.details} onChange={(v) => setItem(it.id, { details: v })} compact />}
                </>
              )}

              <div className="qb-nums">
                {cols.qty && (
                  <label><span>Qty</span><input type="number" inputMode="decimal" min="0" value={it.qty} onChange={(e) => setItem(it.id, { qty: e.target.value })} disabled={!canEdit} /></label>
                )}
                {cols.unit && (
                  <label><span>Unit</span>
                    <select value={it.unit || "each"} onChange={(e) => setItem(it.id, { unit: e.target.value })} disabled={!canEdit}>
                      {[...new Set([...UNITS, it.unit || "each"])].map((u) => <option key={u}>{u}</option>)}
                    </select>
                  </label>
                )}
                <label><span>Unit price</span><input type="number" inputMode="decimal" min="0" step="0.01" value={it.price} onChange={(e) => setItem(it.id, { price: e.target.value })} disabled={!canEdit} placeholder="0" /></label>
                <div className="qb-linetotal"><span>Total</span><b>{moneyIn(lineTotal(cols.qty ? it : { ...it, qty: 1 }), cur)}</b></div>
              </div>

              {(it.link || it._linkOpen) && (
                <label className="qb-link"><Link2 size={15} />
                  <input type="url" value={it.link || ""} onChange={(e) => setItem(it.id, { link: e.target.value })} disabled={!canEdit} placeholder="https://… product page" />
                  {canEdit && <button type="button" className="icon-plain" onClick={() => setItem(it.id, { link: "", _linkOpen: false })} aria-label="Remove link"><X size={15} /></button>}
                </label>
              )}

              {(it.photos || []).length > 0 && (
                <div className="qb-photos">
                  {it.photos.map((p) => (
                    <span key={p} className="qb-photo">
                      <img src={mediaUrl(p)} alt="" loading="lazy" />
                      {canEdit && <button type="button" onClick={() => setItem(it.id, { photos: it.photos.filter((x) => x !== p) })} aria-label="Remove photo"><X size={12} /></button>}
                    </span>
                  ))}
                </div>
              )}

              {canEdit && (
                <div className="qb-line-actions">
                  <label className="qb-switch">
                    <input type="checkbox" checked={!!it.optional} onChange={(e) => setItem(it.id, { optional: e.target.checked })} />
                    <span>Optional add-on</span>
                  </label>
                  <span className="grow" />
                  {!it.link && !it._linkOpen && <button type="button" className="icon-plain" onClick={() => setItem(it.id, { _linkOpen: true })} aria-label="Add product link"><Link2 size={17} /></button>}
                  <button type="button" className="icon-plain" onClick={() => { fileFor.current = it.id; fileInput.current && fileInput.current.click(); }} aria-label="Add photos" disabled={uploading === it.id}>
                    {uploading === it.id ? <Loader2 size={17} className="spin" /> : <Camera size={17} />}
                  </button>
                  <button type="button" className="icon-plain" onClick={() => setItems((all) => { const i = all.findIndex((x) => x.id === it.id); const n = [...all]; n.splice(i + 1, 0, { ...it, id: uid(), photos: [...(it.photos || [])] }); return n; })} aria-label="Duplicate line"><Copy size={16} /></button>
                  <button type="button" className="icon-plain qdel" onClick={() => setItems((all) => all.filter((x) => x.id !== it.id))} aria-label="Delete line"><Trash2 size={17} /></button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {err && <p className="auth-msg">{err}</p>}
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={addPhotos} />

      {canEdit && (
        <>
          <button type="button" className="qadd" onClick={() => setItems((all) => [...all, blankLine(q.service || "")])}><Plus size={17} /> Add line item</button>
          {(memory.items.length > 0 || upsells.length > 0) && (
            <div className="qupsell">
              <p><Sparkles size={15} /> {memory.items.length ? "Your usual items" : "Add a service"}</p>
              <div className="svc-chips">
                {(memory.items.length ? suggestItems(memory, "", q.service, 6) : []).map((s) => (
                  <button type="button" key={s.name} className="svc-chip"
                    onClick={() => setItems((all) => [...all, { ...blankLine(s.service || q.service || ""), description: s.name, details: s.details || "", unit: s.unit || "each", price: s.price ?? "", link: s.link || "" }])}>
                    + {s.name}
                  </button>
                ))}
                {!memory.items.length && upsells.map((s) => (
                  <button type="button" key={s.key} className="svc-chip" onClick={() => setItems((all) => [...all, { ...blankLine(s.key), description: s.label }])}>+ {s.label}</button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
