"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, X, Search, ChevronRight, PencilRuler, Share2, Eye, Sparkles, FileText, FileImage, PencilLine } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList } from "@/lib/localdb";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { SearchBar, FilterChips } from "@/components/ListTools";
import DesignSvg from "@/components/DesignSvg";
import { NewDesignSheet, StudioTiles, STUDIO_ICON } from "@/components/DesignsSection";
import { STUDIOS, STUDIO_KEYS, studioOf } from "@/lib/studios";
import useKeyboardFit from "@/lib/useKeyboardFit";
import DesignMenu from "@/components/designs/DesignMenu";
import DesignTourOffer from "@/components/designs/DesignTourOffer";
import { listAllDesigns, baseImageUrl, countDesign } from "@/lib/designs";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "shared", label: "Shared" },
  { key: "unshared", label: "Not shared" },
  { key: "quoted", label: "Linked to a quote" },
];
const inFilter = (d, f) =>
  f === "all" ? true : f === "shared" ? !!d.share_token : f === "unshared" ? !d.share_token : f === "quoted" ? !!d.quote_id : true;

const day = (ts) => new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const site = (d) => (d.property ? d.property.label || d.property.address : "") || (d.customer && d.customer.address) || "";

// Design Studio (Sales → Design Studio): start a design (sprinkler, landscaping, fence & deck, Christmas lights) and every design in the company.
export default function DesignStudioPage() {
  const account = useAccount();
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [urls, setUrls] = useState({});
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState("all");
  const [adding, setAdding] = useState(false); // false, or the studio type to start ("" = ask)
  const [type, setType] = useState("all");
  const [reload, setReload] = useState(0);
  const canWrite = canWriteWork(account);

  useEffect(() => {
    if (!account) return;
    let live = true;
    (async () => {
      const res = await listAllDesigns(account);
      if (!live) return;
      if (res && res.error) { setErr(res.error); setList([]); return; }
      setList(res);
      // thumbnails: the first screenful straight away, the rest after
      for (const d of res.slice(0, 40)) {
        const u = await baseImageUrl(d.base);
        if (!live) return;
        setUrls((m) => ({ ...m, [d.id]: u }));
      }
    })();
    return () => { live = false; };
  }, [account, reload]);

  const searched = useMemo(() => {
    const t = term.trim().toLowerCase();
    return (list || []).filter((d) => !t || [d.name, d.customer && d.customer.name, site(d), d.property && d.property.address, d.customer && d.customer.address]
      .some((v) => (v || "").toLowerCase().includes(t)));
  }, [list, term]);
  const typed = searched.filter((d) => type === "all" || studioOf(d) === type);
  const shown = typed.filter((d) => inFilter(d, filter));
  const typesUsed = STUDIO_KEYS.filter((k) => (list || []).some((d) => studioOf(d) === k));

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;

  return (
    <div className="page ds-page">
      <header className="page-top">
        <h1 className="grow">Design Studio</h1>
        {canWrite && <button className="dash-add" data-tour="designs-new" onClick={() => setAdding("")}><Plus size={16} /> New design</button>}
      </header>
      {err && <p className="auth-msg">{err}</p>}
      <DesignTourOffer kind="list" />
      {canWrite && (
        <section className="ds-start">
          <h2 className="ds-start-h">Start a design</h2>
          <StudioTiles big onPick={(k) => setAdding(k)} />
          <button type="button" className="ds-sketch-tile" onClick={() => setAdding("sketch")} data-act="start-sketch">
            <i><PencilLine size={22} /></i><span className="grow"><b>Start from a pencil drawing</b><span>Snap a photo of a sketch. The AI asks what each thing is, then renders the yard.</span></span><ChevronRight size={18} />
          </button>
        </section>
      )}

      {list.length > 0 && (
        <>
          <div data-tour="designs-search"><SearchBar value={term} onChange={setTerm} placeholder="Search design, client or address" /></div>
          {typesUsed.length > 1 && (
            <div className="ds-types" data-act="type-filter">
              {[["all", "All types"], ...typesUsed.map((k) => [k, STUDIOS[k].short])].map(([k, l]) => (
                <button key={k} className={type === k ? "on" : ""} onClick={() => setType(k)} data-act={`type-${k}`}>{l} <em>{k === "all" ? searched.length : searched.filter((d) => studioOf(d) === k).length}</em></button>
              ))}
            </div>
          )}
          <FilterChips filters={FILTERS} value={filter} onChange={setFilter} count={(k) => typed.filter((d) => inFilter(d, k)).length} />
        </>
      )}

      <section className="panel">
        {list.length === 0 ? (
          <div className="empty-state">
            <div className="qempty-icon"><PencilRuler size={28} /></div>
            <b>No designs yet</b>
            <p className="muted small">Draw a sprinkler layout, landscaping, a fence or deck, or Christmas lights on a photo of the house, then share it with the client or turn it into a quote.</p>
            {canWrite && <button className="primary" onClick={() => setAdding("")}><Plus size={16} /> New design</button>}
          </div>
        ) : (
          <ul className="ds-list">
            {shown.map((d, i) => {
              const c = countDesign(d.data, d.base);
              const zones = (d.data && d.data.zones ? d.data.zones.length : 0);
              const where = site(d);
              const k = studioOf(d), TypeIcon = STUDIO_ICON[k];
              const items = (d.data && d.data.shapes ? d.data.shapes.length : 0);
              return (
                <li key={d.id} style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
                  <Link href={`/designs/${d.id}?from=list`}>
                    <div className="dz-thumb ds-thumb" style={{ aspectRatio: `${d.base.w} / ${d.base.h}` }}>
                      {urls[d.id] && <img src={urls[d.id]} alt="" loading="lazy" />}
                      {k === "sprinkler" && d.data && d.data.zones && <DesignSvg data={d.data} base={d.base} k={Math.max(d.base.w, d.base.h) / 260} />}
                    </div>
                    <div className="grow">
                      <span className="ds-name"><b>{d.name}</b><em className={`ds-type ds-type-${k}`} data-act="type-tag"><TypeIcon size={11} /> {STUDIOS[k].short}</em></span>
                      <span className="ds-client">{d.customer ? d.customer.name : "No client"}</span>
                      {where && <span className="muted small ds-addr">{where}</span>}
                      <span className="muted small">{k === "sprinkler" ? `${zones} ${zones === 1 ? "zone" : "zones"} · ${c.heads} heads` : `${items} ${items === 1 ? "item" : "items"}`} · Updated {day(d.updated_at)}</span>
                      {(d.share_token || d.client_opened_at || d.renders > 0 || d.quote_id || d.sheet_path) && (
                        <span className="ds-badges">
                          {d.share_token && <em className="ds-b share"><Share2 size={11} /> Shared</em>}
                          {d.client_opened_at && <em className="ds-b open"><Eye size={11} /> Opened {day(d.client_opened_at)}</em>}
                          {d.renders > 0 && <em className="ds-b ai"><Sparkles size={11} /> AI render</em>}
                          {d.quote_id && <em className="ds-b quote"><FileText size={11} /> Quote</em>}
                          {d.sheet_path && <em className="ds-b sheet"><FileImage size={11} /> Plan sheet</em>}
                        </span>
                      )}
                    </div>
                    <ChevronRight size={18} className="muted" />
                  </Link>
                  <DesignMenu account={account} design={d} clientName={d.customer ? d.customer.name : ""} from="list" canWrite={canWrite} onChanged={() => setReload((n) => n + 1)} />
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted small" style={{ padding: 12 }}>No designs match.</li>}
          </ul>
        )}
      </section>

      {adding !== false && <NewDesignFlow account={account} kind={adding === "sketch" ? "landscape" : adding || undefined} sketch={adding === "sketch"} onClose={() => setAdding(false)} />}
    </div>
  );
}

// New design: pick a client, then the normal "New sprinkler layout" sheet (job site, photo or satellite).
function NewDesignFlow({ account, onClose, kind, sketch = false }) {
  const cloud = account.mode === "cloud";
  const [clients, setClients] = useState(null);
  const [q, setQ] = useState("");
  const [client, setClient] = useState(null);
  const [props, setProps] = useState(null);
  const kbFit = useKeyboardFit();
  // close only when the press started on the dark background (not when the keyboard closing moves the sheet under the finger)
  const downOnBg = useRef(false);

  useEffect(() => {
    if (!cloud) { setClients(localList("customers").sort((a, b) => (a.name || "").localeCompare(b.name || ""))); return; }
    supabase.from("customers").select("id, name, phone, address").order("name").limit(3000).then(({ data }) => setClients(data || []));
  }, [cloud]);

  async function pick(c) {
    setClient(c); setProps(null);
    if (!cloud) { setProps(localList("properties").filter((p) => p.customer_id === c.id)); return; }
    const { data } = await supabase.from("properties").select("*").eq("customer_id", c.id).order("created_at");
    setProps(data || []);
  }

  if (client && props) {
    return <NewDesignSheet account={account} client={client} properties={props} onClose={onClose} onBack={() => setClient(null)} from="list" kind={kind} sketch={sketch} />;
  }

  const t = q.trim().toLowerCase();
  const shown = (clients || []).filter((c) => !t || [c.name, c.address, c.phone].some((v) => (v || "").toLowerCase().includes(t))).slice(0, 60);
  return (
    <div className="dash-overlay" style={kbFit} onPointerDown={(e) => { downOnBg.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && downOnBg.current) onClose(); }}>
      <div className="dash-sheet glass ds-picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New design: pick a client">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{sketch ? "Start from a drawing" : kind ? `New ${STUDIOS[kind].label.toLowerCase()}` : "New design"}</h2>
        <p className="muted small">Who is it for?</p>
        <label className="search-box"><Search size={18} /><input value={q} type="search" enterKeyHint="search" onChange={(e) => setQ(e.target.value)} placeholder="Search your clients" /></label>
        {!clients || (client && !props) ? <Loader2 className="spin" /> : (
          <ul className="hl-pick ds-pick">
            {shown.map((c) => (
              <li key={c.id}><button onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}><b>{c.name}</b><em>{c.address || c.phone || ""}</em><ChevronRight size={18} /></button></li>
            ))}
            {shown.length === 0 && <li className="muted small">No clients match. <Link href="/customers?new=1">Add a new client</Link> first.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
