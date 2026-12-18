"use client";

import { useEffect, useState } from "react";
import { Star, Eye, EyeOff, Trash2, Plus, Pencil, Check } from "lucide-react";
import { EQ_KINDS, modelsFor, brandsFor, pipeSizes, PIPE_SIZES, loadCatalog, saveCatalog, emptyCatalog, modelId } from "@/lib/equipment";

const KIND_TABS = ["rotor", "spray", "drip", "dripline", "controller", "valve", "valvebox", "backflow", "pipe"];

// Settings → Design Studio → My equipment: the brands and models you use, your favourite per type, prices (they feed
// quotes), and anything you've added. Add, rename, hide or delete.
export default function MyEquipment({ account, canEdit }) {
  const [cat, setCat] = useState(emptyCatalog());
  const [where, setWhere] = useState("");
  const [kind, setKind] = useState("rotor");
  const [note, setNote] = useState("");
  const [addBrand, setAddBrand] = useState("");
  const [addModel, setAddModel] = useState({ brand: "", model: "", price: "" });
  const [renaming, setRenaming] = useState(null); // { id, name }
  const [newSize, setNewSize] = useState("");
  useEffect(() => { if (account) loadCatalog(account).then(({ cat: c, where: w }) => { setCat(c); setWhere(w); }); }, [account && account.company && account.company.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(c, msg = "Saved") {
    setCat(c);
    const n = await saveCatalog(account, c);
    setNote(n || msg);
    setTimeout(() => setNote(""), 3500);
  }
  const over = (id, patch) => save({ ...cat, over: { ...cat.over, [id]: { ...(cat.over[id] || {}), ...patch } } });
  function fav(m) {
    // one favourite (default) per type
    const o = { ...cat.over };
    for (const x of modelsFor(cat, kind)) if (o[x.id] && o[x.id].fav) o[x.id] = { ...o[x.id], fav: false };
    o[m.id] = { ...(o[m.id] || {}), fav: !m.fav };
    save({ ...cat, over: o }, m.fav ? "Favourite removed" : `${m.brand} ${m.model} is your default`);
  }
  function del(m) { save({ ...cat, custom: cat.custom.filter((x) => (x.id || modelId(x.kind, x.brand, x.model)) !== m.id) }, "Deleted"); }
  function addB() {
    const b = addBrand.trim().slice(0, 40); if (!b) return;
    save({ ...cat, brands: { ...cat.brands, [kind]: [...(cat.brands[kind] || []), b] } }, `${b} added`);
    setAddBrand(""); setAddModel((a) => ({ ...a, brand: b }));
  }
  function addM() {
    const b = addModel.brand, m = addModel.model.trim().slice(0, 40); if (!b || !m) return;
    save({ ...cat, custom: [...cat.custom, { id: modelId(kind, b, m), kind, brand: b, model: m, ...(addModel.price !== "" ? { price: Number(addModel.price) } : {}) }] }, `${b} ${m} added`);
    setAddModel({ brand: b, model: "", price: "" });
  }
  const models = kind === "pipe" ? [] : modelsFor(cat, kind);
  const brands = kind === "pipe" ? [] : brandsFor(cat, kind, { all: true });

  return (
    <div className="myeq" data-act="my-equipment">
      <b>My equipment</b>
      <p className="muted small">The brands and models you use. Your favourite is picked first when you place something, and prices go into quotes.{where === "device" ? " Saved on this device until database update 067 is run." : ""}</p>
      <div className="myeq-tabs" role="tablist">
        {KIND_TABS.map((k) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)} data-act={`myeq-tab-${k}`}>{EQ_KINDS[k]}</button>)}
      </div>
      {kind === "pipe" ? (
        <div className="myeq-list">
          {pipeSizes(cat).map((sz) => (
            <div className="myeq-row" key={sz}>
              <span className="grow">{sz}</span>
              {!PIPE_SIZES.includes(sz) && canEdit && <button className="icon-plain del" onClick={() => save({ ...cat, pipeSizes: cat.pipeSizes.filter((x) => x !== sz) }, "Deleted")} aria-label={`Delete ${sz}`}><Trash2 size={15} /></button>}
            </div>
          ))}
          {canEdit && <div className="myeq-add"><input value={newSize} onChange={(e) => setNewSize(e.target.value)} placeholder='Add a size, e.g. 1½" poly' style={{ fontSize: 16 }} data-act="myeq-size-in" />
            <button className="ghost-sm" onClick={() => { const t = newSize.trim(); if (t) { save({ ...cat, pipeSizes: [...cat.pipeSizes, t] }, `${t} added`); setNewSize(""); } }} data-act="myeq-size-add"><Plus size={14} /> Add</button></div>}
        </div>
      ) : (
        <div className="myeq-list">
          {brands.map((b) => (
            <div key={b} className="myeq-brand">
              <span className="myeq-bname">{b}</span>
              {models.filter((m) => m.brand === b).map((m) => (
                <div className={`myeq-row${m.hidden ? " hidden" : ""}`} key={m.id} data-act={`myeq-row-${m.model.replace(/[^\w]+/g, "-")}`}>
                  <button className={`icon-plain fav${m.fav ? " on" : ""}`} onClick={() => fav(m)} disabled={!canEdit} aria-label={m.fav ? "Your default" : "Make it your default"} aria-pressed={m.fav} data-act="myeq-fav"><Star size={16} /></button>
                  {renaming && renaming.id === m.id ? (
                    <span className="grow myeq-rename">
                      <input autoFocus value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value.slice(0, 40) })} style={{ fontSize: 16 }} data-act="myeq-rename-in"
                        onKeyDown={(e) => { if (e.key === "Enter") { over(m.id, { name: renaming.name.trim() || undefined }); setRenaming(null); } }} />
                      <button className="icon-plain" onClick={() => { over(m.id, { name: renaming.name.trim() || undefined }); setRenaming(null); }} aria-label="Save name" data-act="myeq-rename-ok"><Check size={16} /></button>
                    </span>
                  ) : <span className="grow">{m.model}{m.builtin ? "" : <em className="muted small"> · added</em>}</span>}
                  <label className="myeq-price">$<input type="number" inputMode="decimal" min={0} step="0.01" value={m.price != null ? m.price : ""} disabled={!canEdit} placeholder="price"
                    onChange={(e) => setCat((c) => ({ ...c, over: { ...c.over, [m.id]: { ...(c.over[m.id] || {}), price: e.target.value } } }))}
                    onBlur={(e) => over(m.id, { price: e.target.value === "" ? "" : Number(e.target.value) })} aria-label={`Price for ${m.brand} ${m.model}`} style={{ fontSize: 16 }} data-act="myeq-price" /></label>
                  {canEdit && <button className="icon-plain" onClick={() => setRenaming({ id: m.id, name: m.model })} aria-label="Rename" data-act="myeq-rename"><Pencil size={15} /></button>}
                  {canEdit && <button className="icon-plain" onClick={() => over(m.id, { hidden: !m.hidden })} aria-label={m.hidden ? "Show it" : "Hide it"} data-act="myeq-hide">{m.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>}
                  {canEdit && !m.builtin && <button className="icon-plain del" onClick={() => del(m)} aria-label="Delete" data-act="myeq-del"><Trash2 size={15} /></button>}
                </div>
              ))}
            </div>
          ))}
          {canEdit && (
            <>
              <div className="myeq-add">
                <select value={addModel.brand} onChange={(e) => setAddModel((a) => ({ ...a, brand: e.target.value }))} aria-label="Brand" data-act="myeq-add-brand-pick" style={{ fontSize: 16 }}>
                  <option value="">Brand…</option>{brands.map((b) => <option key={b}>{b}</option>)}
                </select>
                <input value={addModel.model} onChange={(e) => setAddModel((a) => ({ ...a, model: e.target.value }))} placeholder="Model" aria-label="Model" style={{ fontSize: 16 }} data-act="myeq-add-model-in" />
                <input type="number" inputMode="decimal" value={addModel.price} onChange={(e) => setAddModel((a) => ({ ...a, price: e.target.value }))} placeholder="$" aria-label="Price" className="myeq-p" style={{ fontSize: 16 }} />
                <button className="ghost-sm" onClick={addM} disabled={!addModel.brand || !addModel.model.trim()} data-act="myeq-add-model"><Plus size={14} /> Add model</button>
              </div>
              <div className="myeq-add">
                <input value={addBrand} onChange={(e) => setAddBrand(e.target.value)} placeholder="Add a brand" aria-label="New brand" style={{ fontSize: 16 }} data-act="myeq-add-brand-in" />
                <button className="ghost-sm" onClick={addB} disabled={!addBrand.trim()} data-act="myeq-add-brand"><Plus size={14} /> Add brand</button>
              </div>
            </>
          )}
        </div>
      )}
      {note && <p className={`auth-msg${/^Saved|added|default|Deleted|removed/.test(note) ? " ok" : ""}`} data-act="myeq-note">{note}</p>}
    </div>
  );
}
