"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Bell, CheckCircle2, XCircle, MessageSquareWarning, CalendarPlus, Eye, Palette, Receipt, Star, UserPlus, Gift, X, CheckCheck, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { markAlertsRead } from "@/lib/signing";

const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
};
const ICON = { booking: CalendarPlus, quote_approved: CheckCircle2, quote_declined: XCircle, quote_changes: MessageSquareWarning, quote_viewed: Eye, design_opened: Palette, invoice_paid_claim: Receipt, review: Star, lead: UserPlus, referral: Gift };
export const ALERTS_EVENT = "crewly-alerts"; // fired when alerts are read anywhere, so the bell and "New for you" agree

// The bell in the top bar: red count of unread alerts; tap for the list (newest first), Mark all read.
export default function AlertsBell({ account }) {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const btn = useRef(null);

  const loadCount = useCallback(async () => {
    const { count: n, error } = await supabase.from("app_alerts").select("id", { count: "exact", head: true }).is("read_at", null);
    if (!error) setCount(n || 0);
  }, []);
  const loadList = useCallback(async () => {
    const { data } = await supabase.from("app_alerts").select("*").order("created_at", { ascending: false }).limit(30);
    setRows(data || []);
  }, []);

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    loadCount();
    const t = setInterval(loadCount, 60000);
    const again = () => { if (document.visibilityState === "visible") loadCount(); };
    const changed = () => { loadCount(); if (open) loadList(); };
    document.addEventListener("visibilitychange", again);
    window.addEventListener(ALERTS_EVENT, changed);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", again); window.removeEventListener(ALERTS_EVENT, changed); };
  }, [account, loadCount, loadList, open]);
  useEffect(() => { if (open) loadList(); }, [open, loadList]);
  useEffect(() => {
    if (!open) return;
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  if (!account || account.mode !== "cloud") return null;

  async function go(a) {
    setOpen(false);
    if (!a.read_at) { await markAlertsRead([a.id]); window.dispatchEvent(new Event(ALERTS_EVENT)); }
    router.push(a.link || "/dashboard");
  }
  async function readAll() {
    const ids = (rows || []).filter((r) => !r.read_at).map((r) => r.id);
    if (ids.length) await markAlertsRead(ids);
    setRows((rs) => (rs || []).map((r) => ({ ...r, read_at: r.read_at || new Date().toISOString() })));
    setCount(0);
    window.dispatchEvent(new Event(ALERTS_EVENT));
  }

  return (
    <>
      <button ref={btn} className={`bell-btn${count ? " has" : ""}`} onClick={() => setOpen((o) => !o)} aria-label={count ? `Notifications: ${count} new` : "Notifications"} aria-expanded={open} data-act="bell">
        <Bell size={20} />
        {count > 0 && <em className="bell-n" data-act="bell-count">{count > 99 ? "99+" : count}</em>}
      </button>
      {open && createPortal(
        <div className="bell-layer" onClick={() => setOpen(false)}>
          <div className="bell-panel glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Notifications" data-act="bell-panel">
            <div className="bell-head">
              <h2>Notifications</h2>
              {rows && rows.some((r) => !r.read_at) && <button className="qb-mini" onClick={readAll} data-act="bell-read-all"><CheckCheck size={14} /> Mark all read</button>}
              <button className="icon-plain" onClick={() => setOpen(false)} aria-label="Close" data-act="bell-x"><X size={20} /></button>
            </div>
            {rows === null ? <div className="bell-empty"><Loader2 className="spin" size={18} /></div>
              : rows.length === 0 ? <p className="muted small bell-empty" data-act="bell-empty">Nothing yet. New bookings, signed quotes and more show up here.</p>
                : (
                  <ul className="bell-list">
                    {rows.map((a) => {
                      const Icon = ICON[a.kind] || Bell;
                      return (
                        <li key={a.id}>
                          <button onClick={() => go(a)} className={`${a.read_at ? "" : "unread"} k-${a.kind}`} data-act="bell-item">
                            <i><Icon size={17} /></i>
                            <span className="grow"><b>{a.title}</b>{a.body ? <small>{a.body}</small> : null}<small className="muted">{ago(a.created_at)}</small></span>
                            {!a.read_at && <em className="bell-dot" aria-label="New" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
