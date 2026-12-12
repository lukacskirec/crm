"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Droplets, Plus, X, Loader2, ListPlus, Image as ImageIcon, Trash2 } from "lucide-react";
import { mediaUrl } from "@/lib/quoteBuilder";
import { listDesigns, baseImageUrl, renderUrls } from "@/lib/designs";
import DesignSvg from "@/components/DesignSvg";
import { loadRenders, picturesOf, bestPictureBlob, uploadQuotePicture, layoutCaption } from "@/components/designs/designPictures";

// "Sprinkler layout" on the quote: pictures added from Design Studio (shown full width on the client's quote page),
// and "Add from designs" to pick one of the client's designs (its picture, and its parts if wanted).
export default function QuoteLayouts({ q, set, account, canEdit, onLines }) {
  const [picking, setPicking] = useState(false);
  const photos = Array.isArray(q.design_photos) ? q.design_photos : [];
  if (!photos.length && !(canEdit && q.customer_id)) return null;
  const remove = (path) => set({ design_photos: photos.filter((p) => p.path !== path) });
  return (
    <section className="panel ql">
      <div className="sec-head">
        <h2><Droplets size={17} style={{ verticalAlign: -3, marginRight: 6 }} />Sprinkler layout</h2>
        {canEdit && q.customer_id && <button className="dash-add" onClick={() => setPicking(true)} data-act="add-from-designs"><Plus size={15} /> Add from designs</button>}
      </div>
      {photos.length === 0 ? <p className="muted small">Add a layout picture from one of this client&rsquo;s designs. It shows full width on their quote.</p> : (
        <ul className="ql-list">
          {photos.map((p) => (
            <li key={p.path}>
              <img src={mediaUrl(p.path)} alt="" loading="lazy" />
              <span className="grow">{p.caption}</span>
              {canEdit && <button className="icon-plain" onClick={() => remove(p.path)} aria-label={`Remove ${p.caption}`}><Trash2 size={17} /></button>}
            </li>
          ))}
        </ul>
      )}
      {picking && (
        <DesignPicker account={account} customerId={q.customer_id} onClose={() => setPicking(false)}
          onPicked={(design, photo, withLines) => {
            set({ design_photos: [...photos.filter((x) => x.design_id !== design.id), photo], _designId: design.id });
            if (withLines) onLines(design);
            setPicking(false);
          }} />
      )}
    </section>
  );
}

function DesignPicker({ account, customerId, onPicked, onClose }) {
  const [list, setList] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [renders, setRenders] = useState({});
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      const res = await listDesigns(account, customerId);
      const l = res && res.error ? [] : res;
      setList(l);
      const rs = await loadRenders(l.map((d) => d.id));
      setRenders(rs);
      // the best picture's thumbnail (plan sheet / render), or the photo with the drawing
      const paths = l.map((d) => picturesOf(d, rs[d.id] || [])[0]).filter((p) => p.path).map((p) => p.path);
      const signed = paths.length ? await renderUrls(paths) : {};
      const out = {};
      for (const d of l) {
        const best = picturesOf(d, rs[d.id] || [])[0];
        out[d.id] = best.path ? { url: signed[best.path] } : { base: await baseImageUrl(d.base) };
      }
      setThumbs(out);
    })();
  }, [account, customerId]);

  async function go(withLines) {
    setBusy(withLines ? "lines" : "pic"); setErr("");
    try {
      const { blob } = await bestPictureBlob(pick, renders[pick.id] || []);
      const path = await uploadQuotePicture(account, pick, blob);
      onPicked(pick, { path, caption: layoutCaption(pick), design_id: pick.id }, withLines);
    } catch (e) { setErr(e.message || "Couldn't add it."); setBusy(""); }
  }

  return createPortal(
    <div className="dash-overlay" onClick={busy ? undefined : onClose}>
      <div className="dash-sheet glass atq-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add from designs">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close" disabled={!!busy}><X size={22} /></button>
        <h2><Droplets size={19} /> Add from designs</h2>
        {err && <p className="auth-msg">{err}</p>}
        {!pick ? (list === null ? <Loader2 className="spin" /> : list.length === 0 ? <p className="muted">This client has no designs yet. Make one in Design Studio.</p> : (
          <ul className="ql-pick">
            {list.map((d) => {
              const t = thumbs[d.id] || {};
              const best = picturesOf(d, renders[d.id] || [])[0];
              return (
                <li key={d.id}><button onClick={() => setPick(d)} data-act="pick-design">
                  <span className="dz-thumb ql-thumb" style={t.url ? undefined : { aspectRatio: `${d.base.w} / ${d.base.h}` }}>
                    {t.url ? <img src={t.url} alt="" /> : <>{t.base && <img src={t.base} alt="" />}{d.data && d.data.zones && <DesignSvg data={d.data} base={d.base} k={Math.max(d.base.w, d.base.h) / 260} />}</>}
                  </span>
                  <span className="grow"><b>{d.name}</b><em>{best.label}</em></span>
                </button></li>
              );
            })}
          </ul>
        )) : (
          <>
            <p className="atq-for"><b>{pick.name}</b> <button className="link" onClick={() => setPick(null)} disabled={!!busy}>Change</button></p>
            <p className="muted">Also add the parts and equipment as line items?</p>
            <div className="atq-acts">
              <button className="primary-sm" onClick={() => go(true)} disabled={!!busy} data-act="with-lines">{busy === "lines" ? <Loader2 size={15} className="spin" /> : <ListPlus size={15} />} Yes, add the parts</button>
              <button className="ghost-sm" onClick={() => go(false)} disabled={!!busy} data-act="picture-only">{busy === "pic" ? <Loader2 size={15} className="spin" /> : <ImageIcon size={15} />} Just the picture</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
