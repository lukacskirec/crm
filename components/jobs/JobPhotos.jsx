"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Trash2, Images, X, Clock, CloudOff } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { mediaUrl } from "@/lib/quoteBuilder";
import { loadJobPhotos, deleteJobPhoto, photoToGallery } from "@/lib/field";
import { sendOrSave, listOutbox, pendingPhotoUrl, isOffline, isNetError, OUTBOX_EVENT } from "@/lib/offline";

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

  const [noSignal, setNoSignal] = useState(false);
  const [pending, setPending] = useState([]); // photos taken with no signal, still on this phone
  const load = async () => {
    const r = isOffline() ? { rows: [], error: "Failed to fetch" } : await loadJobPhotos(job.id);
    const off = !!r.error && isNetError({ message: r.error });
    setNoSignal(off);
    setErr(off ? "" : r.error || "");
    if (!off || rows === null) setRows(r.rows);
    const mine = (await listOutbox()).filter((i) => i.type === "photo" && i.jobId === job.id);
    const withUrls = await Promise.all(mine.map(async (i) => ({ id: i.id, kind: i.payload.kind, failed: i.status === "failed", url: await pendingPhotoUrl(i.id) })));
    setPending((old) => { old.forEach((p) => p.url && URL.revokeObjectURL(p.url)); return withUrls; });
  };
  useEffect(() => {
    load();
    const upd = () => load();
    window.addEventListener(OUTBOX_EVENT, upd);
    return () => window.removeEventListener(OUTBOX_EVENT, upd);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [job.id]);

  // each photo uploads now with signal, or waits on this phone and uploads by itself later
  async function onFiles(e) {
    const files = [...(e.target.files || [])].slice(0, 12);
    e.target.value = "";
    if (!files.length) return;
    setBusy(kindFor.current); setErr("");
    for (const f of files) {
      const r = await sendOrSave(account, "photo", { job: job.id, kind: kindFor.current, name: job.customer_name || "" }, { file: f });
      if (!r.ok) { setErr(r.error); break; }
    }
    setBusy("");
    load();
  }
  const svc = services.find((s) => s.key === job.service) ? job.service : (services[0] || {}).key;

  return (
    <section className="panel">
      <h2 className="card-label">Photos</h2>
      {err && <p className="auth-msg">{err}</p>}
      {noSignal && <p className="muted small off-note"><CloudOff size={13} /> No signal: photos you take are saved on this phone and upload by themselves. The team&rsquo;s photos show when you&rsquo;re back in signal.</p>}
      {KINDS.map(([k, label]) => {
        const list = (rows || []).filter((p) => p.kind === k);
        const waiting = pending.filter((p) => p.kind === k);
        return (
          <div key={k} className="jph-group">
            <div className="sec-head"><b className="jph-kind">{label}</b>
              <button className="ghost-sm" disabled={!!busy} onClick={() => { kindFor.current = k; input.current && input.current.click(); }}>
                {busy === k ? <Loader2 size={15} className="spin" /> : <Camera size={15} />} Add
              </button>
            </div>
            {list.length + waiting.length > 0 ? (
              <div className="jph-grid">
                {list.map((p) => <button key={p.id} className="jph-cell" onClick={() => setView(p)}><img src={mediaUrl(p.path)} alt={`${label} photo`} loading="lazy" /></button>)}
                {waiting.map((p) => (
                  <span key={p.id} className={`jph-cell jph-wait${p.failed ? " bad" : ""}`} title={p.failed ? "Couldn't upload: see the sync list" : "Saved on this phone, uploads when there's signal"}>
                    {p.url && <img src={p.url} alt={`${label} photo waiting to upload`} />}
                    <em><Clock size={12} /> {p.failed ? "Not sent" : "Waiting"}</em>
                  </span>
                ))}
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
