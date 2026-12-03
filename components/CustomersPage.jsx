"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, X, Building2, ChevronRight, ChevronLeft, Trash2, Phone, Pencil, MapPin, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import HubTabs from "@/components/HubTabs";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { SearchBar } from "@/components/ListTools";
import { matches, invoiceBalance, ACTIVE_JOB, canSeePrices } from "@/lib/clients";
import { money } from "@/lib/quoteMath";
import AddressInput from "@/components/AddressInput";
import { LEAD_SOURCES, LEAD_BY_KEY, PHONE_LABELS, EMAIL_LABELS, withoutNewColumns } from "@/lib/leadSources";

const PAGE_SIZE = 50;

export default function CustomersPage() {
  const account = useAccount();
  const [list, setList] = useState(null);
  const [extra, setExtra] = useState({ props: [], quotes: [], jobs: [], invoices: [] });
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState(() => new Set());
  const [bulkArmed, setBulkArmed] = useState(false);
  const [armedId, setArmedId] = useState(null); // row delete: first tap arms, second deletes
  const [editingClient, setEditingClient] = useState(null);

  const cloud = account && account.mode === "cloud";
  const canWrite = canWriteWork(account);
  const prices = canSeePrices(account);

  async function load() {
    if (!cloud) {
      setList(localList("customers").sort((a, b) => a.name.localeCompare(b.name)));
      setExtra({ props: localList("properties"), quotes: [], jobs: localList("jobs"), invoices: [] });
      return;
    }
    const [c, p, qu, j, inv] = await Promise.all([
      supabase.from("customers").select("*").order("name"),
      supabase.from("properties").select("customer_id, address"),
      supabase.from("quotes").select("customer_id, status"),
      supabase.from("jobs").select("customer_id, status"),
      supabase.from("invoices").select("customer_id, status, total, amount_paid"),
    ]);
    if (c.error) setMsg("Clients aren't set up in the database yet. Run the SQL files in supabase/.");
    setList(c.data || []);
    setExtra({ props: p.data || [], quotes: qu.data || [], jobs: j.data || [], invoices: inv.data || [] });
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  // "2 quotes · 1 job · $450 owed" for each client
  const summary = useMemo(() => {
    const by = {};
    const get = (id) => (by[id] = by[id] || { quotes: 0, jobs: 0, owed: 0, props: [] });
    for (const x of extra.props) if (x.customer_id) get(x.customer_id).props.push(x);
    for (const x of extra.quotes) if (x.customer_id && (x.status === "draft" || x.status === "sent")) get(x.customer_id).quotes++;
    for (const x of extra.jobs) if (x.customer_id && ACTIVE_JOB.includes(x.status)) get(x.customer_id).jobs++;
    for (const x of extra.invoices) {
      if (x.customer_id && ["sent", "partially_paid", "overdue"].includes(x.status)) get(x.customer_id).owed += invoiceBalance(x);
    }
    return by;
  }, [extra]);

  const shown = useMemo(
    () => (list || []).filter((c) => matches(q, c, ...((summary[c.id] && summary[c.id].props) || []))),
    [list, q, summary]
  );

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;

  async function add(form) {
    if (!cloud) {
      localInsert("customers", form);
    } else {
      let { error } = await supabase.from("customers").insert({ ...form, company_id: account.company.id, created_by: account.user.id });
      if (error && /company|extra_|lead_source|column/.test(error.message || "")) {
        // 011/012 SQL not run yet: save the basics
        ({ error } = await supabase.from("customers").insert({ ...withoutNewColumns(form), company_id: account.company.id, created_by: account.user.id }));
      }
      if (error) return error.message;
    }
    setAdding(false);
    await load();
    return null;
  }

  async function saveEdit(id, form) {
    if (!cloud) localUpdate("customers", id, form);
    else {
      let { error } = await supabase.from("customers").update({ ...form, updated_at: new Date().toISOString() }).eq("id", id);
      if (error && /company|updated_at|extra_|lead_source|column/.test(error.message || "")) {
        ({ error } = await supabase.from("customers").update(withoutNewColumns(form)).eq("id", id));
      }
      if (error) return error.message;
    }
    setEditingClient(null);
    await load();
    return null;
  }

  async function removeClients(ids) {
    if (!cloud) ids.forEach((id) => localDelete("customers", id));
    else {
      const { error } = await supabase.from("customers").delete().in("id", ids);
      if (error) { setMsg(error.message); return false; }
    }
    setPicked((cur) => { const n = new Set(cur); ids.forEach((id) => n.delete(id)); return n; });
    await load();
    return true;
  }

  async function deleteOne(c) {
    if (armedId !== c.id) {
      setArmedId(c.id);
      setTimeout(() => setArmedId((cur) => (cur === c.id ? null : cur)), 4000);
      return;
    }
    setArmedId(null);
    if (await removeClients([c.id])) setMsg(`Deleted ${c.name}.`);
  }

  async function deletePicked() {
    if (!bulkArmed) { setBulkArmed(true); return; }
    setBulkArmed(false);
    const n = picked.size;
    if (await removeClients([...picked])) setMsg(`Deleted ${n} client${n === 1 ? "" : "s"}.`);
  }

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const pg = Math.min(page, pages - 1);
  const pageRows = shown.slice(pg * PAGE_SIZE, pg * PAGE_SIZE + PAGE_SIZE);
  const allOnPage = pageRows.length > 0 && pageRows.every((c) => picked.has(c.id));
  const togglePick = (id) => setPicked((cur) => { const n = new Set(cur); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const togglePage = () => setPicked((cur) => {
    const n = new Set(cur);
    pageRows.forEach((c) => (allOnPage ? n.delete(c.id) : n.add(c.id)));
    return n;
  });

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Clients</h1>
        {canWrite && <button className="hub-plus" onClick={() => setAdding(true)} aria-label="Add client"><Plus size={22} /></button>}
      </header>
      <HubTabs />
      {msg && <p className="auth-msg">{msg}</p>}

      <SearchBar value={q} onChange={(v) => { setQ(v); setPage(0); }} />

      {list.length === 0 ? (
        <section className="panel">
          <div className="empty-state">
            <b>No clients yet</b>
            <p className="muted small">Add your first client, or they&rsquo;ll be added automatically when you make a quote.</p>
            {canWrite && <button className="primary" onClick={() => setAdding(true)}>Add client</button>}
          </div>
        </section>
      ) : (
        <>
          <div className="crow-top">
            <span className="muted small">
              {shown.length === 0 ? "No matches" : `Showing ${pg * PAGE_SIZE + 1}–${pg * PAGE_SIZE + pageRows.length} of ${shown.length}`}
            </span>
            {canWrite && pageRows.length > 0 && (
              <label className="pick-all"><input type="checkbox" checked={allOnPage} onChange={togglePage} /> Select page</label>
            )}
          </div>

          {picked.size > 0 && (
            <div className="bulk-bar">
              <b>{picked.size} selected</b>
              <button className="ghost" onClick={() => { setPicked(new Set()); setBulkArmed(false); }}>Clear</button>
              <button className={`danger-btn${bulkArmed ? " armed" : ""}`} onClick={deletePicked}>
                <Trash2 size={15} /> {bulkArmed ? `Tap again to delete ${picked.size}` : "Delete"}
              </button>
            </div>
          )}

          <ul className="crows">
            {pageRows.map((c, i) => {
              const s = summary[c.id] || { quotes: 0, jobs: 0, owed: 0, props: [] };
              const addr = c.address || (s.props[0] && s.props[0].address) || "";
              const tel = (c.phone || "").replace(/[^\d+]/g, "");
              const armed = armedId === c.id;
              return (
                <li key={c.id} className={picked.has(c.id) ? "picked" : ""} style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}>
                  {canWrite && (
                    <input type="checkbox" className="crow-pick" checked={picked.has(c.id)} onChange={() => togglePick(c.id)} aria-label={`Select ${c.name}`} />
                  )}
                  <Link href={`/customers/${c.id}`} className="crow-main">
                    <div className="avatar">{(c.name || "?").slice(0, 1).toUpperCase()}</div>
                    <div className="grow">
                      <b>{c.name}</b>
                      {c.company && c.company !== c.name && <span className="ccompany"><Building2 size={12} /> {c.company}</span>}
                      {addr ? <span className="muted small"><MapPin size={12} /> {addr}</span> : <span className="muted small">No address yet</span>}
                      {prices && s.owed > 0 && <span className="csum owed">{money(s.owed)} owed</span>}
                    </div>
                  </Link>
                  <div className="crow-btns">
                    {tel && <a className="sq-btn" href={`tel:${tel}`} aria-label={`Call ${c.name}`}><Phone size={18} /></a>}
                    {canWrite && <button className="sq-btn" onClick={() => setEditingClient(c)} aria-label={`Edit ${c.name}`}><Pencil size={17} /></button>}
                    {canWrite && (
                      <button className={`sq-btn del${armed ? " armed" : ""}`} onClick={() => deleteOne(c)}
                        aria-label={armed ? `Tap again to delete ${c.name}` : `Delete ${c.name}`}>
                        {armed ? <Check size={18} /> : <Trash2 size={17} />}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {pages > 1 && (
            <div className="pager">
              <button className="ghost" disabled={pg === 0} onClick={() => setPage(pg - 1)}><ChevronLeft size={18} /> Previous</button>
              <span className="muted small">Page {pg + 1} of {pages}</span>
              <button className="ghost" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>Next <ChevronRight size={18} /></button>
            </div>
          )}
        </>
      )}

      {adding && <ClientForm title="Add client" onClose={() => setAdding(false)} onSave={add} />}
      {editingClient && (
        <ClientForm title="Edit client" initial={editingClient} onClose={() => setEditingClient(null)} onSave={(f) => saveEdit(editingClient.id, f)} />
      )}
    </div>
  );
}

const cleanExtras = (rows) =>
  (rows || []).map((r) => ({ label: r.label || "", value: (r.value || "").trim() })).filter((r) => r.value);

// One extra phone or email: label menu, the value, and a remove button.
function ExtraRows({ rows, labels, type, onChange, addText }) {
  // onChange gets a function of the latest rows, so quick taps never undo each other
  const change = (fn) => onChange(fn);
  const update = (i, patch) => change((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <>
      {rows.map((r, i) => (
        <div className="extra-row" key={i}>
          <select value={r.label} onChange={(e) => update(i, { label: e.target.value })} aria-label="Label">
            {labels.map((l) => <option key={l}>{l}</option>)}
          </select>
          <input type={type} value={r.value} onChange={(e) => update(i, { value: e.target.value })}
            autoFocus={!r.value && i === rows.length - 1} aria-label={`${r.label} ${type === "tel" ? "phone" : "email"}`} />
          <button type="button" className="icon-plain" onClick={() => change((cur) => cur.filter((_, j) => j !== i))} aria-label="Remove">
            <Trash2 size={17} />
          </button>
        </div>
      ))}
      <button type="button" className="add-more" onClick={() => change((cur) => [...cur, { label: labels[1] || labels[0], value: "" }])}>
        <Plus size={15} /> {addText}
      </button>
    </>
  );
}

export function ClientForm({ title, initial, onClose, onSave }) {
  const [f, setF] = useState({
    name: "", company: "", phone: "", email: "", address: "", notes: "",
    lead_source: "", lead_source_detail: "",
    ...(initial || {}),
    extra_phones: (initial && Array.isArray(initial.extra_phones)) ? initial.extra_phones : [],
    extra_emails: (initial && Array.isArray(initial.extra_emails)) ? initial.extra_emails : [],
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => { const v = e.target.value; setF((p) => ({ ...p, [k]: v })); };
  const src = LEAD_BY_KEY[f.lead_source];

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const problem = await onSave({
      name: f.name.trim(),
      company: (f.company || "").trim(),
      phone: f.phone || "",
      email: (f.email || "").trim(),
      address: (f.address || "").trim(),
      notes: f.notes || "",
      extra_phones: cleanExtras(f.extra_phones),
      extra_emails: cleanExtras(f.extra_emails),
      lead_source: f.lead_source || "",
      lead_source_detail: src && src.detail ? (f.lead_source_detail || "").trim() : "",
    });
    if (problem) {
      setErr(problem);
      setBusy(false);
    }
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label={title}>
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>{title}</h2>
        <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} required autoFocus /></label>
        <label className="field"><span>Company (optional)</span><input value={f.company || ""} onChange={set("company")} /></label>

        <label className="field"><span>Phone</span><input type="tel" value={f.phone || ""} onChange={set("phone")} /></label>
        <ExtraRows rows={f.extra_phones} labels={PHONE_LABELS} type="tel" addText="Add another phone"
          onChange={(fn) => setF((p) => ({ ...p, extra_phones: fn(p.extra_phones) }))} />

        <label className="field"><span>Email</span><input type="email" value={f.email || ""} onChange={set("email")} /></label>
        <ExtraRows rows={f.extra_emails} labels={EMAIL_LABELS} type="email" addText="Add another email"
          onChange={(fn) => setF((p) => ({ ...p, extra_emails: fn(p.extra_emails) }))} />

        <div className="field"><span>Billing address</span>
          <AddressInput value={f.address || ""} onChange={(v) => setF((p) => ({ ...p, address: v }))} />
        </div>

        <div className="field"><span>How did they hear about you?</span>
          <div className="lead-chips" role="radiogroup">
            {LEAD_SOURCES.map((s) => (
              <button type="button" key={s.key} role="radio" aria-checked={f.lead_source === s.key}
                className={f.lead_source === s.key ? "on" : ""}
                onClick={() => setF((p) => ({ ...p, lead_source: p.lead_source === s.key ? "" : s.key }))}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
        {src && src.detail && (
          <label className="field"><span>{src.detail}</span>
            <input value={f.lead_source_detail || ""} onChange={set("lead_source_detail")} autoFocus={!f.lead_source_detail} />
          </label>
        )}

        <label className="field"><span>Notes</span><textarea rows={3} value={f.notes || ""} onChange={set("notes")} /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy || !f.name.trim()}>{busy ? <Loader2 size={20} className="spin" /> : "Save client"}</button>
      </form>
    </div>
  );
}
