"use client";

import { useEffect, useState } from "react";
import { MessageSquareWarning, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fmtStamp } from "@/components/PublicQuote";

// "Jane asked for changes" with their message, on the quote in the app.
export default function ChangeRequests({ q, canHandle, onAllDone }) {
  const [rows, setRows] = useState([]);
  const [showOld, setShowOld] = useState(false);
  useEffect(() => {
    if (!q.id) return;
    supabase.from("quote_change_requests").select("*").eq("quote_id", q.id).order("created_at", { ascending: false }).then(({ data }) => setRows(data || []));
  }, [q.id, q.changes_requested_at, q.status]);
  const open = rows.filter((r) => !r.handled_at);
  const done = rows.filter((r) => r.handled_at);
  if (!rows.length) return null;

  async function handle(r) {
    await supabase.from("quote_change_requests").update({ handled_at: new Date().toISOString() }).eq("id", r.id);
    const left = open.filter((x) => x.id !== r.id);
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, handled_at: new Date().toISOString() } : x)));
    if (!left.length) {
      await supabase.from("quotes").update({ changes_requested_at: null }).eq("id", q.id);
      if (onAllDone) onAllDone();
    }
  }

  return (
    <section className={`panel cr${open.length ? " open" : ""}`}>
      <div className="sec-head"><h2 className="card-label"><MessageSquareWarning size={15} style={{ verticalAlign: -2, marginRight: 4 }} />{open.length ? `Changes requested (${open.length})` : "Change requests"}</h2>
        {done.length > 0 && <button className="qb-mini" onClick={() => setShowOld(!showOld)}>{showOld ? "Hide done" : `${done.length} done`}</button>}</div>
      <ul className="cr-list">
        {[...open, ...(showOld ? done : [])].map((r) => (
          <li key={r.id} className={r.handled_at ? "done" : ""}>
            <p>&ldquo;{r.message}&rdquo;</p>
            <small className="muted">{r.name || q.client_name || "Client"} · {fmtStamp(r.created_at)}{r.handled_at ? ` · done ${fmtStamp(r.handled_at)}` : ""}</small>
            {!r.handled_at && canHandle && <button className="ghost-sm" onClick={() => handle(r)}><Check size={14} /> Done</button>}
          </li>
        ))}
      </ul>
      {open.length > 0 && <p className="muted small">{q.status === "accepted" ? "They already signed: use Change this quote to make the changes and send it for a new signature." : "Edit the quote below, save, then share the link again. The client sees the update right away."}</p>}
    </section>
  );
}
