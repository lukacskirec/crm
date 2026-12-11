"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, Copy, GripVertical, Link2, Camera, Loader2, X, Sparkles, Star, TrendingUp, Library, LayoutTemplate, Calculator, ChevronDown, Check, Search, Wallet, Tag } from "lucide-react";
import StepHead from "@/components/quote/StepHead";
import { COST_TYPES, lineCost } from "@/lib/quoteCosts";
import { suggestUpsells } from "@/lib/upsells";
import MaterialCalc from "@/components/quote/MaterialCalc";
import PriceIt from "@/components/quote/PriceIt";
import { loadPricing, serviceLabel, isEstimate } from "@/lib/pricing";
import { fromPrice } from "@/lib/priceBookLines";
import { lineTotal, moneyIn } from "@/lib/quoteMath";
import { UNITS, suggestItems, uploadQuotePhoto, mediaUrl, writeColumns } from "@/lib/quoteBuilder";

const uid = () => Math.random().toString(36).slice(2, 10);
export const blankLine = (service = "") => ({ id: uid(), service, description: "", details: "", qty: 1, unit: "each", price: "", link: "", links: [], photos: [], optional: false });
// every link on a line (older lines kept just one, in .link)
export const linksOf = (it) => (Array.isArray(it.links) && it.links.length ? it.links : it.link ? [it.link] : []);

