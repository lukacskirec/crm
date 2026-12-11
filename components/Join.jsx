"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import { markNewAccount } from "@/lib/tours";
import CrewlyLogo from "@/components/CrewlyLogo";

export const PENDING_KEY = "pending_join_code";

export default function Join() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState("");
  const [company, setCompany] = useState(null);
  const [account, setAccount] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!hasSupabase) return router.replace("/dashboard");
    const c = (params.get("code") || "").toUpperCase();
    setCode(c);
    if (c) {
      try { localStorage.setItem(PENDING_KEY, c); } catch {}
      supabase.rpc("invite_company_name", { p_code: c }).then(({ data }) => {
        setCompany(data || "");
        if (!data) {
          try { localStorage.removeItem(PENDING_KEY); } catch {}
        }
      });
    }
    getAccount().then((acc) => {
      setAccount(acc);
      const meta = acc.user && acc.user.user_metadata;
      setName((acc.profile && acc.profile.full_name) || (meta && meta.full_name) || "");
    });
  }, [params, router]);

  async function join() {
    setBusy(true);
    setMsg("");
    const sq = name.trim().replace(/\s/g, "").toUpperCase();
    if (sq === code || (/^[0-9A-F]{8}$/.test(sq) && /\d/.test(sq))) { setBusy(false); return setMsg("That's the invite code. Type your name here instead."); }
    const { error } = await supabase.rpc("join_company", { p_code: code, p_full_name: name.trim() });
    setBusy(false);
    if (error) return setMsg(error.message);
    try { localStorage.removeItem(PENDING_KEY); } catch {}
    markNewAccount(); // offer the guided tour on the first screen
    router.replace("/dashboard");
  }

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;

  const valid = company !== null && company !== "";

  return (
    <div className="auth">
      <div className="auth-card glass">
        <CrewlyLogo size={56} className="auth-logo" />
        {!code || company === "" ? (
          <>
            <h1>Invite not found</h1>
            <p className="muted">Ask whoever invited you to send the link again.</p>
            <label className="field">
              <span>Or type the invite code</span>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD1234" />
            </label>
            <button className="primary" onClick={() => router.replace(`/join?code=${encodeURIComponent(code)}`)}>Check code</button>
            {account.user && (
              <button
                className="link"
                onClick={() => {
                  try { localStorage.removeItem(PENDING_KEY); } catch {}
                  router.replace(account.company ? "/dashboard" : "/onboarding");
                }}
              >
                {account.company ? "Back to the dashboard" : "Set up my own business instead"}
              </button>
            )}
          </>
        ) : (
          <>
            <h1>Join {valid ? company : "your team"} on Crewly</h1>
            {!account.user ? (
              <>
                <p className="muted">Create an account (or sign in), then you&rsquo;ll join the team automatically.</p>
                <button className="primary" onClick={() => router.push("/login?mode=signup")}>Create account</button>
                <button className="link" onClick={() => router.push("/login")}>I already have an account</button>
              </>
            ) : (
              <>
                {account.company && account.company.name !== company && (
                  <p className="auth-msg">You&rsquo;re currently in {account.company.name}. Joining will move you to {company}.</p>
                )}
                <label className="field">
                  <span>Your full name</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Derek Smith" autoComplete="name" autoCapitalize="words" />
                  <small className="muted">This is how your team sees you. The invite code is already filled in.</small>
                </label>
                {msg && <p className="auth-msg">{msg}</p>}
                <button className="primary" disabled={busy || !name.trim()} onClick={join}>
                  {busy ? <Loader2 size={20} className="spin" /> : `Join ${company}`}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
