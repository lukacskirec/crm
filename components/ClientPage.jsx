"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Loader2, Phone, MessageSquare, Mail, MapPin, Building2, Pencil, Plus, Trash2, Home, Store,
  Ruler, Trees, KeyRound, PawPrint, Droplets, Camera, X, FileText, Hammer, Receipt, Tag, Tags, RotateCcw, ChevronRight,
  Clock, UserPlus, Send, Eye, CheckCircle2, XCircle, CalendarCheck, CalendarPlus, BadgeCheck, DollarSign, StickyNote, PenLine,
} from "lucide-react";

const TL_ICONS = {
  client: UserPlus, quote_draft: PenLine, quote_sent: Send, quote_viewed: Eye, quote_approved: CheckCircle2, quote_declined: XCircle,
  job_scheduled: CalendarCheck, job_added: CalendarPlus, job_done: BadgeCheck, invoice_sent: Receipt, payment: DollarSign, note: StickyNote, confirmation: Send,
};
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { useAccount, useAccess, PlanGate, canWriteWork } from "@/components/AppShell";
import { ClientForm } from "@/components/CustomersPage";
import AddressInput from "@/components/AddressInput";
import { leadLabel, withoutNewColumns } from "@/lib/leadSources";
import { StatusPill } from "@/components/ListTools";
import { SegTabs } from "@/components/HubTabs";
import ClientNotes from "@/components/ClientNotes";
import ClientMessages from "@/components/ClientMessages";
import DesignsSection from "@/components/DesignsSection";
import { ClientContracts } from "@/components/quote/QuoteContract";
import { textingReady } from "@/lib/sms";
import { useTags, TagChips, TagPicker, DoNotServiceWarning } from "@/components/Tags";
import { isDoNotService } from "@/lib/tags";
import { buildTimeline, timelineWhen } from "@/lib/timeline";
import { loadClientConfirmations } from "@/lib/confirmations";
import { loadClientFollowups } from "@/lib/followups";
import ClientAuto from "@/components/ClientAuto";
import ClientReferrals from "@/components/referrals/ClientReferrals";
import {
  quoteView, QUOTE_VIEW, JOB_STATUS_BY_KEY, invoiceView, INVOICE_VIEW, invoiceBalance, invoiceNumber,
  canSeePrices, canManageMoney, clientStatus,
} from "@/lib/clients";
import { money } from "@/lib/quoteMath";
import { uploadPropertyPhoto, removePropertyPhoto, photoUrls } from "@/lib/photos";
import { formatJobDay } from "@/components/SchedulePage";
import { setupMsg } from "@/lib/dbUpdates";
import SuggestText from "@/components/SuggestText";
import { ACCESS_NOTES } from "@/lib/suggestions";
import { qbLinks } from "@/lib/accounting";
import { needs070, without070, billsAsCompany } from "@/lib/billing";

