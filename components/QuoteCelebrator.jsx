"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import { celebrate, unlockAudioOnFirstTap } from "@/lib/celebrate";
import { money } from "@/lib/quoteMath";

const SEEN_KEY = "celebrated_quotes_v1";
const RECENT_MS = 3 * 60 * 1000;

function seen(id) {
  try {
    const list = JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
    if (list.includes(id)) return true;
    localStorage.setItem(SEEN_KEY, JSON.stringify([...list.slice(-49), id]));
  } catch {}
  return false;
}

function soundsOn(userId) {
  try {
    const s = JSON.parse(localStorage.getItem(`settings_v1_${userId || "local"}`) || "{}");
    return s.celebrationSounds !== false;
  } catch {
    return true;
  }
}

// Mounted once for the whole app. When a client approves a quote, everyone on the team
// with Crewly open gets confetti, the party horn and a toast (via Supabase Realtime).
export default function QuoteCelebrator() {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    unlockAudioOnFirstTap();
    if (!hasSupabase) return;
    let channel = null;
    let userId = null;

    async function start() {
      if (channel) supabase.removeChannel(channel);
      channel = null;
      const acc = await getAccount();
      if (!acc.user || !acc.company) return;
      if (acc.profile && acc.profile.role === "crew") return; // crew don't see prices
      userId = acc.user.id;
      channel = supabase
        .channel(`quote-approvals-${Math.random().toString(36).slice(2)}`)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "quotes" }, (payload) => {
          const q = payload.new || {};
          if (q.status !== "accepted" || !q.approved_at) return;
          if (q.company_id && q.company_id !== acc.company.id) return;
          if (Date.now() - new Date(q.approved_at).getTime() > RECENT_MS) return;
          if (seen(q.id)) return;
          celebrate({ sound: soundsOn(userId) });
          setToast({ id: q.id, name: (q.client_name || "A client").split(" ")[0], total: q.total });
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setToast(null), 9000);
        })
        .subscribe();
    }

    start();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(start, 0);
    });
    return () => {
      if (channel) supabase.removeChannel(channel);
      sub.subscription.unsubscribe();
      clearTimeout(timer.current);
    };
  }, []);

  if (!toast) return null;
  return (
    <div className="win-toast" role="status" aria-live="polite">
      <Link href={`/quotes/${toast.id}`} onClick={() => setToast(null)}>
        <span className="win-emoji">🎉</span>
        <span>
          <b>{toast.name} approved your {money(toast.total)} quote!</b>
          <small>Tap to open it and book the job</small>
        </span>
      </Link>
      <button onClick={() => setToast(null)} aria-label="Dismiss"><X size={16} /></button>
    </div>
  );
}
