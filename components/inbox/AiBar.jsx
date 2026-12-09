"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, PhoneMissed, Hand, Play, Siren, Phone, Check, CalendarClock, ChevronRight } from "lucide-react";
import { loadAiState, loadCalls, setAi, clearFlags, STAGES, loadBookingRequests } from "@/lib/booking";
import { whenShort } from "@/lib/inbox";
import { clock } from "@/lib/bookingMath";
import { fromISO } from "@/lib/calendarMath";

const p10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);

// Above a conversation: missed calls (with voicemail) and the AI texter: where it got to, Take over / Let AI reply.
export function AiBar({ phone, summary, onChanged }) {
  const [ai, setAiState] = useState(null);
  const [calls, setCalls] = useState([]);
  const [busy, setBusy] = useState(false);
  const key = p10(phone);
  const sig = summary ? `${summary.ai_on}|${summary.ai_stage}|${summary.urgent}|${summary.needs_call}|${summary.missed_at}|${summary.last_at}` : "";
  useEffect(() => {
    if (key.length < 10) return;
    loadAiState(key).then(setAiState);
    loadCalls(key).then(setCalls);
  }, [key, sig]);
  if (!ai && !calls.length) return null;

  async function toggle(on) {
    setBusy(true);
    const er = await setAi(phone, on);
    setBusy(false);
    if (!er) { setAiState({ ...ai, ai_on: on, stage: on && ai.stage === "handoff" ? "asked_service" : !on && !["booked", "declined"].includes(ai.stage) ? "handoff" : ai.stage }); onChanged && onChanged(); }
  }
  async function done() {
    const er = await clearFlags(phone);
    if (!er) { setAiState({ ...ai, urgent: false, needs_call: false }); onChanged && onChanged(); }
  }
  const call = calls[0];
  return (
    <div className="aib">
      {call && (
        <div className="aib-call">
          <PhoneMissed size={16} />
          <span className="grow"><b>Missed call · {whenShort(call.created_at)}</b>{calls.length > 1 ? <small className="muted"> · {calls.length} calls</small> : null}
            <small className="muted">{call.test ? "Test · " : ""}{call.texted_at ? "Texted back" : call.text_due_at ? `Text goes out ${whenShort(call.text_due_at)}` : call.skipped ? `Not texted: ${call.skipped}` : "Texting back…"}</small></span>
          {call.voicemail_url && <audio className="aib-vm" controls preload="none" src={call.voicemail_url} aria-label="Voicemail" />}
        </div>
      )}
      {ai && (
        <div className={`aib-ai${ai.ai_on ? " on" : ""}`}>
          <Sparkles size={15} />
          <span className="grow"><b>{ai.ai_on ? "AI is replying" : "AI is off here"}</b><small className="muted">{STAGES[ai.stage] || ai.stage}{ai.answers && ai.answers.service_label ? ` · ${ai.answers.service_label}` : ""}{ai.answers && ai.answers.timing ? ` · ${String(ai.answers.timing).replace("_", " ")}` : ""}</small></span>
          {ai.ai_on ? <button className="ghost-sm" disabled={busy} onClick={() => toggle(false)}><Hand size={14} /> Take over</button>
            : !["booked", "declined"].includes(ai.stage) && <button className="ghost-sm" disabled={busy} onClick={() => toggle(true)}><Play size={14} /> Let AI reply</button>}
        </div>
      )}
      {ai && (ai.urgent || ai.needs_call) && (
        <div className={`aib-flag${ai.urgent ? " urgent" : ""}`}>
          {ai.urgent ? <Siren size={15} /> : <Phone size={15} />}
          <span className="grow"><b>{ai.urgent ? "Urgent: call them back" : "They need a call"}</b></span>
          <a className="ghost-sm" href={`tel:${String(phone).replace(/[^\d+]/g, "")}`}><Phone size={14} /> Call</a>
          <button className="ghost-sm" onClick={done}><Check size={14} /> Done</button>
        </div>
      )}
    </div>
  );
}

// Top of the Inbox: online booking requests waiting for a yes
export function BookingRequestsCard() {
  const [list, setList] = useState([]);
  useEffect(() => { loadBookingRequests().then(setList); }, []);
  if (!list.length) return null;
  return (
    <Link href="/calendar?tobook=1" className="panel aib-req">
      <CalendarClock size={18} />
      <span className="grow"><b>{list.length} online booking request{list.length === 1 ? "" : "s"}</b>
        <small className="muted">{list.slice(0, 2).map((j) => `${j.customer_name} · ${j.booking.requested_on ? fromISO(j.booking.requested_on).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) : ""}${j.booking.requested_time ? ` ${clock(j.booking.requested_time)}` : ""}`).join(" · ")}</small></span>
      <ChevronRight size={18} />
    </Link>
  );
}
