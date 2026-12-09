"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Users, MessagesSquare } from "lucide-react";
import { unreadCount, CHAT_READ } from "@/lib/teamChat";

// "Members | Chat" at the top of Team and Team chat, with the unread count on Chat.
export default function ChatTabs({ on }) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (on === "chat") return;
    unreadCount().then(setUnread);
    const clear = () => setUnread(0);
    window.addEventListener(CHAT_READ, clear);
    return () => window.removeEventListener(CHAT_READ, clear);
  }, [on]);
  return (
    <nav className="segx chat-tabs" aria-label="Team">
      <Link href="/team" className={on === "team" ? "on" : ""} aria-current={on === "team" ? "page" : undefined}><Users size={16} /> Members</Link>
      <Link href="/chat" className={on === "chat" ? "on" : ""} aria-current={on === "chat" ? "page" : undefined}>
        <MessagesSquare size={16} /> Chat{unread > 0 && <em className="chat-badge" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</em>}
      </Link>
    </nav>
  );
}
