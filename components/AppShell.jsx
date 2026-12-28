"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  MessagesSquare, MessageCircle,
  LayoutGrid, Clock, Timer, Target, CalendarDays, Contact, MapPin, Users, Settings as Cog, LogOut, Menu, X,
  ChevronDown, Briefcase, TrendingUp, FileText, Navigation, Hammer, Receipt, Lock, Code2, Sparkles,
  Wallet, PiggyBank, ReceiptText, CalendarRange, Repeat, Tag, ShieldCheck, Lightbulb, Columns3, PencilRuler, Trophy, QrCode,
} from "lucide-react";
import { supabase, getAccount, setCrewPreviewMode } from "@/lib/supabase";
import OfflineManager from "@/components/offline/OfflineManager";
import { NeedsSignal, OfflineSchedule, OfflineClients, OfflineClient } from "@/components/offline/OfflineViews";
import { isOffline, NET_EVENT, signOutSafely } from "@/lib/offline";
import { TourProvider } from "@/components/tour/Tour";
import { WhoPullMount } from "@/components/whos/WhoPanels";
import PayNudge from "@/components/payroll/PayNudge";
import AlertsBell from "@/components/AlertsBell";
import AccountingAuto from "@/components/AccountingAuto";
import { CREW_PAGES, CREW_TABS, loadCrewPerms, readCrewPreview, writeCrewPreview } from "@/lib/crew";
import { PAGES, DEFAULT_SETTINGS, loadSettings, saveSettings, applyTheme } from "@/lib/settings";
import { loadCounts } from "@/lib/clients";
import { CHAT_READ } from "@/lib/teamChat";
import { INBOX_READ } from "@/lib/inbox";
import { accessFor, readPreview, writePreview, PLAN_BY_KEY, TOOLS } from "@/lib/plans";
import CrewlyLogo from "@/components/CrewlyLogo";
import InstallPrompt from "@/components/InstallPrompt";
import PageTip from "@/components/PageTip";
import { setViewerRole } from "@/lib/dbUpdates";
import { LockScreen, FacePrompt } from "@/components/LockScreen";
import { lockReady, lockRequired, needsLock, markUnlocked, touchActive, forgetIfClosed, faceOnHere, askedAboutFace, passkeysSupported } from "@/lib/applock";

export const PAGE_ICONS = {
  dashboard: LayoutGrid,
  today: Clock,
  hours: Timer,
  goals: Target,
  schedule: CalendarDays,
  calendar: CalendarRange,
  maintenance: Repeat,
  customers: Contact,
  inbox: MessageCircle,
  quotes: FileText,
  jobs: Hammer,
  invoices: Receipt,
  pipeline: Columns3,
  map: MapPin,
  pricing: Tag,
  doorstats: Trophy,
  flyers: QrCode,
  designs: PencilRuler,
  lights: Lightbulb,
  livemap: Navigation,
  team: Users,
  chat: MessagesSquare,
  expenses: ReceiptText,
  finances: PiggyBank,
  settings: Cog,
};

const GROUPS = [
  { key: "work", label: "Work", icon: Briefcase, items: ["today", "hours", "goals", "calendar", "schedule"] },
  { key: "clients", label: "Clients", icon: Contact, items: ["customers", "inbox", "quotes", "jobs", "maintenance", "invoices"] },
  { key: "sales", label: "Sales", icon: TrendingUp, items: ["pipeline", "map", "doorstats", "pricing", "flyers", "designs", "lights"] },
  { key: "people", label: "Team", icon: Users, items: ["livemap", "team", "chat"] },
  { key: "money", label: "Money", icon: Wallet, items: ["expenses", "finances"] },
];

const ShellContext = createContext({
  account: null,
  settings: DEFAULT_SETTINGS,
  updateSettings: async () => ({ ok: true }),
  access: accessFor(null),
  setPreview: () => {},
  refreshAccount: async () => {},
});
export const useShell = () => useContext(ShellContext);
// What this company's plan, services and tools allow (see lib/plans.js).
export const useAccess = () => useContext(ShellContext).access;

