"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, RefreshCw, Loader2, UserMinus, Check, Share2, Clock, Wallet, DollarSign, ChevronDown, Target } from "lucide-react";
import RolePicker from "@/components/RolePicker";
import ChatTabs from "@/components/chat/ChatTabs";
import Link from "next/link";
import PayRateSheet, { payWords } from "@/components/payroll/PayRateSheet";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import { accessFor, readPreview } from "@/lib/plans";
import { copyText, canShare, shareText } from "@/lib/copy";
import { teamTours } from "@/lib/tours";

const ROLES = [
  { key: "owner", label: "Owner", hint: "Everything, including billing" },
  { key: "manager", label: "Manager", hint: "Manage team, see everything" },
  { key: "rep", label: "Sales rep", hint: "Door-to-door and quotes" },
  { key: "crew", label: "Crew", hint: "Their jobs only, no prices" },
];

export default function Team() {
  const router = useRouter();
  const [acc, setAcc] = useState(null);
  const [members, setMembers] = useState([]);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const [payFor, setPayFor] = useState(null);
  const [rolePick, setRolePick] = useState(null);
  const [toured, setToured] = useState({}); // who has finished their guided tour (owners/managers, 057)
  const [rates, setRates] = useState(null); // user_id -> pay row (owners/managers), null until loaded or before 039
  const [queue, setQueue] = useState([]); // "Set pay" walk-through: people left after the one open

  async function load() {
    const a = await getAccount();
    if (a.mode === "cloud" && !a.user) return router.replace("/login");
    if (a.mode === "cloud" && !a.company) return router.replace("/onboarding");
    setAcc(a);
    if (a.mode === "cloud") {
      const { data } = await supabase.from("profiles").select("id, full_name, role, created_at").order("created_at");
      setMembers(data || []);
      const role = a.profile && a.profile.role;
      if (role === "owner" || role === "manager") {
        const pr = await supabase.from("pay_rates").select("user_id, pay_type, hourly_wage, salary_per_period, job_rates");
        if (!pr.error) setRates(Object.fromEntries((pr.data || []).map((x) => [x.user_id, x])));
      }
    }
  }
  // came from Settings → Pay & payroll (/team#pay): scroll to the pay part
  useEffect(() => {
    if (!rates || typeof window === "undefined" || window.location.hash !== "#pay") return;
    const t = setTimeout(() => { const el = document.getElementById("pay"); if (el) el.scrollIntoView({ block: "start" }); }, 200);
    return () => clearTimeout(t);
  }, [rates]);

  useEffect(() => {
    if (!hasSupabase) return router.replace("/dashboard");
    load();
    teamTours().then(setToured); // empty (and nothing shown) for crew, or before 057
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!acc) return <div className="auth"><Loader2 className="spin" /></div>;

  const me = acc.profile;
  const canManage = me && (me.role === "owner" || me.role === "manager");
  const access = accessFor(acc, readPreview());
  const full = members.length >= access.seats;
  const link = typeof window !== "undefined" ? `${window.location.origin}/join?code=${acc.company.invite_code || ""}` : "";

  async function copy() {
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setMsg("Couldn't copy here. Use Share instead, or press and hold the link.");
    }
  }

  async function newCode() {
    const { error } = await supabase.rpc("new_invite_code");
    if (error) return setMsg(error.message);
    setMsg("New link made. The old link no longer works.");
    load();
  }

  async function setRole(id, role) {
    const { error } = await supabase.rpc("set_member_role", { p_user: id, p_role: role });
    if (error) { setMsg(error.message); return error.message; }
    load();
    return null;
  }

  async function remove(id) {
    if (confirmId !== id) return setConfirmId(id);
    const { error } = await supabase.rpc("remove_member", { p_user: id });
    setConfirmId(null);
    if (error) return setMsg(error.message);
    load();
  }

  return (
    <div className="page">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.push("/dashboard")} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1>Team</h1>
      </header>
      {acc.mode === "cloud" && <ChatTabs on="team" />}

      {acc.mode === "cloud" && (
        <div className="team-links">
          {canManage && <Link href="/team/timesheets" className="team-link"><Clock size={18} /> <span>Timesheets</span></Link>}
          {canManage && <Link href="/team/payroll" className="team-link"><Wallet size={18} /> <span>Payroll</span></Link>}
          {canManage && <Link href="/team/goals" className="team-link"><Target size={18} /> <span>Goals</span></Link>}
          <Link href="/hours" className="team-link"><Clock size={18} /> <span>My hours</span></Link>
        </div>
      )}

      {canManage && (
        <section className="panel">
          <h2>Invite people</h2>
          <p className="seat-line">
            <b>{members.length}</b> of {access.seats === Infinity ? "unlimited" : access.seats} {access.seats === 1 ? "seat" : "seats"} used
            <span className="muted"> · {access.dev ? "Developer mode" : `${access.planInfo.label} plan`}</span>
          </p>
          {full ? (
            <div className="plan-gate compact inline">
              <p className="muted small">Your team is full on the {access.planInfo.label} plan. Upgrade to add more people.</p>
              <a href="/settings#plan" className="primary slim">See plans</a>
            </div>
          ) : (<>
          <p className="muted small">Send this link to your partners, reps or crew. They sign up for Crewly and join {acc.company.name} as Crew (their jobs only, no prices). Change anyone's role below.</p>
          <div className="invite-link">
            <code>{link}</code>
          </div>
          <div className="btn-row">
            <button className="primary slim" onClick={copy}>
              {copied ? <><Check size={18} /> Copied</> : <><Copy size={18} /> Copy invite link</>}
            </button>
            {canShare() && <button className="ghost" onClick={() => shareText({ title: `Join ${acc.company.name} on Crewly`, text: `Join ${acc.company.name} on Crewly:`, url: link })}><Share2 size={16} /> Share</button>}
            <button className="ghost" onClick={newCode}><RefreshCw size={16} /> New link</button>
          </div>
          <p className="muted small">Invite code: <b>{acc.company.invite_code}</b></p>
          </>)}
        </section>
      )}

      {msg && <p className="auth-msg">{msg}</p>}

      <section className="panel" id="pay">
        <h2>Members &amp; pay ({members.length})</h2>
        {canManage && rates && (() => {
          const missing = members.filter((m) => !payWords(rates[m.id]));
          if (!missing.length) return null;
          return (
            <div className="pay-banner" role="status" data-act="pay-banner">
              <span className="grow"><b>{missing.length === 1 ? `${missing[0].id === me.id ? "You don't" : `${(missing[0].full_name || "Someone").split(" ")[0]} doesn't`} have a pay rate yet` : `${missing.length} people don't have a pay rate yet`}</b> — set {missing.length === 1 ? "it" : "them"} so hours turn into pay.</span>
              <button className="primary-sm" onClick={() => { setPayFor(missing[0]); setQueue(missing.slice(1)); }} data-act="pay-banner-set">Set pay</button>
            </div>
          );
        })()}
        <ul className="members">
          {members.map((m) => (
            <li key={m.id}>
              <div className="avatar">{(m.full_name || "?").slice(0, 1).toUpperCase()}</div>
              <div className="grow">
                <b>{m.full_name || "No name"}{m.id === me.id ? " (you)" : ""}</b>
                <span className="muted small">{ROLES.find((r) => r.key === m.role)?.hint}</span>
                {canManage && toured[m.id] && <span className="tour-done-chip"><Check size={11} /> Took the tour</span>}
                {canManage && rates && (payWords(rates[m.id])
                  ? <span className="pay-line" data-act="pay-line">{payWords(rates[m.id])}</span>
                  : <span className="pay-line none" data-act="pay-line">Pay not set</span>)}
              </div>
              {canManage && m.id !== me.id ? (
                <div className="member-actions">
                  <button className="pay-btn" onClick={() => { setPayFor(m); setQueue([]); }} aria-label={`${rates && payWords(rates[m.id]) ? "Change" : "Set"} pay for ${m.full_name || "this person"}`} data-act="pay-set"><DollarSign size={15} /> {rates && payWords(rates[m.id]) ? "Change pay" : "Set pay"}</button>
                  <button className="role-btn" onClick={() => setRolePick(m)} aria-haspopup="dialog" aria-label={`Role for ${m.full_name || "this person"}: ${ROLES.find((r) => r.key === m.role)?.label || m.role}. Change`}>
                    {ROLES.find((r) => r.key === m.role)?.label || m.role} <ChevronDown size={15} />
                  </button>
                  <button className={`icon-plain ${confirmId === m.id ? "danger-bg" : ""}`} onClick={() => remove(m.id)} aria-label="Remove">
                    <UserMinus size={18} />
                  </button>
                </div>
              ) : (
                <div className="member-actions">
                  {canManage && <button className="pay-btn" onClick={() => { setPayFor(m); setQueue([]); }} data-act="pay-set-mine"><DollarSign size={15} /> {rates && payWords(rates[m.id]) ? "Your pay" : "Set your pay"}</button>}
                  <span className="role-tag">{ROLES.find((r) => r.key === m.role)?.label}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        {confirmId && <p className="muted small">Tap the remove button again to remove them.</p>}
        {canManage && acc.mode === "cloud" && <p className="muted small">Pay is used for payroll and My hours. Only owners and managers see it.</p>}
      </section>
      {rolePick && <RolePicker person={rolePick} roles={ROLES.filter((r) => r.key !== "owner" || me.role === "owner")} onClose={() => setRolePick(null)}
        onPick={async (key) => { const e = await setRole(rolePick.id, key); setRolePick(null); if (!e) setMsg(`Role changed for ${rolePick.full_name || "them"}.`); }} />}
      {payFor && <PayRateSheet key={payFor.id} account={acc} person={payFor} queueLeft={queue.length} onClose={() => { setPayFor(null); setQueue([]); }}
        onSaved={(m, row) => {
          setMsg(m);
          if (row) setRates((cur) => ({ ...(cur || {}), [row.user_id]: { ...(cur && cur[row.user_id]), ...row } }));
          // walking through everyone without pay: open the next one
          if (queue.length) { setPayFor(queue[0]); setQueue(queue.slice(1)); } else setPayFor(null);
        }} />}
    </div>
  );
}
