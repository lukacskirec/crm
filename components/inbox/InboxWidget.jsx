"use client";

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadInbox, filterThreads, preview, whenShort, prettyPhone, INBOX_READ } from "@/lib/inbox";

// Dashboard: unread texts and the latest conversations. Tapping opens the Inbox.
export default function InboxWidget({ size, account }) {
  const [data, setData] = useState(null);
  const company = account && account.company ? account.company.id : null;
  useEffect(() => {
    if (!company) return;
    let alive = true;
    let t = null;
    const load = () => loadInbox().then((r) => { if (alive) setData(r); });
    load();
    const ch = supabase.channel(`inbox-widget-${company}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `company_id=eq.${company}` }, () => { clearTimeout(t); t = setTimeout(load, 300); })
      .subscribe();
    window.addEventListener(INBOX_READ, load);
    return () => { alive = false; clearTimeout(t); supabase.removeChannel(ch); window.removeEventListener(INBOX_READ, load); };
  }, [company]);

  const live = data ? filterThreads(data.list, "all") : [];
  const unread = live.reduce((n, x) => n + (x.unread || 0), 0);
  const head = <div className="stat-label"><MessageCircle size={16} /> <span>Inbox</span>{unread > 0 && <em className="chat-badge">{unread > 99 ? "99+" : unread}</em>}</div>;
  if (!data) return <div className="cw">{head}<div className="stat-value">—</div></div>;
  if (data.error) return <div className="cw">{head}<p className="stat-sub">The Inbox isn&rsquo;t switched on yet.</p></div>;
  if (size === "small") return <div className="cw">{head}<div className="stat-value">{unread}</div><p className="stat-sub">{unread === 1 ? "unread text" : "unread texts"}</p></div>;
  const rows = live.slice(0, size === "tall" ? 5 : 3);
  return (
    <div className={`cw cw-${size}`}>
      {head}
      {!rows.length ? <p className="stat-sub cw-empty">No texts yet.</p> : (
        <ul className="cw-list">
          {rows.map((t) => (
            <li key={t.thread_key} className={t.unread ? "ib-w-unread" : ""}>
              <b>{(t.name || prettyPhone(t.phone)).split(" ")[0]}</b>
              <span className="cw-text">{preview(t)}</span>
              <small className="muted">{whenShort(t.last_at)}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
