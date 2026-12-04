"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Trash2, ChevronLeft, ChevronRight, Images } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadServices, mediaUrl } from "@/lib/quoteBuilder";
import { loadGallery, addGalleryPhotos, deleteGalleryPhoto, reorderGallery } from "@/lib/quotePresentation";

// A photo gallery per service (like an Instagram profile) to show past work on quotes.
export default function GallerySettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [services, setServices] = useState([]);
  const [svc, setSvc] = useState("");
  const [photos, setPhotos] = useState(null);
  const [sel, setSel] = useState(null);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const file = useRef(null);

  useEffect(() => {
    if (!allowed) return;
    loadServices(account).then((s) => { setServices(s); if (s[0]) setSvc((cur) => cur || s[0].key); });
  }, [allowed, account]);
  useEffect(() => {
    if (!svc) return;
    setPhotos(null);
    setSel(null);
    loadGallery(svc).then(setPhotos);
  }, [svc]);
  if (!allowed) return null;

  async function add(e) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setBusy(true);
    setMsg("");
    try {
      const err = await addGalleryPhotos(account, svc, files.slice(0, 20));
      if (err) setMsg(err);
    } catch (x) { setMsg(x.message || "Couldn't add those photos."); }
    setPhotos(await loadGallery(svc));
    setBusy(false);
  }
  async function move(dir) {
    const i = photos.findIndex((p) => p.id === sel);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= photos.length) return;
    const next = [...photos];
    [next[i], next[j]] = [next[j], next[i]];
    setPhotos(next);
    await reorderGallery(next);
  }
  async function remove() {
    if (!armed) return setArmed(true);
    const p = photos.find((x) => x.id === sel);
    setArmed(false);
    const err = await deleteGalleryPhoto(p);
    if (err) return setMsg(err);
    setPhotos((x) => x.filter((y) => y.id !== p.id));
    setSel(null);
  }

  const label = (services.find((s) => s.key === svc) || {}).label || "";
  return (
    <section className="panel">
      <h2><Images size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Past project galleries</h2>
      <p className="muted small">Photos of your best work for each service. Turn on &ldquo;Past projects gallery&rdquo; on a quote to show them.</p>
      <div className="lead-chips gal-tabs">
        {services.map((s) => <button type="button" key={s.key} className={svc === s.key ? "on" : ""} onClick={() => setSvc(s.key)}>{s.label}</button>)}
      </div>
      {photos === null ? <Loader2 className="spin" size={18} /> : (
        <div className="gal-grid">
          <button type="button" className="gal-add" onClick={() => file.current && file.current.click()} disabled={busy}>
            {busy ? <Loader2 size={22} className="spin" /> : <Plus size={24} />}<span>Add photos</span>
          </button>
          {photos.map((p) => (
            <button type="button" key={p.id} className={`gal-cell${sel === p.id ? " sel" : ""}`} onClick={() => { setSel(sel === p.id ? null : p.id); setArmed(false); }}>
              <img src={mediaUrl(p.path)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      {photos && photos.length === 0 && <p className="muted small">No {label.toLowerCase()} photos yet.</p>}
      {sel && (
        <div className="gal-bar">
          <button className="ghost-sm" onClick={() => move(-1)} aria-label="Move earlier"><ChevronLeft size={16} /></button>
          <button className="ghost-sm" onClick={() => move(1)} aria-label="Move later"><ChevronRight size={16} /></button>
          <span className="grow" />
          <button className={`danger-btn${armed ? " armed" : ""}`} onClick={remove}><Trash2 size={15} /> {armed ? "Tap again to delete" : "Delete"}</button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={add} />
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}
