"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Loader2, Phone, MessageSquare, Mail, MapPin, Building2, Pencil, Plus, Trash2, Home, Store,
  Ruler, Trees, KeyRound, PawPrint, Droplets, Camera, X, FileText, Hammer, Receipt,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { ClientForm } from "@/components/CustomersPage";
import AddressInput from "@/components/AddressInput";
import { leadLabel, withoutNewColumns } from "@/lib/leadSources";
import { StatusPill } from "@/components/ListTools";
import {
  quoteView, QUOTE_VIEW, JOB_STATUS_BY_KEY, invoiceView, INVOICE_VIEW, invoiceBalance, invoiceNumber,
  canSeePrices, canManageMoney,
} from "@/lib/clients";
import { money } from "@/lib/quoteMath";
import { uploadPropertyPhoto, removePropertyPhoto, photoUrls } from "@/lib/photos";
import { formatJobDay } from "@/components/SchedulePage";

export default function ClientPage({ id }) {
  const account = useAccount();
  const router = useRouter();
  const [c, setC] = useState(null);
  const [props, setProps] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [urls, setUrls] = useState({});
  const [editing, setEditing] = useState(false);
  const [propForm, setPropForm] = useState(null); // null | {} (new) | property
  const [confirmDel, setConfirmDel] = useState(false);
  const [msg, setMsg] = useState("");

  const cloud = account && account.mode === "cloud";
  const canWrite = canWriteWork(account);
  const prices = canSeePrices(account);
  const money_ = canManageMoney(account);

  async function load() {
    if (!cloud) {
      const found = localList("customers").find((x) => x.id === id);
      if (!found) return setMsg("Couldn't find that client.");
      setC(found);
      setProps(localList("properties").filter((p) => p.customer_id === id));
      setJobs(localList("jobs").filter((j) => j.customer_id === id));
      return;
    }
    const { data, error } = await supabase.from("customers").select("*").eq("id", id).maybeSingle();
    if (error || !data) return setMsg("Couldn't find that client.");
    setC(data);
    const [p, qu, j, inv] = await Promise.all([
      supabase.from("properties").select("*").eq("customer_id", id).order("created_at"),
      supabase.from("quotes").select("id, title, status, viewed_at, total, created_at").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("jobs").select("id, service, address, status, scheduled_on, start_time, price").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("invoices").select("id, number, status, total, amount_paid, due_date, created_at").eq("customer_id", id).order("created_at", { ascending: false }),
    ]);
    setProps(p.data || []);
    setQuotes(qu.data || []);
    setJobs(j.data || []);
    setInvoices(inv.data || []);
    setUrls(await photoUrls((p.data || []).flatMap((x) => x.photos || [])));
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, id]);

  if (!account || (!c && !msg)) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!c) return <div className="page"><p className="auth-msg">{msg}</p><Link href="/customers" className="link">Back to clients</Link></div>;

  async function saveClient(form) {
    if (!cloud) {
      localUpdate("customers", id, form);
    } else {
      let { error } = await supabase.from("customers").update({ ...form, updated_at: new Date().toISOString() }).eq("id", id);
      if (error && /company|updated_at|extra_|lead_source|column/.test(error.message || "")) {
        ({ error } = await supabase.from("customers").update(withoutNewColumns(form)).eq("id", id));
      }
      if (error) return error.message;
    }
    setEditing(false);
    load();
    return null;
  }

  async function deleteClient() {
    if (!confirmDel) return setConfirmDel(true);
    if (!cloud) localDelete("customers", id);
    else {
      const { error } = await supabase.from("customers").delete().eq("id", id);
      if (error) return setMsg(error.message);
    }
    router.replace("/customers");
  }

  const digits = (c.phone || "").replace(/[^\d+]/g, "");
  const owed = invoices.reduce((s, inv) => s + (["sent", "partially_paid", "overdue"].includes(inv.status) ? invoiceBalance(inv) : 0), 0);

  return (
    <div className="page">
      <header className="page-top">
        <Link href="/customers" className="icon-plain" aria-label="Back to clients"><ArrowLeft size={22} /></Link>
        <h1 className="grow">{c.name}</h1>
        {canWrite && <button className="icon-plain" onClick={() => setEditing(true)} aria-label="Edit client"><Pencil size={19} /></button>}
      </header>
      {msg && <p className="auth-msg">{msg}</p>}

      {/* contact */}
      <section className="panel ccard">
        {c.company && <p className="ccompany big"><Building2 size={15} /> {c.company}</p>}
        <div className="cbtns">
          {digits && <a className="cbtn" href={`tel:${digits}`}><Phone size={18} /> Call</a>}
          {digits && <a className="cbtn" href={`sms:${digits}`}><MessageSquare size={18} /> Text</a>}
          {c.email && <a className="cbtn" href={`mailto:${c.email}`}><Mail size={18} /> Email</a>}
          {c.address && <a className="cbtn" href={`https://maps.google.com/?q=${encodeURIComponent(c.address)}`} target="_blank" rel="noreferrer"><MapPin size={18} /> Map</a>}
        </div>
        <dl className="cinfo">
          {c.phone && <><dt>Phone</dt><dd>{c.phone}</dd></>}
          {(c.extra_phones || []).map((p, i) => (
            <Fragment key={`p${i}`}><dt>{p.label || "Phone"}</dt><dd><a href={`tel:${(p.value || "").replace(/[^\d+]/g, "")}`}>{p.value}</a></dd></Fragment>
          ))}
          {c.email && <><dt>Email</dt><dd>{c.email}</dd></>}
          {(c.extra_emails || []).map((m, i) => (
            <Fragment key={`m${i}`}><dt>{m.label ? `${m.label} email` : "Email"}</dt><dd><a href={`mailto:${m.value}`}>{m.value}</a></dd></Fragment>
          ))}
          {c.address && <><dt>Billing address</dt><dd>{c.address}</dd></>}
          {c.lead_source && <><dt>Heard about us</dt><dd>{leadLabel(c.lead_source, c.lead_source_detail)}</dd></>}
          {c.notes && <><dt>Notes</dt><dd>{c.notes}</dd></>}
        </dl>
        {prices && owed > 0 && <p className="cowed">{money(owed)} owed</p>}
      </section>

      {/* properties */}
      <section className="panel">
        <div className="sec-head">
          <h2>Properties</h2>
          {canWrite && <button className="dash-add" onClick={() => setPropForm({})}><Plus size={15} /> Add</button>}
        </div>
        {props.length === 0 ? (
          <p className="muted small">No properties yet. Add one to keep lot size, lawn area, gate codes, irrigation and photos in one place.</p>
        ) : (
          props.map((p) => (
            <div key={p.id} className="prop">
              <div className="prop-head">
                {p.property_type === "commercial" ? <Store size={18} /> : <Home size={18} />}
                <div className="grow">
                  <b>{p.label || p.address || "Property"}</b>
                  {p.label && p.address && <span className="muted small">{p.address}</span>}
                </div>
                {canWrite && <button className="icon-plain" onClick={() => setPropForm(p)} aria-label="Edit property"><Pencil size={17} /></button>}
              </div>
              <div className="prop-facts">
                <span>{p.property_type === "commercial" ? "Commercial" : "Residential"}</span>
                {p.lot_size && <span><Ruler size={13} /> Lot {p.lot_size}</span>}
                {p.lawn_sqft != null && <span><Trees size={13} /> {Number(p.lawn_sqft).toLocaleString()} sq ft lawn</span>}
                {p.has_irrigation && (
                  <span><Droplets size={13} /> Irrigation{p.irrigation_zones ? ` · ${p.irrigation_zones} zones` : ""}{p.controller_location ? ` · controller: ${p.controller_location}` : ""}</span>
                )}
                {p.pets && <span><PawPrint size={13} /> {p.pets}</span>}
              </div>
              {p.access_notes && <p className="prop-access"><KeyRound size={14} /> {p.access_notes}</p>}
              {p.notes && <p className="muted small">{p.notes}</p>}
              {(p.photos || []).length > 0 && (
                <div className="prop-photos">
                  {p.photos.map((path) => urls[path] && (
                    <a key={path} href={urls[path]} target="_blank" rel="noreferrer"><img src={urls[path]} alt="Property photo" loading="lazy" /></a>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </section>

      {/* quotes / jobs / invoices */}
      {prices && (
        <Related
          title="Quotes" icon={FileText}
          addHref={canWrite ? `/quotes/new?customer=${id}` : null} addLabel="New quote"
          empty="No quotes yet."
          rows={quotes.map((q) => {
            const v = QUOTE_VIEW[quoteView(q)];
            return { key: q.id, href: `/quotes/${q.id}`, title: q.title || "Quote", right: money(q.total), pill: v };
          })}
        />
      )}
      <Related
        title="Jobs" icon={Hammer}
        addHref={canWrite ? `/jobs?new=1&customer=${id}` : null} addLabel="New job"
        empty="No jobs yet."
        rows={jobs.map((j) => {
          const st = JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled;
          return {
            key: j.id, href: `/jobs?open=${j.id}`, title: j.service || j.address || "Job",
            sub: j.scheduled_on ? formatJobDay(j.scheduled_on) : "Not scheduled",
            right: prices && j.price != null ? money(j.price) : "", pill: st,
          };
        })}
      />
      {money_ && cloud && (
        <Related
          title="Invoices" icon={Receipt}
          addHref={`/invoices/new?customer=${id}`} addLabel="New invoice"
          empty="No invoices yet."
          rows={invoices.map((inv) => {
            const v = INVOICE_VIEW[invoiceView(inv)];
            const bal = invoiceBalance(inv);
            return {
              key: inv.id, href: `/invoices/${inv.id}`, title: invoiceNumber(inv),
              sub: bal > 0 && inv.status !== "draft" ? `${money(bal)} owing` : "",
              right: money(inv.total), pill: v,
            };
          })}
        />
      )}

      {canWrite && (
        <div className="row-actions" style={{ marginTop: 18 }}>
          {confirmDel && <button className="ghost" onClick={() => setConfirmDel(false)}>Keep</button>}
          <button className={`danger-btn${confirmDel ? " armed" : ""}`} onClick={deleteClient}>
            <Trash2 size={15} /> {confirmDel ? "Tap again to delete this client" : "Delete client"}
          </button>
        </div>
      )}

      {editing && <ClientForm title="Edit client" initial={c} onClose={() => setEditing(false)} onSave={saveClient} />}
      {propForm && (
        <PropertyForm
          account={account}
          customerId={id}
          initial={propForm.id ? propForm : { address: c.address || "" }}
          urls={urls}
          onClose={() => setPropForm(null)}
          onSaved={() => { setPropForm(null); load(); }}
        />
      )}
    </div>
  );
}

function Related({ title, icon: Icon, rows, addHref, addLabel, empty }) {
  return (
    <section className="panel">
      <div className="sec-head">
        <h2><Icon size={17} style={{ verticalAlign: -3, marginRight: 6 }} />{title}</h2>
        {addHref && <Link href={addHref} className="dash-add"><Plus size={15} /> {addLabel}</Link>}
      </div>
      {rows.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ul className="rel-list">
          {rows.map((r) => (
            <li key={r.key}>
              <Link href={r.href}>
                <div className="grow">
                  <b>{r.title}</b>
                  {r.sub && <span className="muted small">{r.sub}</span>}
                </div>
                <div className="qright">
                  {r.right && <b>{r.right}</b>}
                  <StatusPill label={r.pill.label} hue={r.pill.hue} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const BLANK_PROP = {
  label: "", address: "", property_type: "residential", lot_size: "", lawn_sqft: "", access_notes: "", pets: "",
  has_irrigation: false, irrigation_zones: "", controller_location: "", notes: "", photos: [],
};

function PropertyForm({ account, customerId, initial, urls, onClose, onSaved }) {
  const cloud = account.mode === "cloud";
  const [f, setF] = useState({ ...BLANK_PROP, ...initial, lawn_sqft: initial.lawn_sqft ?? "", irrigation_zones: initial.irrigation_zones ?? "" });
  const [newFiles, setNewFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const num = (v) => (v === "" || v == null ? null : Math.max(0, parseInt(v, 10) || 0));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const row = {
      label: f.label.trim(), address: f.address.trim(), property_type: f.property_type, lot_size: f.lot_size.trim(),
      lawn_sqft: num(f.lawn_sqft), access_notes: f.access_notes, pets: f.pets.trim(), has_irrigation: !!f.has_irrigation,
      irrigation_zones: f.has_irrigation ? num(f.irrigation_zones) : null,
      controller_location: f.has_irrigation ? f.controller_location.trim() : "", notes: f.notes,
    };
    try {
      if (!cloud) {
        if (f.id) localUpdate("properties", f.id, row);
        else localInsert("properties", { ...row, customer_id: customerId, photos: [] });
        return onSaved();
      }
      let id = f.id;
      if (id) {
        const { error } = await supabase.from("properties").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("properties")
          .insert({ ...row, customer_id: customerId, company_id: account.company.id, created_by: account.user.id })
          .select("id")
          .single();
        if (error) throw error;
        id = data.id;
      }
      if (newFiles.length) {
        const paths = [];
        for (const file of newFiles) paths.push(await uploadPropertyPhoto(account.company.id, id, file));
        const { error } = await supabase.from("properties").update({ photos: [...(f.photos || []), ...paths] }).eq("id", id);
        if (error) throw error;
      }
      onSaved();
    } catch (e2) {
      setErr(/properties|bucket|storage/i.test(e2.message || "") ? `${e2.message}. Run supabase/011_clients.sql in Supabase.` : e2.message);
      setBusy(false);
    }
  }

  async function removePhoto(path) {
    const photos = f.photos.filter((p) => p !== path);
    setF({ ...f, photos });
    await supabase.from("properties").update({ photos }).eq("id", f.id);
    removePropertyPhoto(path);
  }

  async function deleteProperty() {
    if (!confirmDel) return setConfirmDel(true);
    if (!cloud) localDelete("properties", f.id);
    else {
      await supabase.from("properties").delete().eq("id", f.id);
      if (f.photos && f.photos.length) supabase.storage.from("property-photos").remove(f.photos);
    }
    onSaved();
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Property">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{f.id ? "Edit property" : "Add property"}</h2>
        <div className="field"><span>Address</span><AddressInput value={f.address} onChange={(v) => setF((p) => ({ ...p, address: v }))} required autoFocus /></div>
        <label className="field"><span>Nickname (optional)</span><input value={f.label} onChange={set("label")} placeholder="e.g. Cottage, Main office" /></label>
        <div className="field">
          <span>Type</span>
          <div className="exp-cats two">
            <button type="button" className={f.property_type === "residential" ? "on" : ""} onClick={() => setF({ ...f, property_type: "residential" })}><Home size={16} /> Residential</button>
            <button type="button" className={f.property_type === "commercial" ? "on" : ""} onClick={() => setF({ ...f, property_type: "commercial" })}><Store size={16} /> Commercial</button>
          </div>
        </div>
        <div className="form-2">
          <label className="field"><span>Lot size</span><input value={f.lot_size} onChange={set("lot_size")} placeholder="e.g. 50 x 120 ft" /></label>
          <label className="field"><span>Lawn / turf (sq ft)</span><input inputMode="numeric" value={f.lawn_sqft} onChange={set("lawn_sqft")} /></label>
        </div>
        <label className="field"><span>Access notes</span><textarea rows={2} value={f.access_notes} onChange={set("access_notes")} placeholder="Gate code, where to park, side door…" /></label>
        <label className="field"><span>Pets on site</span><input value={f.pets} onChange={set("pets")} placeholder="e.g. Friendly dog in the backyard" /></label>
        <label className="toggle-row"><input type="checkbox" checked={!!f.has_irrigation} onChange={set("has_irrigation")} /> Has an irrigation system</label>
        {f.has_irrigation && (
          <div className="form-2">
            <label className="field"><span>Zones</span><input inputMode="numeric" value={f.irrigation_zones} onChange={set("irrigation_zones")} /></label>
            <label className="field"><span>Controller location</span><input value={f.controller_location} onChange={set("controller_location")} placeholder="e.g. Garage, left wall" /></label>
          </div>
        )}
        <label className="field"><span>Notes</span><textarea rows={2} value={f.notes} onChange={set("notes")} /></label>

        {cloud && (
          <div className="field">
            <span>Photos</span>
            <div className="prop-photos edit">
              {(f.photos || []).map((path) => (
                <div key={path} className="ph">
                  {urls[path] && <img src={urls[path]} alt="Property photo" />}
                  <button type="button" onClick={() => removePhoto(path)} aria-label="Remove photo"><X size={14} /></button>
                </div>
              ))}
              {newFiles.map((file, i) => (
                <div key={i} className="ph new">
                  <img src={URL.createObjectURL(file)} alt="New photo" />
                  <button type="button" onClick={() => setNewFiles(newFiles.filter((_, k) => k !== i))} aria-label="Remove photo"><X size={14} /></button>
                </div>
              ))}
              <label className="ph add">
                <Camera size={22} />
                <span>Add</span>
                <input type="file" accept="image/*" multiple hidden onChange={(e) => setNewFiles([...newFiles, ...Array.from(e.target.files || [])])} />
              </label>
            </div>
          </div>
        )}

        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy || !f.address.trim()}>{busy ? <Loader2 size={20} className="spin" /> : "Save property"}</button>
        {f.id && (
          <button type="button" className={`danger-btn${confirmDel ? " armed" : ""}`} style={{ marginTop: 10 }} onClick={deleteProperty}>
            <Trash2 size={15} /> {confirmDel ? "Tap again to delete" : "Delete property"}
          </button>
        )}
      </form>
    </div>
  );
}
