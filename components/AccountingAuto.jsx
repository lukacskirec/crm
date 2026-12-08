"use client";

import { useEffect } from "react";
import { loadAccounting, syncAll, saveAccounting, buildPackage, emailPackage, lastMonth } from "@/lib/accounting";

const KEY = "acc_auto_last_v1";

// Runs quietly while an owner or manager has Crewly open:
// - QuickBooks: sends anything new or changed every few minutes (and retries what failed earlier)
// - My accountant with "Send automatically": last month's package goes out on or after the 1st, once
export default function AccountingAuto({ account }) {
  useEffect(() => {
    if (!account || account.mode !== "cloud" || !account.company) return;
    const owner = account.profile && account.profile.role === "owner";
    let busy = false;
    async function tick() {
      if (busy || document.visibilityState !== "visible") return;
      // one tab at a time, at most every 5 minutes
      try { const t = Number(localStorage.getItem(KEY) || 0); if (Date.now() - t < 5 * 60 * 1000) return; localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
      busy = true;
      try {
        const r = await loadAccounting(account);
        const s = r.settings;
        if (!s) return;
        if (s.mode === "quickbooks") await syncAll();
        if (s.mode === "accountant" && owner && s.auto_send && s.accountant_email) {
          const m = lastMonth();
          if (s.last_auto_sent !== m.key) {
            const p = await buildPackage(account, m.from, m.to);
            if (p.blob) {
              const e = await emailPackage(account, s, p.blob, m.from, m.to);
              if (!e.error) await saveAccounting(account, { last_auto_sent: m.key });
            }
          }
        }
      } catch { /* try again next time */ } finally { busy = false; }
    }
    const first = setTimeout(tick, 8000);
    const t = setInterval(tick, 5 * 60 * 1000 + 5000);
    const onShow = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [account]);
  return null;
}