// Shown in place of a tool the plan doesn't include.
export function PlanGate({ tool, compact }) {
  const access = useAccess();
  const t = TOOLS[tool] || { label: "This" };
  const need = access.needs(tool) || PLAN_BY_KEY.pro;
  return (
    <section className={`panel plan-gate ${compact ? "compact" : ""}`}>
      <div className="plan-gate-icon"><Lock size={compact ? 20 : 26} /></div>
      <h2>{t.label} is on the {need.label} plan</h2>
      <p className="muted small">You&rsquo;re on {access.planInfo.label}. Upgrade to {need.label} to unlock it: {need.perks.slice(1).join(", ").toLowerCase()}.</p>
      <Link href="/settings#plan" className="primary slim"><Sparkles size={16} /> See plans</Link>
    </section>
  );
}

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
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState({});
  const [counts, setCounts] = useState({});
  const [isAdmin, setIsAdmin] = useState(false); // Crewly founders: show the admin link
  const [crewCalendar, setCrewCalendar] = useState(false); // Settings → Calendar → employees can see it
  const [preview, setPreviewState] = useState("");
  const [crewPreview, setCrewPreviewState] = useState(null); // owners: { id, name } while previewing as crew
  const [crewPerms, setCrewPerms] = useState(null);
  // app lock: "checking" until we know, then "locked" or "open"; nothing in the app renders until "open"
  const [lock, setLock] = useState("checking");
  const [lockReq, setLockReq] = useState(false);
  const [askFace, setAskFace] = useState(false);
  // offline mode: was there signal when this page was opened? (pages that need signal show "Needs signal"
  // instead; a page that was already open keeps working if signal drops, so nothing typed is lost)
  const [offlineHere, setOfflineHere] = useState(false);
  useEffect(() => { setOfflineHere(isOffline()); }, [pathname]);
  useEffect(() => {
    const back = () => { if (!isOffline()) setOfflineHere(false); };
    window.addEventListener("online", back);
    window.addEventListener(NET_EVENT, back);
    return () => { window.removeEventListener("online", back); window.removeEventListener(NET_EVENT, back); };
  }, []);

  useBrowserLayoutEffect(() => {
    setGroups(readGroups());
    setPreviewState(readPreview());
    setCrewPreviewState(readCrewPreview());
  }, []);
  function setCrewPreview(v) {
    writeCrewPreview(v);
    setCrewPreviewState(v);
  }

  function setPreview(plan) {
    writePreview(plan);
    setPreviewState(plan);
  }

  async function refreshAccount() {
    setAccount(await getAccount());
  }

  // Crew view: real crew, or an owner/manager previewing it. While previewing, the app gets the account
  // as a crew member would (so every screen hides what crew can't see) and reads the crew-safe views.
  const realRole = account && account.profile ? account.profile.role : null;
  const previewing = !!(crewPreview && account && account.mode === "cloud" && (realRole === "owner" || realRole === "manager"));
  const crewView = realRole === "crew" || previewing;
  const shownAccount = previewing ? { ...account, profile: { ...account.profile, role: "crew" }, crewPreview } : account;
  useEffect(() => { if (account && account.mode === "cloud" && realRole !== "crew") setCrewPreviewMode(previewing); }, [previewing, account, realRole]);
  useEffect(() => { if (crewView && account) loadCrewPerms(account).then(setCrewPerms); }, [crewView, account]);
  const crewAllowed = (id) => CREW_PAGES.includes(id) || (id === "map" && crewPerms && crewPerms.door_map) || (id === "inbox" && crewPerms && crewPerms.contact);
  useEffect(() => {
    if (!crewView || !account) return;
    const page = Object.keys(PAGES).find((k) => pathname.startsWith(PAGES[k].href));
    const jobDetail = /^\/jobs\/[0-9a-f-]{36}/.test(pathname);
    if (page && !crewAllowed(page) && !jobDetail) router.replace("/today");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crewView, pathname, account, crewPerms]);

  const access = accessFor(account, preview);

  useEffect(() => {
    (async () => {
      const acc = await getAccount();
      setAccount(acc);
      const s = await loadSettings(acc.user ? acc.user.id : null);
      setSettings(s); // the theme itself is applied app-wide by ThemeRoot
    })();
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  // App lock (database update 037): decide on open, and again when the app comes back from the background
  useEffect(() => {
    if (!account) return;
    if (account.mode !== "cloud" || !account.user) { setLock("open"); return; }
    let live = true;
    (async () => {
      if (await forgetIfClosed()) { window.location.href = "/login"; return; }
      if (!(await lockReady())) { if (live) setLock("open"); return; }
      const req = await lockRequired(account);
      if (!live) return;
      setLockReq(req);
      if (needsLock(req, "open")) setLock("locked");
      else { markUnlocked(); setLock("open"); }
    })();
    return () => { live = false; };
  }, [account]);
  useEffect(() => {
    if (lock === "checking" || !account || account.mode !== "cloud") return;
    const onVis = () => {
      if (document.visibilityState === "hidden") { touchActive(); document.documentElement.classList.add("app-hidden"); return; }
      document.documentElement.classList.remove("app-hidden");
      if (lock === "open" && needsLock(lockReq, "return")) setLock("locked");
    };
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(() => { if (document.visibilityState === "visible" && lock === "open") touchActive(); }, 30000);
    return () => { document.removeEventListener("visibilitychange", onVis); clearInterval(t); };
  }, [lock, lockReq, account]);
  // after unlocking on a phone that can do Face ID: offer to turn it on (once per device)
  useEffect(() => {
    if (lock !== "open" || !account || account.mode !== "cloud" || faceOnHere() || askedAboutFace()) return;
    let live = true;
    lockReady().then(async (ok) => { if (ok && live && (await passkeysSupported())) setAskFace(true); });
    return () => { live = false; };
  }, [lock, account]);

  useEffect(() => {
    if (!account || account.mode !== "cloud" || !account.user) return;
    supabase.rpc("is_platform_admin").then(({ data }) => setIsAdmin(!!data), () => {});
  }, [account]);

  // Little count badges in the sidebar (open quotes, active jobs, unpaid invoices).
  useEffect(() => {
    if (!account || account.mode !== "cloud" || !account.company) return;
    // "needs a database update" messages read differently for owners/managers and everyone else
    setViewerRole(account && account.profile ? account.profile.role || "owner" : "owner");
    loadCounts(account).then(setCounts).catch(() => {});
    if (account && account.mode === "cloud" && !isManager(account)) {
      supabase.from("company_settings").select("calendar").eq("company_id", account.company.id).maybeSingle()
        .then(({ data }) => setCrewCalendar(!!(data && data.calendar && data.calendar.employees)), () => {});
    }
  }, [account, pathname]);

  // Team chat badge: count new messages from others as they arrive, clear it once the chat is read
  useEffect(() => {
    if (!account || account.mode !== "cloud" || !account.company || !account.user) return;
    const me = account.user.id;
    const ch = supabase.channel(`chat-badge-${account.company.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "team_messages", filter: `company_id=eq.${account.company.id}` }, (p) => {
        if (p.new && p.new.sender !== me && !window.location.pathname.startsWith("/chat")) setCounts((c) => ({ ...c, chat: (c.chat || 0) + 1 }));
      })
      .subscribe();
    const read = () => setCounts((c) => ({ ...c, chat: 0 }));
    window.addEventListener(CHAT_READ, read);
    // Inbox badge: recount when a client texts in, or a conversation is read
    let t = null;
    const recount = () => { clearTimeout(t); t = setTimeout(() => loadCounts(account).then(setCounts).catch(() => {}), 400); };
    const sms = supabase.channel(`inbox-badge-${account.company.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `company_id=eq.${account.company.id}` }, recount)
      .subscribe();
    window.addEventListener(INBOX_READ, recount);
    return () => { clearTimeout(t); supabase.removeChannel(ch); supabase.removeChannel(sms); window.removeEventListener(CHAT_READ, read); window.removeEventListener(INBOX_READ, recount); };
  }, [account]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function updateSettings(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (patch.theme) applyTheme(patch.theme); // every screen and open tab updates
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
    if (await signOutSafely()) router.replace("/login");
  }

  // with no signal: today, a job and the time clock work as normal; schedule, jobs and clients come from the
  // copy saved on this phone; anything else (texts, payments, reports, settings, imports…) needs signal
  function offlineView() {
    const jobDetail = /^\/jobs\/[0-9a-f-]{36}/.test(pathname);
    const clientDetail = pathname.match(/^\/customers\/([0-9a-f-]{36})/);
    if (current === "today" || jobDetail) return children;
    // the Home Screen app opens on the dashboard: with no signal, show this week's saved jobs there
    if (current === "dashboard") return <OfflineSchedule account={shownAccount} />;
    if (clientDetail) return <OfflineClient account={shownAccount} id={clientDetail[1]} />;
    if (current === "schedule" || current === "jobs" || current === "calendar") return <OfflineSchedule account={shownAccount} />;
    if (current === "customers" && !pathname.startsWith("/customers/import")) return <OfflineClients account={shownAccount} />;
    return <NeedsSignal title={current && PAGES[current] ? PAGES[current].label : ""} />;
  }

  const pageState = (id) => access.state(id);
  // can this person open that page? (the guided tour skips steps for pages they can't use)
  const canSee = (id) => !!PAGES[id] && pageState(id) === "on" && (!crewView || crewAllowed(id))
    && !(id === "finances" && !isManager(account)) && !(id === "designs" && !canWriteWork(account)) && !(id === "calendar" && !isManager(account) && !crewCalendar && !crewView);
  const currentState = current ? pageState(current) : "on";

  const NavLink = ({ id, nested }) => {
    const Icon = PAGE_ICONS[id];
    const st = pageState(id);
    if (st === "hidden") return null;
    if (crewView && !crewAllowed(id)) return null;
    if (id === "finances" && !isManager(account)) return null;
    if (id === "designs" && !canWriteWork(account)) return null;
    if (id === "calendar" && !isManager(account) && !crewCalendar && !crewView) return null;
    return (
      <Link href={PAGES[id].href} data-tour={`nav-${id}`} className={`side-link ${nested ? "nested" : ""} ${current === id ? "on" : ""} ${st === "locked" ? "locked" : ""}`}
        aria-current={current === id ? "page" : undefined}>
        <Icon size={19} /> <span>{id === "map" ? "Door-to-door map" : id === "team" ? "Team, pay & invites" : id === "chat" ? "Team chat" : PAGES[id].label}</span>
        {st === "locked" ? (
          <em className="side-lock"><Lock size={11} /> {access.needs(id).label}</em>
        ) : counts[id] > 0 && <em className="side-badge">{counts[id] > 99 ? "99+" : counts[id]}</em>}
      </Link>
    );
  };

  if (account && account.mode === "cloud" && account.user && lock !== "open") {
    return lock === "locked"
      ? <LockScreen account={account} required={lockReq} onUnlock={() => { markUnlocked(); setLock("open"); }} />
      : <div className="lock-screen" aria-busy="true" />;
  }

  return (
    <ShellContext.Provider value={{ account: shownAccount, realAccount: account, settings, updateSettings, access, setPreview, refreshAccount, crewPreview: previewing ? crewPreview : null, setCrewPreview }}>
      <TourProvider account={shownAccount} canSee={canSee} featureOn={(t) => access.state(t) === "on"} setMenu={setOpen} page={current} pathname={pathname}>
      <div className="shell">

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
              {access.devAccount && (
                <Link href="/settings#plan" className={`dev-chip ${access.previewing ? "preview" : ""}`}>
                  <Code2 size={11} /> {access.previewing ? `Previewing ${PLAN_BY_KEY[access.previewing].label}` : "Developer mode"}
                </Link>
              )}
            </div>
            <button className="icon-plain side-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
          </div>

          <nav className="side-nav" data-tour="menu">
            {!crewView && <NavLink id="dashboard" />}
            {GROUPS.map((g) => {
              if (g.items.every((id) => pageState(id) === "hidden")) return null;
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
            {isAdmin && (
              <Link href="/admin" className={`side-link ${pathname.startsWith("/admin") ? "on" : ""}`}><ShieldCheck size={19} /> <span>Crewly admin</span></Link>
            )}
            <NavLink id="settings" />
            {cloud && (
              <button className="side-link" onClick={signOut}><LogOut size={19} /> <span>Sign out</span></button>
            )}
          </div>
        </aside>

        <main className="shell-main">
          {previewing && (
            <div className="crew-preview-bar" role="status">
              <span>Previewing as <b>{crewPreview.name || "crew"}</b> (crew). Prices are hidden, just like they see it.</span>
              <button onClick={() => { setCrewPreview(null); router.push("/settings?s=crew"); }}>Exit</button>
            </div>
          )}
          {cloud && <OfflineManager account={account} />}
          {currentState === "on" ? (offlineHere && cloud ? offlineView() : children) : (
            <div className="page">
              <header className="page-top"><h1>{PAGES[current].label}</h1></header>
              {currentState === "locked" ? <PlanGate tool={current} /> : (
                <section className="panel plan-gate">
                  <h2>{PAGES[current].label} is turned off</h2>
                  <p className="muted small">It isn&rsquo;t part of the services or tools you picked. You can turn it on in Settings.</p>
                  <Link href="/settings#plan" className="primary slim">Open settings</Link>
                </section>
              )}
            </div>
          )}
        </main>

        {askFace && <FacePrompt onDone={() => setAskFace(false)} />}
        <div className="desk-strip" aria-hidden="true" />
        {cloud && <AlertsBell account={account} />}
        {cloud && <PayNudge account={account} />}
        {cloud && !crewView && ["owner", "manager"].includes(realRole) && settings.pullWho !== false && <WhoPullMount account={account} />}
        {cloud && ["owner", "manager"].includes(realRole) && <AccountingAuto account={account} />}
        <InstallPrompt />
        {currentState === "on" && current && <PageTip page={current} />}

        <nav className="tabbar" aria-label="Pinned pages">
          {(crewView
            ? (() => {
              // crew: Goals instead of Clients, and always My hours and Goals
              const mine = settings.bottomTabs.map((id) => (id === "customers" ? "goals" : id)).filter((id, i, l) => crewAllowed(id) && l.indexOf(id) === i);
              let base = mine.length >= 2 ? mine : CREW_TABS;
              for (const want of ["hours", "goals"]) if (!base.includes(want)) base = [base[0], want, ...base.slice(1)];
              // Team chat always fits: it takes the last spot if the bar is full
              if (!base.includes("chat")) base = [...base.slice(0, 4), "chat"];
              return base.slice(0, 5);
            })()
            : settings.bottomTabs).filter((id) => pageState(id) === "on").map((id) => {
            const Icon = PAGE_ICONS[id];
            return (
              <Link key={id} href={PAGES[id].href} data-tour={`tab-${id}`} className={`tab ${current === id ? "on" : ""}`}
                aria-current={current === id ? "page" : undefined}>
                <Icon size={23} strokeWidth={current === id ? 2.6 : 2} />
                {(id === "chat" || id === "inbox") && counts[id] > 0 && current !== id && <em className="tab-badge" aria-label={`${counts[id]} unread`}>{counts[id] > 99 ? "99+" : counts[id]}</em>}
                <span>{PAGES[id].label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      </TourProvider>
    </ShellContext.Provider>
  );
}
