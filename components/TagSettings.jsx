"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, Tags } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { STARTER_TAGS, TAG_COLORS, loadTags } from "@/lib/tags";
import { TagChips } from "@/components/Tags";

// Owners and managers add their own client tags. The starter tags are always there.
export default function TagSettings({ account }) {
  const [list, setList] = useState(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(TAG_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(null);
  const [msg, setMsg] = useState("");
  const allowed = account && account.mode === "cloud" && isManager(account);

  async function refresh() { setList(await loadTags(account, true)); }
  useEffect(() => { if (allowed) refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [allowed]);
  if (!allowed) return null;

  async function add(e) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if ((list || []).some((t) => t.name.toLowerCase() === n.toLowerCase())) return setMsg(`"${n}" is already a tag.`);
    setBusy(true);
    const { error } = await supabase.from("company_tags").insert({ company_id: account.company.id, name: n, color });
    setBusy(false);
    if (error) return setMsg(/company_tags|does not exist|schema cache/.test(error.message) ? "Run supabase/013_tags_rebook.sql in Supabase to add your own tags." : error.message);
    setName("");
    setMsg(`Added "${n}".`);
    refresh();
  }

  async function remove(t) {
    if (armed !== t.id) { setArmed(t.id); setTimeout(() => setArmed((a) => (a === t.id ? null : a)), 4000); return; }
    setArmed(null);
    const { error } = await supabase.from("company_tags").delete().eq("id", t.id);
    if (error) return setMsg(error.message);
    setMsg(`Removed "${t.name}". Clients keep it until you take it off them.`);
    refresh();
  }

  const own = (list || []).filter((t) => t.custom);
  return (
    <section className="panel">
      <h2><Tags size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Client tags</h2>
      <p className="muted small">Starter tags:</p>
      <TagChips names={STARTER_TAGS.map((t) => t.name)} list={STARTER_TAGS} />
      <p className="muted small" style={{ marginTop: 14 }}>Your tags:</p>
      {list === null ? <Loader2 className="spin" size={18} /> : own.length === 0 ? (
        <p className="muted small">None yet. Add tags like &ldquo;Hedge trimming&rdquo; or &ldquo;Snow removal&rdquo;.</p>
      ) : (
        <ul className="tag-rows">
          {own.map((t) => (
            <li key={t.id}>
              <TagChips names={[t.name]} list={list} />
              <button className={`icon-plain${armed === t.id ? " armed-text" : ""}`} onClick={() => remove(t)} aria-label={armed === t.id ? `Tap again to remove ${t.name}` : `Remove ${t.name}`}>
                <Trash2 size={16} />{armed === t.id && " Remove?"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="tag-new">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="New tag name" aria-label="New tag name" />
        <div className="tag-colors" role="radiogroup" aria-label="Tag colour">
          {TAG_COLORS.map((c) => (
            <button type="button" key={c} role="radio" aria-checked={color === c} className={color === c ? "on" : ""} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />
          ))}
        </div>
        <button className="primary-sm" disabled={busy || !name.trim()}>{busy ? <Loader2 size={16} className="spin" /> : <><Plus size={16} /> Add tag</>}</button>
      </form>
      {msg && <p className="muted small" style={{ marginTop: 8 }}>{msg}</p>}
    </section>
  );
}
