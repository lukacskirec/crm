"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Trash2, Images, X } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { mediaUrl } from "@/lib/quoteBuilder";
import { loadJobPhotos, addJobPhotos, deleteJobPhoto, photoToGallery } from "@/lib/field";

const KINDS = [["before", "Before"], ["during", "During"], ["after", "After"]];

// Before / during / after photos on a job. Crew on the job can add; managers can send good ones to a gallery.
export default function JobPhotos({ account, job, services = [] }) {
  const manager = isManager(account);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [view, setView] = useState(null);
  const input = useRef(null);
  const kindFor = useRef("before");

  const load = async () => { const r = await loadJobPhotos(job.id); setErr(r.error || ""); setRows(r.rows); };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [job.id]);

  async function onFiles(e) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setBusy(kindFor.current);
    try { const er = await addJobPhotos(account, job, files, kindFor.current); if (er) setErr(er); } catch (x) { setErr(x.message); }
    setBusy("");
    load();
  }
  const svc = services.find((s) => s.key === job.service) ? job.service : (services[0] || {}).key;

  return (
    <section className="panel">
      <h2 className="card-label">Photos</h2>
      {err && <p className="auth-msg">{err}</p>}
      {KINDS.map(([k, label]) => {
        const list = (rows || []).filter((p) => p.kind === k);
        return (
          <div key={k} className="jph-group">
            <div className="sec-head"><b className="jph-kind">{label}</b>
              <button className="ghost-sm" disabled={!!busy} onClick={() => { kindFor.current = k; input.current && input.current.click(); }}>
                {busy === k ? <Loader2 size={15} className="spin" /> : <Camera size={15} />} Add
              </button>
            </div>
            {list.length > 0 ? (
              <div className="jph-grid">
                {list.map((p) => <button key={p.id} className="jph-cell" onClick={() => setView(p)}><img src={mediaUrl(p.path)} alt={`${label} photo`} loading="lazy" /></button>)}
              </div>
            ) : <small className="muted">No {label.toLowerCase()} photos yet.</small>}
          </div>
        );
      })}
      <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={onFiles} />

      {view && (
        <div className="dash-overlay" onClick={() => setView(null)}>
          <div className="dash-sheet glass jph-view" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Photo">
            <button className="icon-plain sheet-x" onClick={() => setView(null)} aria-label="Close"><X size={22} /></button>
            <img src={mediaUrl(view.path)} alt="" />
            <p className="muted small">{view.kind} · {view.taken_by_name || "Teammate"} · {new Date(view.created_at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}</p>
            <div className="row-actions">
              {manager && svc && (
                <button className="ghost-sm" onClick={async () => { const er = await photoToGallery(account, view, svc); setErr(er || `Added to the ${(services.find((s) => s.key === svc) || {}).label || ""} gallery.`); setView(null); }}>
                  <Images size={15} /> Add to past projects gallery
                </button>
              )}
              {(manager || view.taken_by === account.user.id) && (
                <button className="ghost-sm danger" onClick={async () => { if (!window.confirm("Delete this photo?")) return; const er = await deleteJobPhoto(view); if (er) setErr(er); setView(null); load(); }}><Trash2 size={15} /> Delete</button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
