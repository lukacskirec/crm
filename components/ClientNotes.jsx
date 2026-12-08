"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Pin, PinOff, Trash2, StickyNote, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { localList, localInsert, localUpdate, localDelete } from "@/lib/localdb";
import { isManager } from "@/components/AppShell";
import SuggestText from "@/components/SuggestText";
import { JOB_NOTES } from "@/lib/suggestions";

const when = (iso) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) }) +
    " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};

// Dated notes on a client: gate codes, preferences, reminders. Pinned notes stay on top.
export default function ClientNotes({ account, customerId, profileNote, canWrite, onCount }) {
  const cloud = account && account.mode === "cloud";
  const me = cloud && account.user ? account.user.id : null;
  const boss = isManager(account);
  const [notes, setNotes] = useState(null);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(null);
  const [err, setErr] = useState("");

  async function load() {
    let rows;
    if (!cloud) rows = localList("client_notes").filter((n) => n.customer_id === customerId);
    else {
      const { data, error } = await supabase.from("client_notes").select("*").eq("customer_id", customerId).order("created_at", { ascending: false });
      if (error) { setErr(/client_notes|does not exist|schema cache/.test(error.message) ? "Notes need the 012_client_details.sql update in Supabase." : error.message); rows = []; }
      else rows = data || [];
    }
    rows.sort((a, b) => (b.pinned - a.pinned) || (new Date(b.created_at) - new Date(a.created_at)));
    setNotes(rows);
    if (onCount) onCount(rows.length);
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [customerId, cloud]);

  async function add(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setErr("");
    const row = {
      customer_id: customerId, body, pinned: false,
      author_name: (account.profile && account.profile.full_name) || "",
    };
    if (!cloud) localInsert("client_notes", { ...row, created_at: new Date().toISOString() });
    else {
      const { error } = await supabase.from("client_notes").insert({ ...row, company_id: account.company.id, author_id: me });
      if (error) { setErr(error.message); setBusy(false); return; }
    }
    setText("");
    setAdding(false);
    setBusy(false);
    load();
  }

  async function togglePin(n) {
    if (!cloud) localUpdate("client_notes", n.id, { pinned: !n.pinned });
    else {
      const { error } = await supabase.from("client_notes").update({ pinned: !n.pinned }).eq("id", n.id);
      if (error) return setErr(error.message);
    }
    load();
  }

  async function remove(n) {
    if (armed !== n.id) { setArmed(n.id); setTimeout(() => setArmed((a) => (a === n.id ? null : a)), 4000); return; }
    setArmed(null);
    if (!cloud) localDelete("client_notes", n.id);
    else {
      const { error } = await supabase.from("client_notes").delete().eq("id", n.id);
      if (error) return setErr(error.message);
    }
    load();
  }

  const mine = (n) => !cloud || boss || n.author_id === me;

  return (
    <div className="cnotes">
      {canWrite && !adding && (
        <button className="primary wide" onClick={() => setAdding(true)}><Plus size={19} /> Add note</button>
      )}
      {adding && (
        <form className="panel note-new" onSubmit={add}>
          <SuggestText multiline rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus
            suggestion={JOB_NOTES} />
          <div className="row-actions">
            <button type="button" className="ghost" onClick={() => { setAdding(false); setText(""); }}><X size={16} /> Cancel</button>
            <button className="primary-sm" disabled={busy || !text.trim()}>{busy ? <Loader2 size={16} className="spin" /> : "Save note"}</button>
          </div>
        </form>
      )}
      {err && <p className="auth-msg">{err}</p>}

      {profileNote && (
        <section className="panel note pinned">
          <p className="note-meta"><Pin size={13} /> From the client profile</p>
          <p className="note-body">{profileNote}</p>
        </section>
      )}

      {notes === null ? (
        <div style={{ padding: 20, textAlign: "center" }}><Loader2 className="spin" /></div>
      ) : notes.length === 0 && !profileNote ? (
        <div className="empty-big">
          <div className="empty-icon"><StickyNote size={28} /></div>
          <b>No notes yet</b>
          <p className="muted small">Add property access details, preferences or reminders for this client.</p>
        </div>
      ) : (
        notes.map((n) => (
          <section key={n.id} className={`panel note${n.pinned ? " pinned" : ""}`}>
            <p className="note-meta">
              {n.pinned && <Pin size={13} />} {when(n.created_at)}{n.author_name ? ` · ${n.author_name}` : ""}
            </p>
            <p className="note-body">{n.body}</p>
            {canWrite && mine(n) && (
              <div className="note-btns">
                <button className="icon-plain" onClick={() => togglePin(n)} aria-label={n.pinned ? "Unpin note" : "Pin note"}>
                  {n.pinned ? <PinOff size={16} /> : <Pin size={16} />}
                </button>
                <button className={`icon-plain del${armed === n.id ? " armed" : ""}`} onClick={() => remove(n)}
                  aria-label={armed === n.id ? "Tap again to delete note" : "Delete note"}>
                  <Trash2 size={16} />{armed === n.id && <span> Delete?</span>}
                </button>
              </div>
            )}
          </section>
        ))
      )}
    </div>
  );
}
