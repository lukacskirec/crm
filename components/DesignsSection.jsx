"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, X, Camera, Satellite, Droplets, ChevronRight } from "lucide-react";
import DesignSvg from "@/components/DesignSvg";
import useKeyboardFit from "@/lib/useKeyboardFit";
import SatelliteFramer from "@/components/designs/SatelliteFramer";
import { aerialBase } from "@/lib/aerial";
import {
  listDesigns, createDesign, blankData, photoBase, geocodeAddress, hasMapbox, baseImageUrl, countDesign,
} from "@/lib/designs";
import DesignMenu, { SheetViewer } from "@/components/designs/DesignMenu";
import { renderUrls } from "@/lib/designs";

// "Designs (n)" on the client's Work tab: sprinkler layouts for their job sites.
export default function DesignsSection({ account, client, properties, canWrite }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [urls, setUrls] = useState({});
  const [adding, setAdding] = useState(false);
  const [sheets, setSheets] = useState({}); // saved plan sheet links by design
  const [viewing, setViewing] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    (async () => {
      const res = await listDesigns(account, client.id);
      if (res && res.error) { setErr(res.error); setList([]); return; }
      setList(res);
      const out = {};
      for (const d of res.slice(0, 12)) out[d.id] = await baseImageUrl(d.base);
      setUrls(out);
      const withSheet = res.filter((d) => d.sheet_path);
      if (withSheet.length && account.mode === "cloud") {
        const u = await renderUrls(withSheet.map((d) => d.sheet_path));
        setSheets(Object.fromEntries(withSheet.map((d) => [d.id, u[d.sheet_path]]).filter(([, v]) => v)));
      }
    })();
  }, [account, client.id, reload]);

  const siteName = (pid) => { const p = properties.find((x) => x.id === pid); return p ? p.label || p.address : ""; };

  return (
    <section className="panel">
      <div className="sec-head">
        <h2><Droplets size={17} style={{ verticalAlign: -3, marginRight: 6 }} />Designs{list && <span className="sec-count">({list.length})</span>}</h2>
        {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={15} /> New layout</button>}
      </div>
      {err && <p className="muted small">{err}</p>}
      {list === null ? <Loader2 className="spin" size={18} /> : list.length === 0 ? (
        !err && <p className="muted small dz-empty">No designs yet. Draw a sprinkler layout on a photo of the lawn or a satellite view.</p>
      ) : (
        <ul className="dz-list">
          {list.map((d) => {
            const c = countDesign(d.data, d.base);
            return (
              <li key={d.id} className="dz-row-item">
                {sheets[d.id] && (
                  // the saved plan sheet: tap to see it full screen
                  <button type="button" className="dz-thumb dz-sheet-thumb" onClick={() => setViewing({ url: sheets[d.id], title: d.name })} aria-label={`Open the plan sheet for ${d.name}`}>
                    <img src={sheets[d.id]} alt="" loading="lazy" />
                  </button>
                )}
                <Link href={`/designs/${d.id}`}>
                  {!sheets[d.id] && (
                    <div className="dz-thumb" style={{ aspectRatio: `${d.base.w} / ${d.base.h}` }}>
                      {urls[d.id] && <img src={urls[d.id]} alt="" loading="lazy" />}
                      {d.data && d.data.zones && <DesignSvg data={d.data} base={d.base} k={Math.max(d.base.w, d.base.h) / 260} />}
                    </div>
                  )}
                  <div className="grow">
                    <b>{d.name}</b>
                    <span className="muted small">{[siteName(d.property_id), `${c.heads} heads`, `${(d.data.zones || []).length} zones`].filter(Boolean).join(" · ")}</span>
                    <span className="muted small">Updated {new Date(d.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                  </div>
                  <ChevronRight size={18} className="muted" />
                </Link>
                <DesignMenu account={account} design={d} clientName={client.name} canWrite={canWrite} onChanged={() => setReload((n) => n + 1)} />
              </li>
            );
          })}
        </ul>
      )}
      {viewing && <SheetViewer url={viewing.url} title={viewing.title} onClose={() => setViewing(null)} />}
      {adding && <NewDesignSheet account={account} client={client} properties={properties} onClose={() => setAdding(false)} />}
    </section>
  );
}

export function NewDesignSheet({ account, client, properties, onClose, onBack, from }) {
  const router = useRouter();
  const sites = [
    ...properties.map((p) => ({ id: p.id, label: p.label || p.address || "Job site", address: p.address, lat: p.lat, lng: p.lng })),
    ...(client.address && !properties.some((p) => p.address === client.address) ? [{ id: null, label: `Billing: ${client.address}`, address: client.address }] : []),
  ];
  const [name, setName] = useState("Sprinkler layout");
  const [site, setSite] = useState(sites[0] || null);
  const [framing, setFraming] = useState(null); // { lng, lat } while picking the view
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const file = useRef(null);
  const kbFit = useKeyboardFit();
  const downOnBg = useRef(false);

  async function make(base) {
    const d = await createDesign(account, {
      customer_id: client.id, property_id: site ? site.id : null, name: name.trim() || "Sprinkler layout", base, data: blankData(),
    });
    router.push(`/designs/${d.id}${from ? `?from=${from}` : ""}`);
  }

  async function fromPhoto(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setBusy("photo"); setErr("");
    try { await make(await photoBase(account, f)); }
    catch (x) { setErr(x.message || "Couldn't use that photo."); setBusy(""); }
  }

  async function fromSatellite() {
    setBusy("sat"); setErr("");
    try {
      const at = site && site.lat && site.lng ? { lat: site.lat, lng: site.lng } : await geocodeAddress(site && site.address);
      if (!at) { setErr("Couldn't find that address on the map. Check the job site address, or use a photo."); setBusy(""); return; }
      setFraming(at); setBusy("");
    } catch (x) { setErr(x.message || "Couldn't find that address."); setBusy(""); }
  }

  return (
    <div className="dash-overlay" style={kbFit} onPointerDown={(e) => { downOnBg.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && downOnBg.current) onClose(); }}>
      <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New layout">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>New sprinkler layout</h2>
        {onBack && <p className="muted small dz-for">For <b>{client.name}</b> · <button type="button" className="link" onClick={onBack}>Change client</button></p>}
        <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
        {sites.length > 0 && (
          <div className="field"><span>Job site</span>
            <div className="lead-chips">
              {sites.map((s) => (
                <button type="button" key={s.id || "billing"} className={site === s ? "on" : ""} onClick={() => setSite(s)}>{s.label}</button>
              ))}
            </div>
          </div>
        )}
        <div className="dz-new-opts">
          <button type="button" className="dz-opt" onClick={() => file.current && file.current.click()} disabled={!!busy}>
            {busy === "photo" ? <Loader2 size={22} className="spin" /> : <Camera size={22} />}
            <b>Photo</b><span>Take or upload a photo of the lawn</span>
          </button>
          <button type="button" className="dz-opt" onClick={fromSatellite} disabled={!!busy || !hasMapbox() || !site || !site.address}>
            {busy === "sat" ? <Loader2 size={22} className="spin" /> : <Satellite size={22} />}
            <b>Satellite view</b><span>{!site || !site.address ? "Needs a job site address" : "Fit the whole property, with real distances in feet"}</span>
          </button>
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={fromPhoto} />
        {err && <p className="auth-msg">{err}</p>}
      </div>
      {framing && <SatelliteFramer at={framing} onClose={() => setFraming(null)} onUse={async (v) => make(await aerialBase(account, v))} />}
    </div>
  );
}
