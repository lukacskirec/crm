"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck } from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import CrewlyLogo from "@/components/CrewlyLogo";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [, tick] = useState(0);
  const cooldown = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));

  // Count down "Send again in 42s".
  useEffect(() => {
    if (!cooldownUntil) return;
    const t = setInterval(() => {
      tick((n) => n + 1);
      if (Date.now() >= cooldownUntil) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownUntil]);

  function nextPath(acc) {
    let code = null;
    try { code = localStorage.getItem("pending_join_code"); } catch {}
    if (code) return `/join?code=${encodeURIComponent(code)}`;
    return acc.company ? "/dashboard" : "/onboarding";
  }

  useEffect(() => {
    try {
      const m = new URLSearchParams(window.location.search).get("mode");
      if (m === "signup" || m === "forgot") setMode(m);
    } catch {}
    if (!hasSupabase) {
      router.replace("/dashboard");
      return;
    }
    getAccount().then((acc) => {
      if (acc.user) router.replace(nextPath(acc));
    });
  }, [router]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}/login` },
        });
        if (error) throw error;
        if (!data.session) {
          setMsg("Check your email to confirm your account, then sign in.");
          setMode("signin");
          return;
        }
        router.replace(nextPath({ company: null }));
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        const acc = await getAccount();
        router.replace(nextPath(acc));
      }
    } catch (err) {
      setMsg(err.message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function sendReset(e) {
    e.preventDefault();
    if (cooldown > 0) return;
    setBusy(true);
    setMsg("");
    // Same message either way, so nobody can use this to find out who has an account.
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    // Only a "too many emails" error is shown; it says nothing about whether the account exists.
    if (error && (error.status === 429 || /rate limit|too many/i.test(error.message || ""))) {
      setMsg("Too many reset emails were sent. Wait a few minutes and try again.");
      setCooldownUntil(Date.now() + 60000);
      return;
    }
    setResetSent(true);
    setCooldownUntil(Date.now() + 60000);
  }

  function goSignIn() {
    setMode("signin");
    setMsg("");
    setResetSent(false);
  }

  if (mode === "forgot") {
    return (
      <div className="auth">
        <div className="auth-card glass">
          <CrewlyLogo size={56} className="auth-logo" />
          <h1>Reset your password</h1>
          <p className="muted">Enter your email and we&rsquo;ll send you a link to pick a new password.</p>
          <form onSubmit={sendReset}>
            <label className="field">
              <span>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus />
            </label>
            {msg && <p className="auth-msg">{msg}</p>}
            {resetSent && (
              <p className="auth-msg ok">
                <MailCheck size={16} style={{ verticalAlign: -3, marginRight: 6 }} />
                If there&rsquo;s an account for that email, we&rsquo;ve sent a link to reset your password. Check your inbox (and spam).
              </p>
            )}
            <button className="primary" disabled={busy || cooldown > 0 || !email.trim()}>
              {busy ? <Loader2 size={20} className="spin" /> : cooldown > 0 ? `Send again in ${cooldown}s` : resetSent ? "Send again" : "Send reset link"}
            </button>
          </form>
          <button className="link" onClick={goSignIn}>Back to sign in</button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="auth-card glass">
        <CrewlyLogo size={56} className="auth-logo" />
        <h1>{mode === "signup" ? "Create your Crewly account" : "Welcome back to Crewly"}</h1>
        <p className="muted">
          {mode === "signup" ? "Set up your crew in under a minute." : "Sign in to Crewly."}
        </p>
        <form onSubmit={submit}>
          {mode === "signup" && (
            <label className="field">
              <span>Your name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === "signup" ? 8 : 6}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />
          </label>
          {mode === "signin" && (
            <button type="button" className="forgot-link" onClick={() => { setMode("forgot"); setMsg(""); }}>
              Forgot password?
            </button>
          )}
          {msg && <p className="auth-msg">{msg}</p>}
          <button className="primary" disabled={busy}>
            {busy ? <Loader2 size={20} className="spin" /> : mode === "signup" ? "Create account" : "Sign in"}
          </button>
        </form>
        <button className="link" onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setMsg(""); }}>
          {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </div>
    </div>
  );
}
