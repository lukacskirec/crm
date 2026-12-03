"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid, Clock, CalendarDays, Contact, MapPin, Users, Settings as Cog, LogOut, Menu, X,
  ChevronDown, Briefcase, TrendingUp, FileText, Navigation, Hammer, Receipt,
} from "lucide-react";
import { supabase, getAccount } from "@/lib/supabase";
import { PAGES, DEFAULT_SETTINGS, loadSettings, saveSettings, applyTheme, lastTheme } from "@/lib/settings";
import ThemeBackdrop from "@/components/ThemeBackdrop";
import { loadCounts } from "@/lib/clients";
import CrewlyLogo from "@/components/CrewlyLogo";

export const PAGE_ICONS = {
  dashboard: LayoutGrid,
  today: Clock,
  schedule: CalendarDays,
  customers: Contact,
  quotes: FileText,
  jobs: Hammer,
  invoices: Receipt,
  map: MapPin,
  livemap: Navigation,
  team: Users,
  settings: Cog,
};

const GROUPS = [
  { key: "work", label: "Work", icon: Briefcase, items: ["today", "schedule"] },
  { key: "clients", label: "Clients", icon: Contact, items: ["customers", "quotes", "jobs", "invoices"] },
  { key: "sales", label: "Sales", icon: TrendingUp, items: ["map"] },
  { key: "people", label: "Team", icon: Users, items: ["livemap", "team"] },
];

const ShellContext = createContext({
  account: null,
  settings: DEFAULT_SETTINGS,
  updateSettings: async () => ({ ok: true }),
});
export const useShell = () => useContext(ShellContext);

// The signed-in account once it's loaded. Sends people to login / onboarding when needed.
export function useAccount() {
  const { account } = useShell();
  const router = useRouter();
  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    if (!account.user) router.replace("/login");
    else if (!account.company) router.replace("/onboarding");
  }, [account, router]);
  if (!account) return null;
  if (account.mode === "local") return account;
  return account.user && account.company ? account : null;
}

// owner/manager (or "this phone only" mode, where there are no roles)
export const isManager = (account) => {
  const role = account && account.profile ? account.profile.role : null;
  return !role || role === "owner" || role === "manager";
};
// can add and edit customers and jobs
export const canWriteWork = (account) => {
  const role = account && account.profile ? account.profile.role : null;
  return !role || ["owner", "manager", "rep"].includes(role);
};

// useLayoutEffect warns on the server; this runs it only in the browser.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function readGroups() {
  try {
    return JSON.parse(localStorage.getItem("side_groups") || "{}");
  } catch {
    return {};
  }
}

export default function AppShell({ children }) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const [account, setAccount] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [theme, setTheme] = useState("default");
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState({});
  const [counts, setCounts] = useState({});

  // Paint the last-used theme straight away so there's no flash of the default look.
  useBrowserLayoutEffect(() => {
    const t = lastTheme();
    setTheme(t);
    applyTheme(t);
    setGroups(readGroups());
  }, []);

  useEffect(() => {
    (async () => {
      const acc = await getAccount();
      setAccount(acc);
      const s = await loadSettings(acc.user ? acc.user.id : null);
      setSettings(s);
      setTheme(s.theme);
      applyTheme(s.theme);
    })();
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  // Little count badges in the sidebar (open quotes, active jobs, unpaid invoices).
  useEffect(() => {
    if (!account || account.mode !== "cloud" || !account.company) return;
    loadCounts(account).then(setCounts).catch(() => {});
  }, [account, pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function updateSettings(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (patch.theme) {
      setTheme(patch.theme);
      applyTheme(patch.theme);
    }
    const res = await saveSettings(account && account.user ? account.user.id : null, next);
    if (res.settings) setSettings(res.settings);
    return res;
  }

  function toggleGroup(key) {
    const next = { ...groups, [key]: !isGroupOpen(key) };
    setGroups(next);
    try {
      localStorage.setItem("side_groups", JSON.stringify(next));
    } catch {}
  }

  const current = Object.keys(PAGES).find((k) => pathname.startsWith(PAGES[k].href)) || null;
  // Groups start open; the group holding the current page is always open.
  const isGroupOpen = (key) => {
    const g = GROUPS.find((x) => x.key === key);
    if (g && g.items.includes(current)) return true;
    return groups[key] !== false;
  };

  const cloud = account && account.mode === "cloud";

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const NavLink = ({ id, nested }) => {
    const Icon = PAGE_ICONS[id];
    return (
      <Link href={PAGES[id].href} className={`side-link ${nested ? "nested" : ""} ${current === id ? "on" : ""}`}
        aria-current={current === id ? "page" : undefined}>
        <Icon size={19} /> <span>{id === "map" ? "Door-to-door map" : id === "team" ? "Team & invites" : PAGES[id].label}</span>
        {counts[id] > 0 && <em className="side-badge">{counts[id] > 99 ? "99+" : counts[id]}</em>}
      </Link>
    );
  };

  return (
    <ShellContext.Provider value={{ account, settings, updateSettings }}>
      <div className="shell">
        <ThemeBackdrop theme={theme} />

        <button className="side-burger" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}>
          <Menu size={22} />
        </button>
        {open && <div className="side-scrim" onClick={() => setOpen(false)} />}

        <aside className={`side ${open ? "open" : ""}`} aria-label="Main menu">
          <div className="side-brand">
            <CrewlyLogo size={36} />
            <div className="side-name">
              <b>Crewly</b>
              {account && account.company && <span>{account.company.name}</span>}
            </div>
            <button className="icon-plain side-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
          </div>

          <nav className="side-nav">
            <NavLink id="dashboard" />
            {GROUPS.map((g) => {
              const GIcon = g.icon;
              const isOpen = isGroupOpen(g.key);
              return (
                <div key={g.key} className="side-group">
                  <button className="side-group-btn" onClick={() => toggleGroup(g.key)} aria-expanded={isOpen}>
                    <GIcon size={17} /> <span>{g.label}</span>
                    <ChevronDown size={16} className={`side-chev ${isOpen ? "" : "closed"}`} />
                  </button>
                  {isOpen && <div className="side-items">{g.items.map((id) => <NavLink key={id} id={id} nested />)}</div>}
                </div>
              );
            })}
          </nav>

          <div className="side-bottom">
            <NavLink id="settings" />
            {cloud && (
              <button className="side-link" onClick={signOut}><LogOut size={19} /> <span>Sign out</span></button>
            )}
          </div>
        </aside>

        <main className="shell-main">{children}</main>

        <nav className="tabbar" aria-label="Pinned pages">
          {settings.bottomTabs.map((id) => {
            const Icon = PAGE_ICONS[id];
            return (
              <Link key={id} href={PAGES[id].href} className={`tab ${current === id ? "on" : ""}`}
                aria-current={current === id ? "page" : undefined}>
                <Icon size={23} strokeWidth={current === id ? 2.6 : 2} />
                <span>{PAGES[id].label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </ShellContext.Provider>
  );
}
