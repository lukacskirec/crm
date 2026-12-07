"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, MessageSquareText } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { loadTemplates } from "@/lib/sms";
import { setupMsg } from "@/lib/dbUpdates";

// Owners and managers edit the quick replies shown above the text box ({first}, {name}, {company} get filled in).
export default function TemplateSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (allowed) loadTemplates(account).then((t) => setRows(t.map((x) => ({ label: x.label, body: x.body }))));
  }, [allowed, account]);
  if (!allowed) return null;

  const update = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save() {
    const clean = (rows || []).map((r) => ({ label: r.label.trim(), body: r.body.trim() })).filter((r) => r.label && r.body);
    setBusy(true);
    setMsg("");
    const del = await supabase.from("sms_templates").delete().eq("company_id", account.company.id);
    if (del.error) {
      setBusy(false);
      return setMsg(/sms_templates|does not exist|schema cache/.test(del.error.message) ? setupMsg("014") : del.error.message);
    }
    if (clean.length) {
      const { error } = await supabase.from("sms_templates").insert(clean.map((r, i) => ({ ...r, sort: i, company_id: account.company.id })));
      if (error) { setBusy(false); return setMsg(error.message); }
    }
    setBusy(false);
    setRows(clean);
    setMsg("Quick replies saved.");
  }

  return (
    <section className="panel">
      <h2><MessageSquareText size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Text quick replies</h2>
      <p className="muted small">Shown above the text box on a client&rsquo;s Messages tab. Use {"{first}"}, {"{name}"} and {"{company}"} to fill in names.</p>
      {rows === null ? <Loader2 className="spin" size={18} /> : (
        <div className="tmpl-edit">
          {rows.map((r, i) => (
            <div key={i} className="tmpl-item">
              <div className="tmpl-top">
                <input value={r.label} onChange={(e) => update(i, { label: e.target.value })} maxLength={40} placeholder="Button name" aria-label="Button name" />
                <button type="button" className="icon-plain" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label="Remove quick reply"><Trash2 size={16} /></button>
              </div>
              <textarea rows={2} value={r.body} onChange={(e) => update(i, { body: e.target.value })} maxLength={600} aria-label="Message" />
            </div>
          ))}
          <button type="button" className="add-more" onClick={() => setRows((x) => [...x, { label: "", body: "" }])}><Plus size={15} /> Add quick reply</button>
        </div>
      )}
      <div className="row-actions">
        <button className="primary-sm" onClick={save} disabled={busy || rows === null}>{busy ? <Loader2 size={16} className="spin" /> : "Save quick replies"}</button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}
