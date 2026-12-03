"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, CheckCircle2 } from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import NewPasswordForm from "@/components/NewPasswordForm";
import CrewlyLogo from "@/components/CrewlyLogo";

// Where the reset email link lands. Supabase signs the person in with a short-lived
// recovery session; then they pick a new password.
export default function ResetPassword() {
  const router = useRouter();
  const [state, setState] = useState("checking"); // checking | ready | expired | done

  useEffect(() => {
    if (!hasSupabase) {
      router.replace("/dashboard");
      return;
    }
    let settled = false;
    const ready = () => { settled = true; setState("ready"); };

    // An expired or already-used link comes back with an error in the address.
    const params = new URLSearchParams(window.location.search + "&" + window.location.hash.replace(/^#/, ""));
    if (params.get("error") || params.get("error_code") || params.get("error_description")) {
      setState("expired");
      return;
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (session && event === "SIGNED_IN")) ready();
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) ready();
    });

    // Give the link a moment to be processed before saying it's expired.
    const t = setTimeout(() => { if (!settled) setState("expired"); }, 4000);
    return () => {
      clearTimeout(t);
      sub.subscription.unsubscribe();
    };
  }, [router]);

  async function finished() {
    setState("done");
    // Clean the token out of the address bar.
    try { window.history.replaceState(null, "", "/reset-password"); } catch {}
    const acc = await getAccount();
    setTimeout(() => router.replace(acc.company ? "/dashboard" : "/onboarding"), 1400);
  }

  return (
    <div className="auth">
      <div className="auth-card glass">
        <CrewlyLogo size={56} className="auth-logo" />
        {state === "checking" && (
          <>
            <h1>Checking your link…</h1>
            <p className="muted"><Loader2 size={16} className="spin" style={{ verticalAlign: -3 }} /> One moment.</p>
          </>
        )}
        {state === "ready" && (
          <>
            <h1>Set a new password</h1>
            <p className="muted">Pick something you&rsquo;ll remember. At least 8 characters.</p>
            <NewPasswordForm onDone={finished} />
          </>
        )}
        {state === "expired" && (
          <>
            <h1>Link expired</h1>
            <p className="muted">This reset link has expired or was already used. Links only work once, for a short time.</p>
            <button className="primary" onClick={() => router.replace("/login?mode=forgot")}>Send a new link</button>
            <button className="link" onClick={() => router.replace("/login")}>Back to sign in</button>
          </>
        )}
        {state === "done" && (
          <>
            <h1>Password updated</h1>
            <p className="muted"><CheckCircle2 size={16} style={{ verticalAlign: -3, color: "#4ade80" }} /> You&rsquo;re signed in. Taking you to your dashboard…</p>
          </>
        )}
      </div>
    </div>
  );
}
