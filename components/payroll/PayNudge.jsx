"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X, DollarSign } from "lucide-react";
import { supabase } from "@/lib/supabase";

// Owners / managers (Dashboard, Today, hours pages): a one-time nudge when someone has clocked in (last 2 weeks) but has no pay rate yet.
const KEY = "pay_nudged_v1";
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]") || []; } catch { return []; } };
const markSeen = (id) => { try { localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), id])].slice(-200))); } catch { /* private mode */ } };

export default function PayNudge({ account }) {
  const [who, setWho] = useState(null);
  const path = usePathname() || "";
  const role = account && account.profile && account.profile.role;
  const boss = role === "owner" || role === "manager";
  useEffect(() => {
    if (!boss || !account.company || !/^\/(dashboard|today|hours|timesheets|payroll)(\/|$)/.test(path)) { setWho(null); return; } // only on overview pages, never over work in progress
    let live = true;
    (async () => {
      const since = new Date(Date.now() - 14 * 864e5).toISOString();
      const [te, pr, pf] = await Promise.all([
        supabase.from("time_entries").select("user_id, started_at").gte("started_at", since).order("started_at", { ascending: false }).limit(500),
        supabase.from("pay_rates").select("user_id, pay_type, hourly_wage, salary_per_period"),
        supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id),
      ]);
      if (!live || te.error || pr.error || pf.error) return; // time clock or pay rates not set up: say nothing
      const paid = new Set((pr.data || []).filter((r) => r.pay_type === "salary" || Number(r.hourly_wage) > 0).map((r) => r.user_id));
      const done = new Set(seen());
      const uid = [...new Set((te.data || []).map((e) => e.user_id))].find((id) => id && !paid.has(id) && !done.has(id));
      if (!uid) return;
      const p = (pf.data || []).find((x) => x.id === uid);
      setWho({ id: uid, name: (p && p.full_name ? p.full_name.split(" ")[0] : "Someone"), me: uid === (account.user && account.user.id) });
    })();
    return () => { live = false; };
  }, [boss, account, path]);
  if (!who) return null;
  const close = () => { markSeen(who.id); setWho(null); };
  return (
    <div className="pay-nudge" role="status" data-act="pay-nudge">
      <DollarSign size={18} />
      <span className="grow">{who.me ? "You clocked in but have no pay rate" : `${who.name} clocked in but has no pay rate`}</span>
      <Link href="/team#pay" className="primary-sm" onClick={close} data-act="pay-nudge-set">Set pay</Link>
      <button className="icon-plain" onClick={close} aria-label="Dismiss" data-act="pay-nudge-x"><X size={18} /></button>
    </div>
  );
}
