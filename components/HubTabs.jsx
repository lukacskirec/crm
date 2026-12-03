"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount, useAccess } from "@/components/AppShell";
import { canSeePrices, canManageMoney } from "@/lib/clients";

// Clients · Quotes · Jobs · Invoices switcher shown at the top of those four pages.
export default function HubTabs() {
  const account = useAccount();
  const access = useAccess();
  const path = usePathname() || "";
  const tabs = [
    { href: "/customers", label: "Clients" },
    access.can("quotes") && canSeePrices(account) && { href: "/quotes", label: "Quotes" },
    { href: "/jobs", label: "Jobs" },
    access.can("invoices") && canManageMoney(account) && { href: "/invoices", label: "Invoices" },
  ].filter(Boolean);
  return (
    <nav className="segx hub-tabs" aria-label="Clients, quotes, jobs and invoices">
      {tabs.map((t) => {
        const on = path === t.href || path.startsWith(t.href + "/");
        return (
          <Link key={t.href} href={t.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>{t.label}</Link>
        );
      })}
    </nav>
  );
}

// Same pill switcher, for tabs inside a page (client Overview / Work / Notes).
export function SegTabs({ tabs, value, onChange, label }) {
  return (
    <div className="segx" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={value === t.key}
          className={value === t.key ? "on" : ""} onClick={() => onChange(t.key)}>
          {t.label}{t.count != null && <span className="seg-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