// Line items: as many as you like, remembered items, units, links, photos, optional add-ons, drag to reorder.
export default function LineItems({ q, set, canEdit, account, memory, services, TextTools, starters = [], onApplyStarter, onDeleteStarter, canSeeCosts = true, upsellRules = [] }) {
  const items = q.items || [];
  const cols = { details: true, qty: true, unit: true, ...(q.columns || {}) };
  const cur = q.currency || "CAD";
  const [focus, setFocus] = useState(null); // line id showing suggestions
  const [uploading, setUploading] = useState(null);
  const [err, setErr] = useState("");
  const [dragId, setDragId] = useState(null);
  const [sheet, setSheet] = useState(null); // library | template
  const [libTerm, setLibTerm] = useState("");
  const [added, setAdded] = useState([]);
  const [costOpen, setCostOpen] = useState({});
  const [priceFor, setPriceFor] = useState(""); // service to open "Price it" on
  const [book, setBook] = useState(null); // the price book, for "From your price book" in the library
  useEffect(() => {
    if (sheet !== "library" || book || !account || !account.company) return;
    loadPricing(account).then((p) => setBook((p && p.services) || {})).catch(() => setBook({}));
  }, [sheet, book, account]);
  // price book lines onto the quote (editable like any other line); the quote takes the service if it has none
  function addPriced(lines, key) {
    set({ items: [...items, ...lines.map(({ fromPriceBook, ...l }) => ({ ...blankLine(key), ...l }))], ...(q.service ? {} : { service: key }) });
    setSheet(null);
    setPriceFor("");
  }
  const refs = useRef({});
  const fileFor = useRef(null);
  const fileInput = useRef(null);
  const Tools = TextTools || (() => null);

  const setItems = (fn) => set({ items: fn(items) });
  const costs = q.costs || {};
  const setCost = (id, key, v) => set({ costs: { ...costs, [id]: { ...(costs[id] || {}), [key]: v } } });
  const setLinks = (id, arr) => setItem(id, { links: arr, link: arr.find((x) => x && x.trim()) || "" });
  function removeLine(id) {
    const next = { ...costs };
    delete next[id];
    set({ items: items.filter((x) => x.id !== id), costs: next });
  }
  function duplicateLine(it) {
    const id = uid();
    const i = items.findIndex((x) => x.id === it.id);
    const n = [...items];
    n.splice(i + 1, 0, { ...it, id, photos: [...(it.photos || [])], links: [...linksOf(it)] });
    set({ items: n, costs: costs[it.id] ? { ...costs, [id]: { ...costs[it.id] } } : costs });
  }
  const fromLibrary = (s) => ({ ...blankLine(s.service || q.service || ""), description: s.name, details: s.details || "", unit: s.unit || "each", price: s.price ?? "", link: s.link || "", links: s.link ? [s.link] : [] });
  const library = suggestItems(memory, libTerm, q.service, 200);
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
  const svcLabel = (services.find((x) => x.key === q.service) || {}).label || "";
  const addOns = canEdit ? suggestUpsells({ q, rules: upsellRules, memory, serviceLabel: svcLabel }) : [];
  const addOnLine = (s) => ({ ...blankLine(s.service || q.service || ""), description: s.name, details: s.details || "", unit: s.unit || "each", price: s.price ?? "", link: s.link || "", links: s.link ? [s.link] : [], optional: true });

  return (
    <section className="panel qb-lines">
      <StepHead n={3} title="Services, Materials & Pricing" sub="Add items from your library or create your own." />
      {canEdit && (
        <div className="qb-addbar">
          <button type="button" className="qb-addbtn main" onClick={() => { setLibTerm(""); setAdded([]); setSheet("library"); }}><Library size={17} /> Add from library</button>
          <button type="button" className="qb-addbtn pit-btn" onClick={() => { setPriceFor(""); setSheet("price"); }}><Tag size={17} /> Price it</button>
          <button type="button" className="qb-addbtn" onClick={() => setItems((all) => [...all, blankLine(q.service || "")])}><Plus size={17} /> Custom item</button>
          <button type="button" className="qb-addbtn plain" onClick={() => setSheet("template")}><LayoutTemplate size={17} /> Template</button>
          <button type="button" className="qb-addbtn plain" onClick={() => setSheet("calc")}><Calculator size={17} /> Calculator</button>
        </div>
      )}
      {canEdit && (
        <div className="qb-cols" aria-label="Columns to show">
          <small className="muted">Show columns:</small>
          {[["details", "Description"], ["qty", "Qty"], ["unit", "Unit"]].map(([k, l]) => (
            <button type="button" key={k} className={cols[k] ? "on" : ""} onClick={() => toggleCol(k)} aria-pressed={cols[k]}>{l}</button>
          ))}
        </div>
      )}
      {items.length === 0 && <p className="muted small qb-empty">No items yet. Add from your library, start a custom item, or use a template.</p>}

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
                    placeholder="Product or service name" autoComplete="off" aria-label="Product or service name" />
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
                <div className="qb-linetotal"><span>Line total</span><b>{moneyIn(lineTotal(cols.qty ? it : { ...it, qty: 1 }), cur)}</b></div>
              </div>

              {(canEdit || linksOf(it).length > 0) && (
                <div className="qb-links">
                  <div className="qb-links-head"><Link2 size={15} /><span>Links</span><span className="grow" />
                    {canEdit && <button type="button" className="qb-mini" onClick={() => setLinks(it.id, [...linksOf(it), ""])}><Plus size={14} /> Add Link</button>}
                  </div>
                  {linksOf(it).map((l, li) => (
                    <label key={li} className="qb-link">
                      <input type="url" inputMode="url" value={l} onChange={(e) => setLinks(it.id, linksOf(it).map((x, j) => (j === li ? e.target.value : x)))} disabled={!canEdit} placeholder="https://… product page" aria-label={`Link ${li + 1}`} />
                      {canEdit && <button type="button" className="icon-plain" onClick={() => setLinks(it.id, linksOf(it).filter((_, j) => j !== li))} aria-label="Remove link"><X size={15} /></button>}
                    </label>
                  ))}
                </div>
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
                  <button type="button" className="qb-mini qb-photo-btn" onClick={() => { fileFor.current = it.id; fileInput.current && fileInput.current.click(); }} disabled={uploading === it.id}>
                    {uploading === it.id ? <Loader2 size={15} className="spin" /> : <Camera size={15} />} Add photos
                  </button>
                  <span className="grow" />
                  <button type="button" className="icon-plain" onClick={() => duplicateLine(it)} aria-label="Duplicate line"><Copy size={16} /></button>
                  <button type="button" className="icon-plain qdel" onClick={() => removeLine(it.id)} aria-label="Delete line"><Trash2 size={17} /></button>
                </div>
              )}

              {canEdit && canSeeCosts && (
                <div className={`qb-costs${costOpen[it.id] ? " open" : ""}`}>
                  <button type="button" className="qb-costs-head" onClick={() => setCostOpen({ ...costOpen, [it.id]: !costOpen[it.id] })} aria-expanded={!!costOpen[it.id]}>
                    <Wallet size={15} /> Internal costs{lineCost(costs, it.id) > 0 ? <b> · {moneyIn(lineCost(costs, it.id), cur)}</b> : ""}
                    <span className="grow" /><small className="muted">hidden from customer</small><ChevronDown size={16} className="qb-chev" />
                  </button>
                  {costOpen[it.id] && (
                    <div className="qb-costs-grid">
                      {COST_TYPES.map((t) => (
                        <label key={t.key}><span>{t.label}</span>
                          <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0" value={(costs[it.id] || {})[t.key] ?? ""} onChange={(e) => setCost(it.id, t.key, e.target.value)} />
                        </label>
                      ))}
                      <small className="muted">What this whole line costs you (all {it.qty || 0} {it.unit || "each"}).</small>
                    </div>
                  )}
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
          {items.length > 0 && <button type="button" className="qadd" onClick={() => setItems((all) => [...all, blankLine(q.service || "")])}><Plus size={17} /> Add another item</button>}
          {addOns.length > 0 && (
            <div className="qupsell qb-addons">
              <p><TrendingUp size={15} /> Suggested add-ons{svcLabel ? ` for ${svcLabel}` : ""} <small className="muted">· added as optional, the customer ticks yes</small></p>
              <div className="qb-addon-list">
                {addOns.map((s) => (
                  <button type="button" key={s.name} className="qb-addon" onClick={() => setItems((all) => [...all, addOnLine(s)])}>
                    <Plus size={16} />
                    <span className="grow"><b>{s.name}</b><small>{s.reason}</small></span>
                    <span className="qb-addon-price">{s.price !== "" && s.price != null ? moneyIn(s.price, cur) : "Set price"}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {(memory.items.length > 0 || upsells.length > 0) && (
            <div className="qupsell">
              <p><Sparkles size={15} /> {memory.items.length ? "Your usual items" : "Add a service"}</p>
              <div className="svc-chips">
                {(memory.items.length ? suggestItems(memory, "", q.service, 6) : []).map((s) => (
                  <button type="button" key={s.name} className="svc-chip"
                    onClick={() => setItems((all) => [...all, fromLibrary(s)])}>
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

      {sheet === "price" && <PriceIt account={account} startWith={priceFor} currency={cur} onAdd={addPriced} onClose={() => { setSheet(null); setPriceFor(""); }} />}

      {sheet === "calc" && (
        <MaterialCalc memory={memory} onClose={() => setSheet(null)}
          onAdd={(lines) => { setItems((all) => [...all, ...lines.map((l) => ({ ...blankLine(q.service || ""), ...l }))]); setSheet(null); }} />
      )}

      {sheet === "library" && (
        <div className="dash-overlay" onClick={() => setSheet(null)}>
          <div className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add from library">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setSheet(null)} aria-label="Close"><X size={22} /></button>
            <h2>Add from library</h2>
            <p className="muted small">Everything you&rsquo;ve quoted before. Tap to add, as many as you like.</p>
            <label className="search-box"><Search size={18} /><input value={libTerm} onChange={(e) => setLibTerm(e.target.value)} placeholder="Search items" autoFocus /></label>
            {(() => {
              // the price book first: tap a service to price it with your set prices
              const t = libTerm.trim().toLowerCase();
              const pb = Object.entries(book || {}).filter(([k, sv]) => sv && sv.on && (!t || serviceLabel(k, sv).toLowerCase().includes(t)))
                .sort((a, b) => (b[0] === q.service) - (a[0] === q.service));
              if (!pb.length) return null;
              return (
                <>
                  <h3 className="pit-h">From your price book</h3>
                  <ul className="qb-lib">
                    {pb.map(([k, sv]) => {
                      const from = fromPrice(sv);
                      return (
                        <li key={`pb-${k}`}>
                          <button type="button" onClick={() => { setPriceFor(k); setSheet("price"); }}>
                            <span className="grow"><b>{serviceLabel(k, sv)}</b>
                              <span className="muted small">{isEstimate(sv) ? "Estimate: price by hand" : from ? `From ${moneyIn(from, cur)}` : "Your set prices"} · answer a few questions</span>
                            </span>
                            <Tag size={17} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <h3 className="pit-h">Quoted before</h3>
                </>
              );
            })()}
            {library.length === 0 ? <p className="muted small" style={{ padding: "12px 2px" }}>{memory.items.length ? "No match." : "Your library fills up as you save quotes. Use Custom item for now."}</p> : (
              <ul className="qb-lib">
                {library.map((s) => (
                  <li key={s.name}>
                    <button type="button" onClick={() => { setItems((all) => [...all, fromLibrary(s)]); setAdded((a) => [...a, s.name]); }}>
                      <span className="grow"><b>{s.name}</b>
                        <span className="muted small">{[s.details, s.price !== "" && s.price != null ? `${moneyIn(s.price, cur)}${s.unit && s.unit !== "each" ? ` / ${s.unit}` : ""}` : "", (services.find((x) => x.key === s.service) || {}).label, s.count > 1 ? `used ${s.count}×` : ""].filter(Boolean).join(" · ")}</span>
                      </span>
                      {added.includes(s.name) ? <span className="qb-lib-added"><Check size={15} /> Added</span> : <Plus size={18} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button className="abtn" onClick={() => setSheet(null)}>{added.length ? `Done · ${added.length} added` : "Done"}</button>
          </div>
        </div>
      )}

      {sheet === "template" && (
        <div className="dash-overlay" onClick={() => setSheet(null)}>
          <div className="dash-sheet glass qb-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Use a template">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setSheet(null)} aria-label="Close"><X size={22} /></button>
            <h2>Use a template</h2>
            <p className="muted small">Fills in the line items, description, notes and terms.{items.length ? " Items are added to the ones already here." : ""}</p>
            {starters.length === 0 ? <p className="muted small" style={{ padding: "12px 2px" }}>No templates yet. Build a quote you&rsquo;ll reuse, then tap <b>Save as template</b> at the bottom.</p> : (
              <ul className="qb-lib">
                {[...starters].sort((a, b) => (b.service === q.service) - (a.service === q.service)).map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => { onApplyStarter(t); setSheet(null); }}>
                      <span className="grow"><b>{t.name}</b>
                        <span className="muted small">{[(services.find((x) => x.key === t.service) || {}).label, `${((t.data && t.data.items) || []).length} items`].filter(Boolean).join(" · ")}</span>
                      </span>
                      <LayoutTemplate size={17} />
                    </button>
                    {t.canDelete && <button type="button" className="icon-plain qdel" onClick={() => onDeleteStarter(t)} aria-label={`Delete template ${t.name}`}><Trash2 size={16} /></button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
