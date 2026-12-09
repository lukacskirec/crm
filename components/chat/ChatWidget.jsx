"use client";

import { useEffect, useState } from "react";
import { MessagesSquare } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadMessages, loadMembers, unreadCount, firstName, timeLabel, dayLabel, CHAT_READ } from "@/lib/teamChat";

// Dashboard: the last few team chat messages and how many you haven't read. Tapping opens the chat.
export default function ChatWidget({ size, account }) {
  const [data, setData] = useState(null);
  const company = account && account.company ? account.company.id : null;
  useEffect(() => {
    if (!company) return;
    let alive = true;
    const load = () => Promise.all([loadMessages(), loadMembers(), unreadCount()]).then(([r, mem, n]) => {
      if (alive) setData({ list: r.list.filter((m) => !m.deleted_at), error: r.error, names: Object.fromEntries(mem.map((m) => [m.id, m.full_name])), unread: n });
    });
    load();
    const ch = supabase.channel(`chat-widget-${company}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "team_messages", filter: `company_id=eq.${company}` }, () => load())
      .subscribe();
    const read = () => setData((d) => (d ? { ...d, unread: 0 } : d));
    window.addEventListener(CHAT_READ, read);
    return () => { alive = false; supabase.removeChannel(ch); window.removeEventListener(CHAT_READ, read); };
  }, [company]);

  const head = (
    <div className="stat-label"><MessagesSquare size={16} /> <span>Team chat</span>
      {data && data.unread > 0 && <em className="chat-badge">{data.unread > 99 ? "99+" : data.unread}</em>}
    </div>
  );
  if (!data) return <div className="cw">{head}<div className="stat-value">—</div></div>;
  if (data.error) return <div className="cw">{head}<p className="stat-sub">Team chat isn&rsquo;t switched on yet.</p></div>;
  const n = size === "large" || size === "tall" ? 5 : 3;
  const last = data.list.slice(-n);
  return (
    <div className={`cw cw-${size}`}>
      {head}
      {!last.length ? <p className="stat-sub cw-empty">No messages yet. Tap to say hi.</p> : (
        <ul className="cw-list">
          {last.map((m) => (
            <li key={m.id}>
              <b>{firstName(data.names[m.sender]) || "Someone"}</b>
              <span className="cw-text">{m.body || (m.photo_path ? "📷 Photo" : "")}</span>
              <small className="muted">{dayLabel(m.created_at) === "Today" ? timeLabel(m.created_at) : dayLabel(m.created_at)}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
