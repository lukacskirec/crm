"use client";

// A client's referral link: copy, share, text, email, QR. Used on their own page and after a 5-star review.
import { useMemo, useState } from "react";
import { Copy, Check, Share2, MessageSquare, Mail, QrCode, Gift } from "lucide-react";
import { copyText } from "@/lib/copy";
import { qrSvg } from "@/lib/qr";
import { refUrl } from "@/lib/referrals";

export default function ShareCard({ refCode, company, reward, friendReward, terms, compact = false }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  const url = refUrl(refCode);
  const pitch = friendReward
    ? `I use ${company} and they're great. Book with my link and you get ${friendReward} off your first job: ${url}`
    : `I use ${company} and they're great. Here's my link to book with them: ${url}`;
  const svg = useMemo(() => (qr ? qrSvg(url, 200) : ""), [qr, url]);
  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  async function copy() {
    if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
  }
  async function share() {
    try { await navigator.share({ title: company, text: pitch.replace(url, "").trim(), url }); } catch { /* closed the sheet */ }
  }

  return (
    <div className={`rf-share${compact ? " compact" : ""}`}>
      <div className="rf-share-head">
        <span className="rf-gift"><Gift size={20} /></span>
        <div>
          <b>{friendReward ? `Give ${friendReward}, get ${reward}` : `Get ${reward}`}</b>
          <small>{friendReward ? `Friends get ${friendReward} off their first job. You get ${reward} off your next invoice when they book.` : `You get ${reward} off your next invoice for every friend who books.`}</small>
        </div>
      </div>
      <button className="rf-link" onClick={copy} aria-label="Copy your link">
        <span className="grow">{url.replace(/^https?:\/\//, "")}</span>
        {copied ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy</>}
      </button>
      <div className="rf-btns">
        {canShare && <button className="primary-sm" onClick={share}><Share2 size={16} /> Share</button>}
        <a className="ghost slim" href={`sms:?&body=${encodeURIComponent(pitch)}`}><MessageSquare size={16} /> Text</a>
        <a className="ghost slim" href={`mailto:?subject=${encodeURIComponent(`You'll like ${company}`)}&body=${encodeURIComponent(pitch)}`}><Mail size={16} /> Email</a>
        <button className="ghost slim" onClick={() => setQr(!qr)}><QrCode size={16} /> QR</button>
      </div>
      {qr && <div className="rf-qr" dangerouslySetInnerHTML={{ __html: svg }} aria-label="QR code for your link" />}
      {terms && !compact && <p className="rf-terms">{terms}</p>}
    </div>
  );
}
