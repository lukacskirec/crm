"use client";

import { useEffect, useState } from "react";
import { Loader2, Check } from "lucide-react";
import { emailStatus, sendEmail } from "@/lib/email";
import { mailHref } from "@/lib/sales";

// An "Email" button that sends from inside the app once email is connected (Settings → Setup → Email),
// and only falls back to opening the phone's Mail app when it isn't.
// Renders as a <button> so it fits the existing button rows; `children` is the icon/label.
export default function EmailButton({ account, to, subject, text, button, test, logo, color, className, children, sentLabel = "Sent", labelled = true, onSent, ariaLabel }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { emailStatus(account).then(setStatus); }, [account]);

  async function go() {
    setErr("");
    if (!to) { setErr("No email address on file."); return; }
    if (!status || !status.ok) {
      // not connected: hand it to the Mail app (with the link in the body)
      window.location.href = mailHref(to, test ? `TEST: ${subject}` : subject, `${text}${button && button.url ? `\n\n${button.url}` : ""}`);
      onSent && onSent({ via: "mail_app" });
      return;
    }
    setBusy(true);
    const r = await sendEmail({ to, subject, text, button, test, logo, color });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setDone(true);
    onSent && onSent({ via: "app" });
    setTimeout(() => setDone(false), 4000);
  }

  return (
    <>
      <button type="button" className={className} onClick={go} disabled={busy || status === null} aria-label={ariaLabel} title={status && status.ok ? `Send to ${to || "…"}` : "Opens your Mail app"}>
        {busy ? <Loader2 size={18} className="spin" /> : done ? <><Check size={18} />{labelled && <span>{sentLabel}</span>}</> : children}
      </button>
      {err && <small className="eb-err" role="alert">{err}</small>}
    </>
  );
}
