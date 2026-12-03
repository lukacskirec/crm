"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search, Phone, Mail, MapPin, X, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localDelete } from "@/lib/localdb";
import { useAccount, canWriteWork } from "@/components/AppShell";

export default function CustomersPage() {
  const account = useAccount();
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const [confirmDel, setConfirmDel] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const cloud = account && account.mode === "cloud";
  const canWrite = canWriteWork(account);

  async function load() {
    if (!cloud) return setList(localList("customers").sort((a, b) => a.name.localeCompare(b.name)));
    const { data, error } = await supabase.from("customers").select("*").order("name");
    if (error) setMsg("Customers aren't set up in the database yet. Run supabase/005_app.sql in Supabase.");
    setList(data || []);
  }

  useEffect(() => {
    if (account) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!list) return [];
    if (!term) return list;
    return list.filter((c) => [c.name, c.phone, c.email, c.address].some((v) => (v || "").toLowerCase().includes(term)));
  }, [list, q]);

  if (!account || !list) return <div className="auth"><Loader2 className="spin" /></div>;

  async function add(form) {
    if (!cloud) {
      localInsert("customers", form);
    } else {
      const { error } = await supabase.from("customers").insert({ ...form, company_id: account.company.id, created_by: account.user.id });
      if (error) return error.message;
    }
    setAdding(false);
    await load();
    return null;
  }

  async function remove(c) {
    if (confirmDel !== c.id) return setConfirmDel(c.id);
    setDeleting(true);
    setMsg("");
    if (!cloud) {
      localDelete("customers", c.id);
    } else {
      const { error } = await supabase.from("customers").delete().eq("id", c.id);
      if (error) {
        setMsg(error.message);
        setDeleting(false);
        return;
      }
    }
    setDeleting(false);
    setConfirmDel(null);
    setOpen(null);
    load();
  }

  return (
    <div className="page">
      <header className="page-top">
        <h1 className="grow">Customers</h1>
        {canWrite && <button className="dash-add" onClick={() => setAdding(true)}><Plus size={16} /> Add</button>}
      </header>
      {msg && <p className="auth-msg">{msg}</p>}

      <label className="search-box">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email or address" />
        {q && <button className="icon-plain" onClick={() => setQ("")} aria-label="Clear search"><X size={16} /></button>}
      </label>

      <section className="panel">
        <p className="muted small">{list.length === 0 ? "" : `${shown.length} of ${list.length} customers`}</p>
        {list.length === 0 ? (
          <div className="empty-state">
            <b>No customers yet</b>
            <p className="muted small">Add your first customer to start building your list.</p>
            {canWrite && <button className="primary" onClick={() => setAdding(true)}>Add customer</button>}
          </div>
        ) : (
          <ul className="members">
            {shown.map((c) => (
              <li key={c.id} className="cust" onClick={() => { setOpen(open === c.id ? null : c.id); setConfirmDel(null); }}>
                <div className="avatar">{c.name.slice(0, 1).toUpperCase()}</div>
                <div className="grow">
                  <b>{c.name}</b>
                  <span className="muted small">{c.address || c.phone || c.email || "No details yet"}</span>
                  {open === c.id && (
                    <div className="cust-detail" onClick={(e) => e.stopPropagation()}>
                      {c.phone && <a href={`tel:${c.phone}`}><Phone size={15} /> {c.phone}</a>}
                      {c.email && <a href={`mailto:${c.email}`}><Mail size={15} /> {c.email}</a>}
                      {c.address && (
                        <a href={`https://maps.google.com/?q=${encodeURIComponent(c.address)}`} target="_blank" rel="noreferrer">
                          <MapPin size={15} /> {c.address}
                        </a>
                      )}
                      {c.notes && <p className="muted small">{c.notes}</p>}
                      {canWrite && (
                        <div className="row-actions">
                          {confirmDel === c.id && (
                            <button className="ghost" onClick={() => setConfirmDel(null)}>Keep</button>
                          )}
                          <button className={`danger-btn${confirmDel === c.id ? " armed" : ""}`} onClick={() => remove(c)} disabled={deleting}>
                            {deleting && confirmDel === c.id ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                            {confirmDel === c.id ? "Tap again to delete" : "Delete customer"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
            {shown.length === 0 && <li className="muted">No customers match &ldquo;{q}&rdquo;.</li>}
          </ul>
        )}
      </section>

      {adding && <CustomerForm onClose={() => setAdding(false)} onSave={add} />}
    </div>
  );
}

function CustomerForm({ onClose, onSave }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const problem = await onSave({ ...f, name: f.name.trim() });
    if (problem) {
      setErr(problem);
      setBusy(false);
    }
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Add customer">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Add customer</h2>
        <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} required autoFocus /></label>
        <label className="field"><span>Phone</span><input type="tel" value={f.phone} onChange={set("phone")} /></label>
        <label className="field"><span>Email</span><input type="email" value={f.email} onChange={set("email")} /></label>
        <label className="field"><span>Address</span><input value={f.address} onChange={set("address")} /></label>
        <label className="field"><span>Notes</span><textarea rows={3} value={f.notes} onChange={set("notes")} /></label>
        {err && <p className="auth-msg">{err}</p>}
        <button className="primary" disabled={busy || !f.name.trim()}>{busy ? <Loader2 size={20} className="spin" /> : "Save customer"}</button>
      </form>
    </div>
  );
}
