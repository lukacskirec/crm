"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck, Mail, Lock, User, ArrowRight, MapPin, FileText, CalendarCheck, Sparkles, ScanFace } from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import CrewlyLogo from "@/components/CrewlyLogo";
import AuthScene from "@/components/AuthScene";
import AuthField from "@/components/AuthField";
import { setRemember as setRememberDevice, markUnlocked, rememberPassword, signInWithPasskey } from "@/lib/applock";

const WORDS = ["Knock.", "Quote.", "Schedule.", "Get paid."];

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [canFace, setCanFace] = useState(false);
  const [faceBusy, setFaceBusy] = useState(false);
  useEffect(() => { setCanFace(typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials); }, []);
  async function faceSignIn() {
    setMsg(""); setFaceBusy(true);
    const r = await signInWithPasskey();
    setFaceBusy(false);
    if (r.error) { setMsg(r.error); return; }
    setRememberDevice(true);
    markUnlocked(); // just used Face ID: don't ask again straight away
    const acc = await getAccount();
    router.replace(nextPath(acc));
  }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [shake, setShake] = useState(0);
  const [word, setWord] = useState(0);

  // Cycle the headline word.
  useEffect(() => {
    const t = setInterval(() => setWord((w) => (w + 1) % WORDS.length), 2200);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (msg && !msg.startsWith("Check your email")) setShake((n) => n + 1);
  }, [msg]);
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
        // People sometimes paste the invite code here. Codes are 8 letters/numbers with at least one digit.
        let pending = "";
        try { pending = localStorage.getItem("pending_join_code") || ""; } catch {}
        const squished = name.replace(/\s/g, "").toUpperCase();
        if ((pending && squished === pending.toUpperCase()) || (/^[0-9A-F]{8}$/.test(squished) && /\d/.test(squished))) {
          setMsg("That looks like the invite code. Type your own name here (e.g. Derek Smith).");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}/login` },
        });
        if (error) throw error;
        if (!data.session) {
          // Supabase answers this way when the email already has an account.
          const exists = data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;
          setMsg(exists ? "You already have an account with that email. Sign in instead." : "Account created. Sign in to continue.");
          setMode("signin");
          return;
        }
        router.replace(nextPath({ company: null }));
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setRememberDevice(remember);
        markUnlocked(); // just typed the password: don't ask again straight away
        rememberPassword(email, password); // so the app lock can still be opened with no signal
        const acc = await getAccount();
        router.replace(nextPath(acc));
      }
    } catch (err) {
      setMsg(/Failed to fetch|NetworkError|Load failed/i.test(err.message || "") || (typeof navigator !== "undefined" && navigator.onLine === false)
        ? "No signal. Signing in needs a connection. Once you're signed in, Crewly keeps working offline."
        : err.message || "Something went wrong");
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

  const hero = (
    <section className="ahero">
      <div className="ahero-brand">
        <CrewlyLogo size={44} className="auth-logo" />
        <span>Crewly</span>
      </div>
      <h1 className="ahero-title">
        One app to{" "}
        <span className="ahero-word" key={word}>{WORDS[word]}</span>
      </h1>
      <p className="ahero-sub">Door-to-door, quotes, jobs and payments for home service crews. All in one place.</p>
      <ul className="ahero-chips">
        <li style={{ animationDelay: ".35s" }}><MapPin size={16} /> Door-to-door map</li>
        <li style={{ animationDelay: ".5s" }}><FileText size={16} /> Instant quotes</li>
        <li style={{ animationDelay: ".65s" }}><CalendarCheck size={16} /> Crew schedule</li>
      </ul>
    </section>
  );

  const isAuth = mode === "signin" || mode === "signup";

  return (
    <div className="auth2">
      <AuthScene />
      <div className="auth2-wrap">
        {hero}
        <div className={`acard ${shake ? "shake" : ""}`} key={`card-${shake}`}>
          {isAuth ? (
            <>
              <div className="aseg" data-mode={mode}>
                <span className="aseg-pill" />
                <button type="button" className={mode === "signin" ? "on" : ""} onClick={() => { setMode("signin"); setMsg(""); }}>Sign in</button>
                <button type="button" className={mode === "signup" ? "on" : ""} onClick={() => { setMode("signup"); setMsg(""); }}>Create account</button>
              </div>
              <div className="acard-body" key={mode}>
                <h2>{mode === "signup" ? "Start your crew" : "Welcome back"}</h2>
                <p className="muted">{mode === "signup" ? "Free to start. Set up takes under a minute." : "Good to see you. Let\u2019s get to work."}</p>
                <form onSubmit={submit}>
                  {mode === "signup" && (
                    <AuthField icon={User} label="Your full name" value={name} onChange={setName} required autoComplete="name" placeholder="e.g. Derek Smith" />
                  )}
                  <AuthField icon={Mail} label="Email" type="email" value={email} onChange={setEmail} required autoComplete="email" />
                  <AuthField
                    icon={Lock}
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    required
                    minLength={mode === "signup" ? 8 : 6}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  />
                  {mode === "signin" && (
                    <label className="remember-row"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember me on this device</label>
                  )}
                  {mode === "signin" && (
                    <button type="button" className="forgot-link" onClick={() => { setMode("forgot"); setMsg(""); }}>
                      Forgot password?
                    </button>
                  )}
                  {mode === "signup" && <p className="afine">At least 8 characters.</p>}
                  {mode === "signup" && <p className="afine">By creating an account you agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</p>}
                  {msg && <p className={`auth-msg ${msg.startsWith("Check your email") ? "ok" : ""}`}>{msg}</p>}
                  <button className="abtn" disabled={busy}>
                    {busy ? <Loader2 size={20} className="spin" /> : (
                      <>
                        {mode === "signup" ? "Create account" : "Sign in"}
                        <ArrowRight size={19} className="abtn-arrow" />
                      </>
                    )}
                  </button>
                </form>
                {mode === "signin" && canFace && (
                  <>
                    <div className="aor"><span>or</span></div>
                    <button type="button" className="abtn face-btn" onClick={faceSignIn} disabled={faceBusy || busy} data-act="login-faceid">
                      {faceBusy ? <Loader2 size={20} className="spin" /> : <><ScanFace size={20} /> Sign in with Face ID</>}
                    </button>
                    <p className="afine">Works once you've turned on Face ID in Crewly on this device (Settings → Security, or when the app offers it after you sign in).</p>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="acard-body" key="forgot">
              <div className="aicon-badge"><Sparkles size={22} /></div>
              <h2>Reset your password</h2>
              <p className="muted">Enter your email and we&rsquo;ll send you a link to pick a new one.</p>
              <form onSubmit={sendReset}>
                <AuthField icon={Mail} label="Email" type="email" value={email} onChange={setEmail} required autoComplete="email" autoFocus />
                {msg && <p className="auth-msg">{msg}</p>}
                {resetSent && (
                  <p className="auth-msg ok">
                    <MailCheck size={16} style={{ verticalAlign: -3, marginRight: 6 }} />
                    If there&rsquo;s an account for that email, we&rsquo;ve sent a reset link. Check your inbox (and spam).
                  </p>
                )}
                <button className="abtn" disabled={busy || cooldown > 0 || !email.trim()}>
                  {busy ? <Loader2 size={20} className="spin" /> : cooldown > 0 ? `Send again in ${cooldown}s` : resetSent ? "Send again" : "Send reset link"}
                </button>
              </form>
              <button className="link" onClick={goSignIn}>Back to sign in</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
