"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, RefreshCw, Loader2, UserMinus, Check, Share2, Clock, Wallet, DollarSign, ChevronDown, Target } from "lucide-react";
import RolePicker from "@/components/RolePicker";
import ChatTabs from "@/components/chat/ChatTabs";
import Link from "next/link";
import PayRateSheet from "@/components/payroll/PayRateSheet";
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

  async function load() {
    const a = await getAccount();
    if (a.mode === "cloud" && !a.user) return router.replace("/login");
    if (a.mode === "cloud" && !a.company) return router.replace("/onboarding");
    setAcc(a);
    if (a.mode === "cloud") {
      const { data } = await supabase.from("profiles").select("id, full_name, role, created_at").order("created_at");
      setMembers(data || []);
    }
  }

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

      <section className="panel">
        <h2>Members ({members.length})</h2>
        <ul className="members">
          {members.map((m) => (
            <li key={m.id}>
              <div className="avatar">{(m.full_name || "?").slice(0, 1).toUpperCase()}</div>
              <div className="grow">
                <b>{m.full_name || "No name"}{m.id === me.id ? " (you)" : ""}</b>
                <span className="muted small">{ROLES.find((r) => r.key === m.role)?.hint}</span>
                {canManage && toured[m.id] && <span className="tour-done-chip"><Check size={11} /> Took the tour</span>}
              </div>
              {canManage && m.id !== me.id ? (
                <div className="member-actions">
                  <button className="icon-plain" onClick={() => setPayFor(m)} aria-label={`Pay for ${m.full_name || "this person"}`}><DollarSign size={18} /></button>
                  <button className="role-btn" onClick={() => setRolePick(m)} aria-haspopup="dialog" aria-label={`Role for ${m.full_name || "this person"}: ${ROLES.find((r) => r.key === m.role)?.label || m.role}. Change`}>
                    {ROLES.find((r) => r.key === m.role)?.label || m.role} <ChevronDown size={15} />
                  </button>
                  <button className={`icon-plain ${confirmId === m.id ? "danger-bg" : ""}`} onClick={() => remove(m.id)} aria-label="Remove">
                    <UserMinus size={18} />
                  </button>
                </div>
              ) : (
                <div className="member-actions">
                  {canManage && <button className="icon-plain" onClick={() => setPayFor(m)} aria-label="Your pay"><DollarSign size={18} /></button>}
                  <span className="role-tag">{ROLES.find((r) => r.key === m.role)?.label}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        {confirmId && <p className="muted small">Tap the remove button again to remove them.</p>}
        {canManage && acc.mode === "cloud" && <p className="muted small">Tap $ to set someone&rsquo;s pay for payroll.</p>}
      </section>
      {rolePick && <RolePicker person={rolePick} roles={ROLES.filter((r) => r.key !== "owner" || me.role === "owner")} onClose={() => setRolePick(null)}
        onPick={async (key) => { const e = await setRole(rolePick.id, key); setRolePick(null); if (!e) setMsg(`Role changed for ${rolePick.full_name || "them"}.`); }} />}
      {payFor && <PayRateSheet account={acc} person={payFor} onClose={() => setPayFor(null)} onSaved={(m) => { setPayFor(null); setMsg(m); }} />}
    </div>
  );
}
