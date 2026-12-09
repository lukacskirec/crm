"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Contact, FileText, MapPin, CalendarDays, Users, Sparkles, Loader2, X, Trash2, PartyPopper } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadSampleData, clearSampleData, hasSampleData } from "@/lib/sampleData";
import { celebrate } from "@/lib/celebrate";

// The setup checklist new owners see on the dashboard until they've done the basics.
const STEPS = [
  { key: "client", label: "Add your first client", hint: "Name, phone and address", href: "/customers?new=1", icon: Contact },
  { key: "pin", label: "Drop a pin on the map", hint: "Tap a house to mark it", href: "/doors", icon: MapPin },
  { key: "quote", label: "Send a quote", hint: "Clients sign it from their phone", href: "/quotes/new", icon: FileText },
  { key: "job", label: "Book a job", hint: "It shows up on your schedule", href: "/jobs?new=1", icon: CalendarDays },
  { key: "crew", label: "Invite your crew", hint: "Send them a link", href: "/team", icon: Users },
];

async function countReal(table, extra) {
  let q = supabase.from(table).select("id", { count: "exact", head: true }).eq("is_sample", false);
  if (extra) q = extra(q);
  let { count, error } = await q;
  if (error && /is_sample/.test(error.message || "")) {
    // 043_sample_data.sql not run yet
    q = supabase.from(table).select("id", { count: "exact", head: true });
    if (extra) q = extra(q);
    ({ count, error } = await q);
  }
  return error ? 0 : count || 0;
}

export default function GettingStarted({ account }) {
  const companyId = account && account.company && account.company.id;
  const hideKey = `crewly_setup_hidden_${companyId}`;
  const [done, setDone] = useState(null);
  const [hidden, setHidden] = useState(true);
  const [sample, setSample] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [cheered, setCheered] = useState(false);

  async function check() {
    const [client, pin, quote, job, team, hasSample] = await Promise.all([
      countReal("customers"),
      countReal("pins"),
      countReal("quotes", (q) => q.neq("status", "draft")),
      countReal("jobs"),
      supabase.from("profiles").select("id", { count: "exact", head: true }).eq("company_id", companyId).then((r) => r.count || 0),
      hasSampleData(),
    ]);
    setDone({ client: client > 0, pin: pin > 0, quote: quote > 0, job: job > 0, crew: team > 1 });
    setSample(hasSample);
  }

  useEffect(() => {
    if (!companyId) return;
    try {
      setHidden(localStorage.getItem(hideKey) === "1");
    } catch {
      setHidden(false);
    }
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const count = done ? STEPS.filter((s) => done[s.key]).length : 0;
  const all = done && count === STEPS.length;

  useEffect(() => {
    if (all && !cheered && !hidden) {
      setCheered(true);
      celebrate({ sound: false });
    }
  }, [all, cheered, hidden]);

  if (!done || hidden) return null;

  function hide() {
    setHidden(true);
    try {
      localStorage.setItem(hideKey, "1");
    } catch {}
  }

  async function addSample() {
    setBusy("add");
    setMsg("");
    try {
      await loadSampleData(account);
      setMsg("Sample data added. Look around: the map, schedule, quotes and invoices all have stuff in them now.");
      await check();
    } catch (e) {
      setMsg(/is_sample/.test(e.message || "") ? "Sample data isn't set up yet (run supabase/043_sample_data.sql)." : e.message);
    }
    setBusy("");
  }

  async function removeSample() {
    setBusy("clear");
    setMsg("");
    try {
      await clearSampleData();
      setMsg("Sample data cleared. It's all yours now.");
      await check();
    } catch (e) {
      setMsg(e.message);
    }
    setBusy("");
  }

  const pct = Math.round((count / STEPS.length) * 100);

  return (
    <section className={`gs ${all ? "all" : ""}`} aria-label="Getting started">
      <button className="icon-plain gs-x" onClick={hide} aria-label="Hide getting started"><X size={18} /></button>
      <div className="gs-head">
        <div className="gs-ring" style={{ "--p": pct }}>
          <span>{all ? <PartyPopper size={20} /> : `${count}/${STEPS.length}`}</span>
        </div>
        <div>
          <h2>{all ? "You're all set up!" : "Get Crewly set up"}</h2>
          <p className="muted small">{all ? "That's everything. Go get some doors." : "A few quick things and you're running."}</p>
        </div>
      </div>
      <div className="gs-bar"><i style={{ width: `${pct}%` }} /></div>

      <ul className="gs-steps">
        {STEPS.map((s, i) => {
          const ok = done[s.key];
          const Icon = s.icon;
          return (
            <li key={s.key} className={ok ? "ok" : ""} style={{ animationDelay: `${i * 60}ms` }}>
              <Link href={s.href}>
                <span className="gs-check">{ok ? <Check size={15} strokeWidth={3} /> : <Icon size={15} />}</span>
                <span className="gs-text"><b>{s.label}</b><em>{s.hint}</em></span>
                {!ok && <ChevronRight size={18} className="gs-go" />}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="gs-sample">
        {sample ? (
          <>
            <p className="small"><Sparkles size={14} /> You&rsquo;re looking at sample data.</p>
            <button className="ghost slim" onClick={removeSample} disabled={!!busy}>
              {busy === "clear" ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} Clear sample data
            </button>
          </>
        ) : (
          <>
            <p className="small">Want to look around first?</p>
            <button className="gs-try" onClick={addSample} disabled={!!busy}>
              {busy === "add" ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} Try it with sample data
            </button>
          </>
        )}
      </div>
      {msg && <p className="muted small gs-msg">{msg}</p>}
    </section>
  );
}
