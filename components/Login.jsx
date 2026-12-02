"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, Loader2 } from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!hasSupabase) {
      router.replace("/doors");
      return;
    }
    getAccount().then((acc) => {
      if (acc.user) router.replace(acc.company ? "/doors" : "/onboarding");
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
          options: { data: { full_name: name } },
        });
        if (error) throw error;
        if (!data.session) {
          setMsg("Check your email to confirm your account, then sign in.");
          setMode("signin");
          return;
        }
        router.replace("/onboarding");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        const acc = await getAccount();
        router.replace(acc.company ? "/doors" : "/onboarding");
      }
    } catch (err) {
      setMsg(err.message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth-card glass">
        <div className="logo"><MapPin size={28} /></div>
        <h1>{mode === "signup" ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">
          {mode === "signup" ? "Set up your crew in under a minute." : "Sign in to your CRM."}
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
              minLength={6}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />
          </label>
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