export default function ClientPage({ id }) {
  const account = useAccount();
  const access = useAccess();
  const router = useRouter();
  const [c, setC] = useState(null);
  const [inQb, setInQb] = useState(false);
  useEffect(() => { if (id) qbLinks("customer", [id]).then((l) => setInQb(l.has(id))); }, [id]);
  const [props, setProps] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [urls, setUrls] = useState({});
  const [editing, setEditing] = useState(false);
  const [propForm, setPropForm] = useState(null); // null | {} (new) | property
  const [confirmDel, setConfirmDel] = useState(false);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState("overview");
  const [payments, setPayments] = useState([]);
  const [noteRows, setNoteRows] = useState([]);
  const [confirms, setConfirms] = useState([]);
  const [followupHist, setFollowupHist] = useState([]);
  const [tagging, setTagging] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const tagList = useTags(account);
  const [unread, setUnread] = useState(0);
  const [smsReady, setSmsReady] = useState(false);
  const [noteCount, setNoteCount] = useState(0);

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
      setNoteRows(localList("client_notes").filter((n) => n.customer_id === id));
      return;
    }
    const { data, error } = await supabase.from("customers").select("*").eq("id", id).maybeSingle();
    if (error || !data) return setMsg("Couldn't find that client.");
    setC(data);
    const [p, qu, j, inv, nt] = await Promise.all([
      supabase.from("properties").select("*").eq("customer_id", id).order("created_at"),
      supabase.from("quotes").select("*").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("jobs").select("*").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("invoices").select("id, number, status, total, amount_paid, due_date, created_at, sent_at").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("client_notes").select("id, body, created_at").eq("customer_id", id),
    ]);
    const invIds = (inv.data || []).map((x) => x.id);
    const pay = invIds.length && canManageMoney(account)
      ? await supabase.from("payments").select("id, invoice_id, amount, paid_on, method, note, created_at").in("invoice_id", invIds)
      : { data: [] };
    setPayments(pay.data || []);
    const ur = await supabase.from("messages").select("id", { count: "exact", head: true }).eq("customer_id", id).eq("direction", "in").is("read_at", null);
    setUnread(ur.error ? 0 : ur.count || 0);
    setNoteRows(nt.error ? [] : nt.data || []);
    setConfirms(await loadClientConfirmations(id));
    if (cloud) loadClientFollowups(id).then(setFollowupHist);
    setProps(p.data || []);
    setQuotes(qu.data || []);
    setJobs(j.data || []);
    setInvoices(inv.data || []);
    setUrls(await photoUrls((p.data || []).flatMap((x) => x.photos || [])));
  }

  useEffect(() => {
    if (account) textingReady(account).then(setSmsReady);
  }, [account]);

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
      if (error && needs070(error.message)) ({ error } = await supabase.from("customers").update({ ...without070(form), updated_at: new Date().toISOString() }).eq("id", id));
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
  const billed = invoices.filter((inv) => inv.status !== "draft");
  const invoiced = billed.reduce((s, inv) => s + Number(inv.total || 0), 0);
  const paid = billed.reduce((s, inv) => s + Number(inv.amount_paid || 0), 0);
  const status = clientStatus({ quotes, jobs, invoices });
  const lastDone = jobs.filter((j) => j.status === "done")
    .sort((a, b) => new Date(b.completed_at || b.updated_at || b.created_at) - new Date(a.completed_at || a.updated_at || a.created_at))[0];
  const timeline = buildTimeline({ client: c, quotes, jobs, invoices, payments, notes: noteRows, confirmations: confirms, followups: followupHist, prices, money_: money_ && cloud });

  async function saveTags(tags) {
    setC((x) => ({ ...x, tags }));
    if (!cloud) return localUpdate("customers", id, { tags });
    const { error } = await supabase.from("customers").update({ tags, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setMsg(/tags|column/.test(error.message) ? setupMsg("013") : error.message);
  }

  const workCount = (prices ? quotes.length : 0) + jobs.length + (money_ ? invoices.length : 0);
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "work", label: "Work", count: workCount || null },
    { key: "messages", label: "Messages", count: unread || null },
    { key: "notes", label: "Notes", count: noteCount || null },
  ];

  return (
    <div className="page">
      <div className="page-top back-row"><Link href="/customers" className="back-link"><ArrowLeft size={17} /> Clients</Link></div>
      <header className="chead">
        <div className="avatar xl">{(c.name || "?").slice(0, 1).toUpperCase()}</div>
        <div className="grow chead-text">
          <h1>{c.name}{inQb && <span className="qb-badge big" title="This client is in QuickBooks">QB ✓</span>}</h1>
          {c.company && c.company !== c.name && <p className="ccompany big"><Building2 size={14} /> {c.company}{billsAsCompany(c) && <em className="bills-tag" data-act="bills-tag">Bills as company</em>}</p>}
          <div className="chead-tags">
            <StatusPill label={status.label} hue={status.hue} />
            <TagChips names={c.tags || []} list={tagList} />
            {canWrite && <button className="tag-add" onClick={() => setTagging(true)}><Tags size={13} /> {(c.tags || []).length ? "Edit tags" : "Add tag"}</button>}
          </div>
        </div>
        <div className="chead-btns">
          {smsReady
            ? <button className="primary-sm" onClick={() => setTab("messages")}><MessageSquare size={17} /> Text</button>
            : digits && <a className="primary-sm" href={`sms:${digits}`}><MessageSquare size={17} /> Text</a>}
          {canWrite && <button className="ghost-sm" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>}
        </div>
      </header>
      {isDoNotService(c) && <DoNotServiceWarning client={c} />}
      {canWrite && status.key === "past" && lastDone && (
        <Link className="book-again-bar" href={`/jobs?new=1&copy=${lastDone.id}`}>
          <RotateCcw size={17} />
          <span className="grow">Book again<small>Copy of {lastDone.service || "their last job"}</small></span>
          <ChevronRight size={18} />
        </Link>
      )}

      <div className="cquick">
        {digits && <a href={`tel:${digits}`}><Phone size={17} /> {c.phone}</a>}
        {c.email && <a href={`mailto:${c.email}`}><Mail size={17} /> {c.email}</a>}
        {c.address && <a href={`https://maps.google.com/?q=${encodeURIComponent(c.address)}`} target="_blank" rel="noreferrer"><MapPin size={17} /> {c.address}</a>}
        {!digits && !c.email && !c.address && <span className="muted small">No contact details yet.</span>}
      </div>
      {msg && <p className="auth-msg">{msg}</p>}

      <SegTabs tabs={tabs} value={tab} onChange={setTab} label="Client sections" />

      {tab === "overview" && (
        <>
          {money_ && cloud && (
            <div className="cstats">
              <div><span>Invoiced</span><b>{money(invoiced)}</b></div>
              <div><span>Paid</span><b className="good">{money(paid)}</b></div>
              <div><span>Balance</span><b className={owed > 0 ? "warn" : ""}>{money(owed)}</b></div>
            </div>
          )}

          <section className="panel">
            <h2 className="card-label">Contact info</h2>
            {c.phone && <InfoRow icon={Phone} k="Phone" v={c.phone} href={`tel:${digits}`} />}
            {(c.extra_phones || []).map((p, i) => (
              <InfoRow key={`p${i}`} icon={Phone} k={p.label || "Phone"} v={p.value} href={`tel:${(p.value || "").replace(/[^\d+]/g, "")}`} />
            ))}
            {c.email && <InfoRow icon={Mail} k="Email" v={c.email} href={`mailto:${c.email}`} />}
            {(c.extra_emails || []).map((m, i) => (
              <InfoRow key={`m${i}`} icon={Mail} k={m.label || "Email"} v={m.value} href={`mailto:${m.value}`} />
            ))}
            {c.lead_source && <InfoRow icon={Tag} k="Source" v={leadLabel(c.lead_source, c.lead_source_detail)} />}
            {!c.phone && !c.email && !c.lead_source && <p className="muted small">Nothing yet. Tap Edit to add a phone, email or where they found you.</p>}
          </section>

          {cloud && <ClientAuto client={c} canWrite={canWrite} onChange={(p) => setC((x) => ({ ...x, ...p }))} />}
          {cloud && canWrite && <ClientReferrals account={account} client={c} />}

          <section className="panel">
            <h2 className="card-label">Recent activity</h2>
            <ul className="tline">
              {(showAll ? timeline : timeline.slice(0, 10)).map((t) => {
                const Icon = TL_ICONS[t.kind] || Clock;
                const inner = (
                  <>
                    <span className={`tl-dot k-${t.kind}`}><Icon size={14} /></span>
                    <span className="grow">{t.text}</span>
                    <span className="tl-when">{timelineWhen(t.at)}</span>
                  </>
                );
                return <li key={t.key}>{t.href ? <Link href={t.href}>{inner}</Link> : <div>{inner}</div>}</li>;
              })}
            </ul>
            {timeline.length > 10 && (
              <button className="add-more" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show less" : `Show all ${timeline.length}`}</button>
            )}
          </section>

      <section className="panel">
        <div className="sec-head">
          <h2 className="card-label">Addresses</h2>
          {canWrite && <button className="dash-add" onClick={() => setPropForm({})}><Plus size={15} /> Job site</button>}
        </div>
        {c.address && (
          <div className="crow-info"><MapPin size={17} /><span className="k">Billing</span><span className="v">{c.address}</span></div>
        )}
        {props.length === 0 ? (
          <p className="muted small">No job sites yet. Add one to keep lot size, lawn area, gate codes, irrigation and photos in one place.</p>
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

          {canWrite && (
            <div className="row-actions" style={{ marginTop: 18 }}>
              {confirmDel && <button className="ghost" onClick={() => setConfirmDel(false)}>Keep</button>}
              <button className={`danger-btn${confirmDel ? " armed" : ""}`} onClick={deleteClient}>
                <Trash2 size={15} /> {confirmDel ? "Tap again to delete this client" : "Delete client"}
              </button>
            </div>
          )}
        </>
      )}

      {tab === "work" && (
        <>
            {prices && (
        <Related
          title="Quotes" icon={FileText} count={quotes.length}
          addHref={canWrite ? `/quotes/new?customer=${id}` : null} addLabel="Create quote"
          empty="No quotes yet."
          rows={quotes.map((q) => {
            const v = QUOTE_VIEW[quoteView(q)];
            return { key: q.id, href: `/quotes/${q.id}`, title: q.title || "Quote", right: money(q.total), pill: v };
          })}
        />
      )}
      {access.state("designs") === "on" && <DesignsSection account={account} client={c} properties={props} canWrite={canWrite} />}
      {cloud && prices && <ClientContracts customerId={c.id} />}
      <Related
        title="Jobs" icon={Hammer} count={jobs.length}
        addHref={canWrite ? `/jobs?new=1&customer=${id}` : null} addLabel="Create job"
        empty="No jobs yet."
        rows={jobs.map((j) => {
          const st = JOB_STATUS_BY_KEY[j.status] || JOB_STATUS_BY_KEY.scheduled;
          return {
            key: j.id, href: `/jobs?open=${j.id}`, title: j.service || j.address || "Job",
            sub: j.scheduled_on ? formatJobDay(j.scheduled_on) : "Not scheduled",
            right: prices && j.price != null ? money(j.price) : "", pill: st,
            actions: j.status === "done" ? [
              money_ && cloud && { href: `/invoices/new?job=${j.id}`, label: "Create invoice", icon: Receipt },
              canWrite && { href: `/jobs?new=1&copy=${j.id}`, label: "Book again", icon: RotateCcw },
            ].filter(Boolean) : [],
          };
        })}
      />
      {money_ && (
        <Related
          title="Invoices" icon={Receipt} count={invoices.length}
          addHref={cloud ? `/invoices/new?customer=${id}` : null} addLabel="Create invoice"
          empty={cloud ? "No invoices yet. Create one here, or from a completed job." : "Sign in to make invoices."}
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

        </>
      )}

      {tab === "messages" && !access.can("texting") && <PlanGate tool="texting" />}
      {tab === "messages" && access.can("texting") && (
        <ClientMessages account={account} client={c} jobs={jobs} canWrite={canWrite}
          onClientChange={(patch) => setC((x) => ({ ...x, ...patch }))} onRead={() => setUnread(0)} />
      )}

      {tab === "notes" && (
        <ClientNotes account={account} customerId={id} profileNote={c.notes} canWrite={canWrite} onCount={setNoteCount} />
      )}

      {tagging && (
        <div className="dash-overlay" onClick={() => setTagging(false)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Tags">
            <div className="grab" />
            <button type="button" className="icon-plain sheet-x" onClick={() => setTagging(false)} aria-label="Close"><X size={22} /></button>
            <h2>Tags</h2>
            <TagPicker value={c.tags || []} list={tagList} onChange={saveTags} />
            <button className="primary" onClick={() => setTagging(false)}>Done</button>
          </div>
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

function InfoRow({ icon: Icon, k, v, href }) {
  return (
    <div className="crow-info">
      <Icon size={17} /><span className="k">{k}</span>
      {href ? <a className="v" href={href}>{v}</a> : <span className="v">{v}</span>}
    </div>
  );
}

function Related({ title, icon: Icon, rows, addHref, addLabel, empty, count }) {
  return (
    <section className="panel">
      <div className="sec-head">
        <h2><Icon size={17} style={{ verticalAlign: -3, marginRight: 6 }} />{title}{count != null && <span className="sec-count">({count})</span>}</h2>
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
              {r.actions && r.actions.length > 0 && (
                <div className="rel-actions">
                  {r.actions.map((a) => { const I = a.icon; return <Link key={a.label} className="rel-action" href={a.href}><I size={14} /> {a.label}</Link>; })}
                </div>
              )}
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
      setErr(/properties|bucket|storage/i.test(e2.message || "") ? setupMsg("011") : e2.message);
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
        <label className="field"><span>Access notes</span><SuggestText multiline rows={2} value={f.access_notes} onChange={set("access_notes")} suggestion={ACCESS_NOTES} /></label>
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
