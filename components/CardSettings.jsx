"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Camera, Plus, Trash2, Copy, Check, ExternalLink, Share2, IdCard } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { mediaUrl } from "@/lib/quoteBuilder";
import { copyText } from "@/lib/pricing";
import { qrSvg } from "@/lib/qr";

// Your digital business card: what's on it, and the link/QR to share it.
export default function CardSettings({ account }) {
  const [card, setCard] = useState(null);
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const photoRef = useRef(null);
  const workRef = useRef(null);
  const canUpload = account && account.profile && ["owner", "manager", "rep"].includes(account.profile.role);

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    supabase.from("profiles").select("card, card_code, full_name, phone").eq("id", account.user.id).single().then(({ data, error }) => {
      if (error) return setMsg(/card/.test(error.message) ? "Business cards need a quick database update (065)." : error.message);
      const c = { on: false, title: account.profile.role === "owner" ? "Owner" : "", bio: "", phone: data.phone || "", email: account.user.email || "", photo: "", photos: [], rating: true, ...(data.card || {}) };
      setCard(c);
      setSaved(JSON.stringify(c));
      setCode(data.card_code || "");
    });
  }, [account]);

  if (!account || account.mode !== "cloud") return null;
  if (!card) return <section className="panel">{msg ? <p className="muted">{msg}</p> : <Loader2 className="spin" />}</section>;

  const dirty = JSON.stringify(card) !== saved;
  const link = code ? `${window.location.origin}/card/${code}` : "";

  async function upload(file, kind) {
    if (!file) return;
    setBusy(kind);
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${account.company.id}/cards/${account.user.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("quote-media").upload(path, file, { upsert: false, contentType: file.type });
    setBusy("");
    if (error) return setMsg(error.message);
    if (kind === "photo") setCard({ ...card, photo: path });
    else setCard({ ...card, photos: [...(card.photos || []), { path, label: "" }].slice(0, 8) });
  }

  async function save() {
    setBusy("save");
    setMsg("");
    const { data, error } = await supabase.rpc("save_my_card", { p_card: card });
    setBusy("");
    if (error) return setMsg(error.message);
    setCode(data);
    setSaved(JSON.stringify(card));
    setMsg(card.on ? "Saved. Your card is live." : "Saved. Turn it on to share it.");
  }

  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: `${account.profile.full_name} · ${account.company.name}`, url: link }); return; } catch {}
    }
    if (await copyText(link)) { setCopied(true); setTimeout(() => setCopied(false), 1500); }
  }

  return (
    <>
      <section className={`panel cs-live ${card.on && code && !dirty ? "on" : ""}`}>
        <div className="cs-top">
          <span className="cs-ico"><IdCard size={22} /></span>
          <div className="grow">
            <h2>{card.on ? "Your card is on" : "Your digital business card"}</h2>
            <p className="muted small">Text it right after you knock: your photo, reviews, before/after shots, and a button to book online.</p>
          </div>
          <label className="pr-switch big"><input type="checkbox" checked={!!card.on} onChange={(e) => setCard({ ...card, on: e.target.checked })} /><span /></label>
        </div>
        {code && card.on && !dirty && (
          <div className="cs-share">
            <div className="cs-qr" dangerouslySetInnerHTML={{ __html: qrSvg(link, 140) }} />
            <div className="cs-share-side">
              <code>{link.replace(/^https?:\/\//, "")}</code>
              <div className="fl-dl">
                <button className="primary slim" onClick={share}>{copied ? <><Check size={15} /> Copied</> : <><Share2 size={15} /> Share</>}</button>
                <button className="ghost slim" onClick={async () => { if (await copyText(link)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}><Copy size={15} /> Copy</button>
                <a className="ghost slim" href={link} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open</a>
              </div>
              <p className="muted small">Homeowners can scan the QR straight off your phone.</p>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>What&rsquo;s on it</h2>
        <div className="cs-photo-row">
          <button className="cs-photo" onClick={() => photoRef.current && photoRef.current.click()} disabled={!canUpload || busy === "photo"}>
            {card.photo ? <img src={mediaUrl(card.photo)} alt="" /> : busy === "photo" ? <Loader2 className="spin" /> : <Camera size={26} />}
          </button>
          <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files[0], "photo")} />
          <div className="grow">
            <b>{account.profile.full_name}</b>
            <p className="muted small">{account.company.name}</p>
            {!canUpload && <p className="muted small">Ask your manager to add photos.</p>}
          </div>
        </div>
        <label className="field"><span>Title</span><input value={card.title || ""} placeholder="e.g. Window cleaning specialist" onChange={(e) => setCard({ ...card, title: e.target.value })} /></label>
        <label className="field"><span>A line about you</span><textarea rows={2} value={card.bio || ""} maxLength={240} placeholder="Born and raised in Stouffville. 6 years making windows sparkle." onChange={(e) => setCard({ ...card, bio: e.target.value })} /></label>
        <div className="pr-grid2">
          <label className="field"><span>Phone</span><input type="tel" value={card.phone || ""} onChange={(e) => setCard({ ...card, phone: e.target.value })} /></label>
          <label className="field"><span>Email (optional)</span><input type="email" value={card.email || ""} onChange={(e) => setCard({ ...card, email: e.target.value })} /></label>
        </div>
        <label className="toggle-row big"><input type="checkbox" checked={card.rating !== false} onChange={(e) => setCard({ ...card, rating: e.target.checked })} /> Show our star rating</label>

        <p className="pr-h">Before &amp; after photos</p>
        <div className="cs-work">
          {(card.photos || []).map((p, i) => (
            <div key={p.path} className="cs-work-item">
              <img src={mediaUrl(p.path)} alt="" />
              <input value={p.label || ""} placeholder="Caption" onChange={(e) => setCard({ ...card, photos: card.photos.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <button className="icon-plain" onClick={() => setCard({ ...card, photos: card.photos.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 size={14} /></button>
            </div>
          ))}
          {canUpload && (card.photos || []).length < 8 && (
            <button className="cs-work-add" onClick={() => workRef.current && workRef.current.click()} disabled={busy === "work"}>
              {busy === "work" ? <Loader2 className="spin" /> : <><Plus size={20} /> Add photo</>}
            </button>
          )}
          <input ref={workRef} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files[0], "work")} />
        </div>
        {msg && <p className="muted small">{msg}</p>}
      </section>

      {(dirty || !code) && (
        <div className="pr-savebar">
          <span>{dirty ? "Unsaved changes" : "Save to get your link"}</span>
          <button className="primary slim" onClick={save} disabled={busy === "save"}>{busy === "save" ? <Loader2 size={16} className="spin" /> : "Save"}</button>
        </div>
      )}
    </>
  );
}
