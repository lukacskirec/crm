"use client";

import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";

export const MIN_PASSWORD = 8;

// New password + confirm, with a show/hide toggle. Used by /reset-password and Settings.
export default function NewPasswordForm({ onDone, submitLabel = "Save new password" }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const tooShort = pw.length > 0 && pw.length < MIN_PASSWORD;
  const mismatch = confirm.length > 0 && pw !== confirm;

  async function submit(e) {
    e.preventDefault();
    if (pw.length < MIN_PASSWORD) return setErr(`Use at least ${MIN_PASSWORD} characters.`);
    if (pw !== confirm) return setErr("The two passwords don't match.");
    setBusy(true);
    setErr("");
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setErr(friendly(error.message));
    onDone();
  }

  return (
    <form onSubmit={submit}>
      <label className="field">
        <span>New password</span>
        <div className="pw-wrap">
          <input
            type={show ? "text" : "password"}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            required
            autoFocus
          />
          <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}>
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </label>
      {tooShort && <p className="field-hint">At least {MIN_PASSWORD} characters ({MIN_PASSWORD - pw.length} more)</p>}
      <label className="field">
        <span>Confirm new password</span>
        <input type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
      </label>
      {mismatch && <p className="field-hint">Passwords don&rsquo;t match yet</p>}
      {err && <p className="auth-msg">{err}</p>}
      <button className="primary" disabled={busy || pw.length < MIN_PASSWORD || pw !== confirm}>
        {busy ? <Loader2 size={20} className="spin" /> : submitLabel}
      </button>
    </form>
  );
}

function friendly(message) {
  const m = (message || "").toLowerCase();
  if (m.includes("different from the old")) return "Pick a password you haven't used before.";
  if (m.includes("session") || m.includes("jwt") || m.includes("expired")) return "This reset link has expired. Request a new one from the sign-in page.";
  if (m.includes("weak") || m.includes("characters")) return "That password is too easy to guess. Try a longer one.";
  return message || "Something went wrong. Try again.";
}
