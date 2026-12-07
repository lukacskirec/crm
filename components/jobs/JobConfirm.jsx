"use client";

import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import ConfirmSheet, { ConfirmTag } from "@/components/calendar/ConfirmSheet";
import { loadCalendarSettings } from "@/lib/calendar";
import { sendingReady } from "@/lib/confirmations";
import { confirmState, canConfirm } from "@/lib/confirmMath";
import { setupMsg } from "@/lib/dbUpdates";

// Job page: "Confirmed ✓" tag and the same Send confirmation sheet as the calendar.
export default function JobConfirm({ account, job, serviceLabel, onChange }) {
  const [cal, setCal] = useState(null);
  const [ready, setReady] = useState({ sms: false, email: false });
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    loadCalendarSettings(account).then(({ cal: c }) => setCal(c || {}));
    sendingReady(account).then(setReady);
  }, [account]);
  if (!cal || !job.scheduled_on || ["cancelled"].includes(job.status)) return null;
  const role = account.profile ? account.profile.role : null;
  const installed = "confirmation_sent_at" in job;
  const can = canConfirm(role, job, account.user && account.user.id, !!(cal.confirm && cal.confirm.crew));
  const st = confirmState(job);
  if (!installed) return can && ["owner", "manager", "rep", null].includes(role) ? <p className="muted small cf-jobnote">Send confirmation: {setupMsg("034")}</p> : null;
  if (!can && st === "none") return null;
  return (
    <div className="cf-top cf-jobrow">
      {can && st !== "stale" && <button className="primary-sm" onClick={() => setOpen(true)}><Send size={15} /> {st === "confirmed" ? "Send again" : "Send confirmation"}</button>}
      <ConfirmTag job={job} onResend={can ? () => setOpen(true) : null} />
      {open && <ConfirmSheet job={job} account={account} confirm={cal.confirm} serviceLabel={serviceLabel} ready={ready}
        onClose={() => setOpen(false)} onSent={(patch) => onChange(patch)} />}
    </div>
  );
}
