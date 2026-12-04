"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Trash2, ArrowUp, ArrowDown, Palette, Star, Upload, X } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { uploadQuotePhoto, mediaUrl } from "@/lib/quoteBuilder";
import { loadTemplates, saveTemplate, deleteTemplate, BLANK_TEMPLATE, SECTION_LABELS } from "@/lib/quotePresentation";
import { QuoteView } from "@/components/PublicQuote";

const SAMPLE = {
  company: "Your company", client_name: "Sam Client", address: "28 Colony Trail Blvd, Holland Landing", title: "Backyard sprinklers",
  description: "Install a 4-zone sprinkler system for the back lawn and gardens.", status: "sent", preview: false, currency: "CAD",
  items: [
    { id: "1", description: "Rotor heads", details: "Hunter PGP, adjustable arc", qty: 8, unit: "head", price: 45 },
    { id: "2", description: "Zone valves", qty: 4, unit: "each", price: 85 },
    { id: "3", description: "Rain sensor", qty: 1, unit: "each", price: 120, optional: true },
  ],
  tax_rate: 0.13, discount_type: "amount", discount_value: 0, deposit_type: "percent", deposit_percent: 25, deposit_amount: 0,
  start_date: null, valid_until: null, salesperson_name: "Brock", notes: "Please keep pets inside on install day.",
  show: { gallery: false }, terms: "50% deposit to book. Balance due on completion.",
};

// Owners and managers: how the client's quote looks (logo, colours, font, layout, section order).
export default function QuoteLookSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [list, setList] = useState(null);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState("");
  const [armed, setArmed] = useState(false);
  const [msg, setMsg] = useState("");
  const logo = useRef(null);

  useEffect(() => { if (allowed) loadTemplates().then(setList); }, [allowed]);
  if (!allowed) return null;

  const moveSection = (i, d) => setEdit((t) => {
    const s = [...t.sections];
    const j = i + d;
    if (j < 0 || j >= s.length) return t;
    [s[i], s[j]] = [s[j], s[i]];
    return { ...t, sections: s };
  });

  async function upload(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setBusy("logo");
    try { setEdit((t) => ({ ...t, logo_path: "" })); const path = await uploadQuotePhoto(account, f, "logos"); setEdit((t) => ({ ...t, logo_path: path })); }
    catch (x) { setMsg(x.message); }
    setBusy("");
  }
  async function save() {
    setBusy("save");
    const res = await saveTemplate(account, { ...edit, is_default: edit.is_default || !(list || []).length });
    setBusy("");
    if (res.error) return setMsg(res.error);
    setList(await loadTemplates());
    setEdit(null);
    setMsg("Template saved.");
  }
  async function remove() {
    if (!armed) return setArmed(true);
    const err = await deleteTemplate(edit);
    setArmed(false);
    if (err) return setMsg(err);
    setList(await loadTemplates());
    setEdit(null);
  }

  return (
    <section className="panel">
      <h2><Palette size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Quote look</h2>
      <p className="muted small">Your logo, colours and layout on the quotes clients see. The default is used unless you pick another on a quote.</p>
      {list === null ? <Loader2 className="spin" size={18} /> : !edit ? (
        <>
          <ul className="tag-rows">
            {list.map((t) => (
              <li key={t.id}>
                <span className="tpl-row"><i style={{ background: t.color }} />{t.name}{t.is_default && <span className="tpl-default"><Star size={11} /> Default</span>}</span>
                <button className="ghost-sm" onClick={() => { setEdit({ ...BLANK_TEMPLATE, ...t }); setArmed(false); }}>Edit</button>
              </li>
            ))}
          </ul>
          <button className="add-more" onClick={() => setEdit({ ...BLANK_TEMPLATE, name: list.length ? `Template ${list.length + 1}` : "My template" })}><Plus size={15} /> New template</button>
        </>
      ) : (
        <div className="tpl-edit">
          <label className="field"><span>Name</span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={40} /></label>
          <div className="field"><span>Logo</span>
            <div className="tpl-logo">
              {edit.logo_path ? <img src={mediaUrl(edit.logo_path)} alt="Logo" /> : <span className="muted small">No logo: your initials show instead.</span>}
              <button type="button" className="ghost-sm" onClick={() => logo.current && logo.current.click()} disabled={busy === "logo"}>
                {busy === "logo" ? <Loader2 size={15} className="spin" /> : <Upload size={15} />} {edit.logo_path ? "Change" : "Upload"}
              </button>
              {edit.logo_path && <button type="button" className="icon-plain" onClick={() => setEdit({ ...edit, logo_path: "" })} aria-label="Remove logo"><X size={16} /></button>}
            </div>
            <input ref={logo} type="file" accept="image/*" hidden onChange={upload} />
          </div>
          <div className="form-2">
            <label className="field"><span>Brand colour</span><input type="color" className="tpl-color" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></label>
            <label className="field"><span>Text / accent</span><input type="color" className="tpl-color" value={edit.accent} onChange={(e) => setEdit({ ...edit, accent: e.target.value })} /></label>
          </div>
          <div className="field"><span>Font</span>
            <div className="lead-chips">
              {[["modern", "Modern"], ["classic", "Classic"], ["rounded", "Rounded"]].map(([k, l]) => <button type="button" key={k} className={edit.font === k ? "on" : ""} onClick={() => setEdit({ ...edit, font: k })}>{l}</button>)}
            </div>
          </div>
          <div className="field"><span>Header</span>
            <div className="lead-chips">
              {[["left", "Logo left"], ["center", "Logo centred"]].map(([k, l]) => <button type="button" key={k} className={edit.header === k ? "on" : ""} onClick={() => setEdit({ ...edit, header: k })}>{l}</button>)}
            </div>
          </div>
          <div className="field"><span>Section order</span>
            <ul className="tpl-sections">
              {edit.sections.map((s, i) => (
                <li key={s}><span>{SECTION_LABELS[s] || s}</span>
                  <button type="button" className="icon-plain" onClick={() => moveSection(i, -1)} disabled={i === 0} aria-label="Move up"><ArrowUp size={15} /></button>
                  <button type="button" className="icon-plain" onClick={() => moveSection(i, 1)} disabled={i === edit.sections.length - 1} aria-label="Move down"><ArrowDown size={15} /></button>
                </li>
              ))}
            </ul>
          </div>
          <label className="qb-switch"><input type="checkbox" checked={!!edit.is_default} onChange={(e) => setEdit({ ...edit, is_default: e.target.checked })} /><span>Use as default</span></label>

          <p className="muted small" style={{ marginTop: 14 }}>Preview</p>
          <div className="tpl-preview pq"><QuoteView q={{ ...SAMPLE, company: (account.company && account.company.name) || SAMPLE.company, template: edit }} /></div>

          <div className="row-actions">
            {edit.id && <button className={`danger-btn${armed ? " armed" : ""}`} onClick={remove}><Trash2 size={15} /> {armed ? "Tap again" : "Delete"}</button>}
            <span className="grow" />
            <button className="ghost-sm" onClick={() => setEdit(null)}>Cancel</button>
            <button className="primary-sm" onClick={save} disabled={busy === "save"}>{busy === "save" ? <Loader2 size={16} className="spin" /> : "Save template"}</button>
          </div>
        </div>
      )}
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}
