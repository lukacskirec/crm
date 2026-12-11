"use client";

import { useEffect, useState } from "react";
import { Lightbulb, X } from "lucide-react";

// One-time tips the first time someone opens a page.
const TIPS = {
  map: "Tap any house on the map to drop a pin. Mark it sold and it becomes a client and a job by itself.",
  today: "Everything on for today. Tap a job to start it, add photos, or mark it done.",
  schedule: "Your upcoming jobs by day. Tap the calendar button on a job to move it or delete it.",
  customers: "Every client in one place. Tap one to see their quotes, jobs, invoices and messages.",
  quotes: "Send a quote by text or email. When the client signs it on their phone, you get confetti.",
  jobs: "All your jobs. Finished one? Tap Create invoice and it's billed in one tap.",
  invoices: "See who's paid and who still owes you. Overdue ones float to the top.",
  team: "Copy your invite link and text it to your crew. They'll join your business.",
  livemap: "See where your crew is right now while they're working.",
  inbox: "Every text with your clients in one place. Swipe a conversation left to archive it or mark it unread.",
  chat: "One group chat for your whole team. Type @ to mention someone. Press and hold a message for more.",
};

export default function PageTip({ page }) {
  const [show, setShow] = useState(false);
  const tip = TIPS[page];

  useEffect(() => {
    setShow(false);
    if (!tip) return;
    let seen = false;
    try {
      seen = localStorage.getItem(`crewly_tip_${page}`) === "1";
    } catch {}
    if (seen) return;
    // the guided tour covers the same ground: once someone has taken it, these one-time tips stay away,
    // and they never sit on top of a tour that's running
    try { if (localStorage.getItem("crewly_tips_off") === "1") return; } catch {}
    const t = setTimeout(() => { if (!document.querySelector(".tour-layer, .tour-offer")) setShow(true); }, 700);
    return () => clearTimeout(t);
  }, [page, tip]);

  if (!show) return null;
  function close() {
    setShow(false);
    try {
      localStorage.setItem(`crewly_tip_${page}`, "1");
    } catch {}
  }
  return (
    <div className="ptip" role="status">
      <span className="ptip-icon"><Lightbulb size={16} /></span>
      <p>{tip}</p>
      <button className="ptip-ok" onClick={close}>Got it</button>
      <button className="icon-plain ptip-x" onClick={close} aria-label="Close tip"><X size={16} /></button>
    </div>
  );
}
