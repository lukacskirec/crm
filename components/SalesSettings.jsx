"use client";

import { useEffect, useState } from "react";
import { Loader2, Star } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadSales, saveSales, SALES_DEFAULTS } from "@/lib/sales";

// Owners and managers: Google review link, follow-up timing and wording.
export default function SalesSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [s, setS] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (allowed) loadSales(account).then(setS); }, [allowed, account]);
  if (!allowed) return null;
  return (
    <section className="panel" id="followups">
      <h2><Star size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Follow-ups &amp; reviews</h2>
      {!s ? <Loader2 className="spin" size={18} /> : (
        <>
          <label className="field"><span>Google review link</span>
            <input type="url" inputMode="url" value={s.reviewLink} onChange={(e) => setS({ ...s, reviewLink: e.target.value })} placeholder="https://g.page/r/…/review" />
            <small className="muted">Google Business Profile → Ask for reviews → copy the link. Review reminders show on Today once this is set.</small>
          </label>
          <label className="field"><span>Review message</span><textarea rows={3} value={s.reviewText} onChange={(e) => setS({ ...s, reviewText: e.target.value })} /></label>
          <div className="form-2">
            <label className="field"><span>Follow up if not opened after (days)</span><input type="number" min="1" value={s.followAfterDays} onChange={(e) => setS({ ...s, followAfterDays: Number(e.target.value) || 2 })} /></label>
            <label className="field"><span>Follow up if opened, no answer after (days)</span><input type="number" min="1" value={s.followViewedDays} onChange={(e) => setS({ ...s, followViewedDays: Number(e.target.value) || 4 })} /></label>
          </div>
          <label className="field"><span>Follow-up message</span><textarea rows={3} value={s.followText} onChange={(e) => setS({ ...s, followText: e.target.value })} /></label>
          <small className="muted">You can use {"{first}"}, {"{me}"}, {"{company}"}, {"{title}"}, {"{link}"} and {"{review}"}. Tapping Text or Email opens your phone with the message ready, and you press send.</small>
          <div className="row-actions">
            <button type="button" className="qb-mini" onClick={() => setS({ ...SALES_DEFAULTS, reviewLink: s.reviewLink })}>Default wording</button>
            <span className="grow" />
            <button className="primary-sm" disabled={busy} onClick={async () => { setBusy(true); const er = await saveSales(account, s); setBusy(false); setMsg(er || "Saved."); }}>{busy ? <Loader2 size={16} className="spin" /> : "Save"}</button>
          </div>
          {msg && <p className="muted small">{msg}</p>}
        </>
      )}
    </section>
  );
}
