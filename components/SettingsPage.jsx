"use client";

import MyEquipment from "@/components/designs/MyEquipment";
import PushCard from "@/components/PushCard";
import CardSettings from "@/components/CardSettings";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, GripVertical, Pin, PinOff, Loader2, LogOut, CloudSun, KeyRound, Code2, Lock, Sparkles, Search, X, ChevronRight, ChevronLeft, UserRound, Palette, PanelBottom, PartyPopper, MapPin, Wallet, PiggyBank, FileText, Brush, Images, FileSignature, CalendarDays, TrendingUp, ListChecks, Tag as TagIcon, LayoutTemplate, Wrench, HardHat, BookOpen, PhoneMissed, BellRing, Upload, Star, Gift, Inbox as InboxIcon, Compass, PenTool, Bell, IdCard , Banknote } from "lucide-react";
import { PLANS, FEATURE_SWITCHES } from "@/lib/plans";
import { SERVICES } from "@/lib/services";
import { supabase } from "@/lib/supabase";
import { signOutSafely } from "@/lib/offline";
import { PAGES, THEMES, MAX_TABS } from "@/lib/settings";
import { useShell, useAccount, PAGE_ICONS, isManager } from "@/components/AppShell";
import { ThemeScene } from "@/components/ThemeBackdrop";
import NewPasswordForm from "@/components/NewPasswordForm";
import { getLocationState, subscribeLocation } from "@/lib/crewLocation";
import { celebrate } from "@/lib/celebrate";
import TagSettings from "@/components/TagSettings";
import QuoteSettings from "@/components/QuoteSettings";
import QuoteLookSettings from "@/components/QuoteLookSettings";
import GallerySettings from "@/components/GallerySettings";
import ContractSettings from "@/components/ContractSettings";
import FinanceSettings from "@/components/FinanceSettings";
import AccountingSettings from "@/components/AccountingSettings";
import MissedCallSettings from "@/components/MissedCallSettings";
import FollowupSettings from "@/components/FollowupSettings";
import ImportCenter from "@/components/ImportCenter";
import ReviewSettings from "@/components/ReviewSettings";
import ReferralSettings from "@/components/referrals/ReferralSettings";
import LeadSourceSettings from "@/components/pipeline/LeadSourceSettings";
import { needsAttention } from "@/lib/reviews";
import PaymentSettings from "@/components/PaymentSettings";
import CrewSettings from "@/components/CrewSettings";
import SecuritySettings from "@/components/SecuritySettings";
import SetupStatus from "@/components/SetupStatus";
import ChecklistSettings from "@/components/ChecklistSettings";
import CalendarSettings from "@/components/CalendarSettings";
import SalesSettings from "@/components/SalesSettings";
import TemplateSettings from "@/components/TemplateSettings";
import { setupMsg } from "@/lib/dbUpdates";
import TourHelp from "@/components/tour/TourHelp";

// iPhone-style Settings: a search bar, grouped rows with coloured icons, each row opens its own page
// (/settings?s=<key>) with a "‹ Settings" back button. Old /settings#… links open the matching page.
const SECTIONS = [
  { key: "account", group: "You", label: "Account", icon: UserRound, color: "#64748b", words: "name email phone mobile password sign out log out profile security face id lock passkey touch id fingerprint devices" },
  { key: "themes", group: "You", label: "Themes", icon: Palette, color: "#a855f7", words: "theme colour color background picture scene dark accent look wallpaper appearance pull down who's working whos working" },
  { key: "bottombar", group: "You", label: "Bottom bar", icon: PanelBottom, color: "#0ea5e9", words: "pin tabs menu bottom navigation favourite pages" },
  { key: "notifications", group: "You", label: "Notifications", icon: Bell, color: "#f97316", words: "notifications push alerts buzz phone booking signed quote texts", cloud: true },
  { key: "card", group: "You", label: "My business card", icon: IdCard, color: "#14b8a6", words: "business card digital card share link qr reviews photos before after vcard contact", cloud: true },
  { key: "celebrations", group: "You", label: "Sounds & celebrations", icon: PartyPopper, color: "#f43f5e", words: "confetti party horn sound approve celebrate" },
  { key: "weather", group: "You", label: "Weather", icon: CloudSun, color: "#38bdf8", words: "weather city location forecast" },
  { key: "help", group: "You", label: "Help & tour", icon: Compass, color: "#0891b2", words: "help tour guide walkthrough tutorial what's new whats new how to learn show me around start over", cloud: true },
  { key: "location", group: "You", label: "Location sharing", icon: MapPin, color: "#22c55e", words: "location gps live map punch in sharing privacy", cloud: true },
  { key: "designstudio", group: "Business", label: "Design Studio", icon: PenTool, color: "#7c3aed", words: "design studio ai render sprinkler spray areas driveway dry fake sprinklers keep inside gemini chatgpt picture", cloud: true },
  { key: "plan", group: "Business", label: "Plan & services", icon: Sparkles, color: "#6366f1", words: "plan services tools upgrade developer mode features" },
  { key: "crew", group: "Business", label: "Crew permissions", icon: HardHat, color: "#ea580c", words: "crew permissions preview employees workers team today prices hide", manager: true },
  { key: "payroll", group: "Business", label: "Pay & payroll", icon: Banknote, color: "#059669", words: "pay wage wages rate rates salary hourly payroll timesheets hours employees staff pay rate set pay", manager: true, cloud: true, href: "/team#pay" },
  { key: "paid", group: "Business", label: "Getting paid", icon: Wallet, color: "#16a34a", words: "payments pay e-transfer etransfer interac stripe card credit cheque cash invoice autodeposit", manager: true },
  { key: "accounting", group: "Business", label: "Accounting", icon: BookOpen, color: "#2ca01c", words: "quickbooks quick books accountant bookkeeper xero export taxes hst books sync intuit", manager: true, cloud: true },
  { key: "finances", group: "Business", label: "Finances", icon: PiggyBank, color: "#10b981", words: "overhead commission rates profit labour cost money", manager: true },
  { key: "quotes", group: "Business", label: "Quotes", icon: FileText, color: "#3b82f6", words: "quote terms upsells add-ons pairings service types salespeople", manager: true },
  { key: "quotelook", group: "Business", label: "Quote look", icon: Brush, color: "#8b5cf6", words: "logo brand colour template font header quote design", manager: true },
  { key: "gallery", group: "Business", label: "Past project galleries", icon: Images, color: "#ec4899", words: "photos gallery past work pictures", manager: true },
  { key: "contracts", group: "Business", label: "Contracts", icon: FileSignature, color: "#0f766e", words: "contract agreement signature legal", manager: true },
  { key: "calendar", group: "Business", label: "Calendar & messages", icon: CalendarDays, color: "#ef4444", words: "calendar reminders booking confirmations messages texts on my way arrival window", manager: true },
  { key: "reviews", group: "Business", label: "Reviews", icon: Star, color: "#eab308", words: "reviews google review stars feedback rating reputation homestars facebook yelp ask for a review", manager: true, cloud: true },
  { key: "leads", group: "Business", label: "Lead sources", icon: InboxIcon, color: "#0ea5e9", words: "leads website form wix wordpress squarespace webhook zapier google ads facebook ads instagram lead ads pipeline embed", manager: true, cloud: true },
  { key: "referrals", group: "Business", label: "Referrals", icon: Gift, color: "#db2777", words: "referral refer a friend rewards credit discount word of mouth client page portal share link", manager: true, cloud: true },
  { key: "followups", group: "Business", label: "Automatic follow-ups", icon: BellRing, color: "#7c3aed", words: "follow up followup reminders appointment reminder invoice overdue unpaid quote nudge rebook book again repeat seasonal gutters snow windows lawn", manager: true, cloud: true },
  { key: "missed", group: "Business", label: "Missed calls", icon: PhoneMissed, color: "#e11d48", words: "missed call text back textback ai assistant auto reply voicemail forward twilio", manager: true, cloud: true },
  { key: "sales", group: "Business", label: "Sales follow-ups", icon: TrendingUp, color: "#f59e0b", words: "follow up sales nudges send from my phone", manager: true },
  { key: "checklists", group: "Business", label: "Job checklists", icon: ListChecks, color: "#14b8a6", words: "checklist job tasks crew", manager: true },
  { key: "tags", group: "Business", label: "Tags", icon: TagIcon, color: "#f97316", words: "tags labels clients", manager: true },
  { key: "import", group: "Business", label: "Import", icon: Upload, color: "#0d9488", words: "import jobber housecall quickbooks spreadsheet csv excel move switch bring over invoices quotes jobs payments expenses clients customers", manager: true, cloud: true },
  { key: "templates", group: "Business", label: "Templates", icon: LayoutTemplate, color: "#0284c7", words: "templates starters quote starters", manager: true },
  { key: "setup", group: "Setup", label: "Setup & updates", icon: Wrench, color: "#78716c", words: "setup database updates ai writing email resend anthropic key connect check again" },
];
// old links: /settings#ai → Setup, #getting-paid → Getting paid …
const HASH_TO = { crew: "crew", ai: "setup", email: "setup", "db-updates": "setup", setup: "setup", plan: "plan", "getting-paid": "paid", finances: "finances", accounting: "accounting", quickbooks: "accounting", confirmations: "calendar", calendar: "calendar", contracts: "contracts" };

export default function SettingsPage() {
  const account = useAccount();
  const { settings, updateSettings } = useShell();
  const router = useRouter();
  const params = useSearchParams();
  const open = params.get("s") || "";
  const [msg, setMsg] = useState("");
  const [term, setTerm] = useState("");

  // old #links open the right page
  useEffect(() => {
    if (open || typeof window === "undefined") return;
    const h = window.location.hash.replace("#", "");
    if (h && HASH_TO[h]) router.replace(`/settings?s=${HASH_TO[h]}#${h}`);
  }, [open, router]);
  useEffect(() => { window.scrollTo(0, 0); }, [open]);
  // red badge on Reviews when 1–3 star feedback or a "call me" hasn't been handled
  const [reviewAtt, setReviewAtt] = useState(0);
  useEffect(() => {
    if (!account || account.mode !== "cloud" || !isManager(account)) return;
    needsAttention().then(setReviewAtt);
  }, [account, open]);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;

  async function save(patch, okMsg) {
    const res = await updateSettings(patch);
    setMsg(res.ok ? okMsg : setupMsg("005"));
    setTimeout(() => setMsg(""), 3000);
  }

  const manager = isManager(account);
  const visible = SECTIONS.filter((x) => (!x.manager || manager) && (!x.cloud || account.mode === "cloud"));
  const themeLabel = (THEMES.find((t) => t.key === settings.theme) || THEMES[0] || {}).label;
  const value = {
    account: account.mode === "cloud" ? (account.profile && account.profile.full_name) || account.user.email : "This phone only",
    themes: themeLabel,
    bottombar: `${(settings.bottomTabs || []).length} pinned`,
    celebrations: settings.celebrationSounds !== false ? "On" : "Off",
    weather: settings.weatherCity || "My location",
  };

  const section = visible.find((x) => x.key === open);
  if (section) {
    const body = {
      account: <><AccountSettings account={account} /><SecuritySettings account={account} /></>,
      themes: (
        <>
        <section className="panel">
          <p className="muted small">The scene behind the whole app, and the accent colour for buttons.</p>
          <div className="theme-cards">
            {THEMES.map((t) => (
              <button key={t.key} className={`theme-card ${settings.theme === t.key ? "on" : ""}`} onClick={() => save({ theme: t.key }, `${t.label} theme on`)} aria-pressed={settings.theme === t.key}>
                <div className={`theme-thumb thumb-${t.key}`}><ThemeScene theme={t.key} small /></div>
                <div className="theme-name"><b>{t.label}</b>{settings.theme === t.key && <Check size={18} />}</div>
                <span className="muted small">{t.hint}</span>
              </button>
            ))}
          </div>
        </section>
        {manager && account.mode === "cloud" && (
          <section className="panel">
            <label className="toggle-row big">
              <input type="checkbox" checked={settings.pullWho !== false}
                onChange={(e) => save({ pullWho: e.target.checked }, e.target.checked ? "Pull down for Who's working is on" : "Pull down for Who's working is off")} />
              Pull down for Who&rsquo;s working
            </label>
            <p className="muted small">Drag down from the little bar at the top of any page to see who&rsquo;s on the clock. On a computer it&rsquo;s a button at the top. This phone or computer only.</p>
          </section>
        )}
        </>
      ),
      bottombar: <BottomBarSettings tabs={settings.bottomTabs} onSave={(bottomTabs) => save({ bottomTabs }, "Bottom bar saved")} />,
      celebrations: (
        <section className="panel">
          <p className="muted small">When a client approves a quote, everyone with Crewly open gets confetti and a party horn.</p>
          <label className="toggle-row big">
            <input type="checkbox" checked={settings.celebrationSounds !== false}
              onChange={(e) => save({ celebrationSounds: e.target.checked }, e.target.checked ? "Celebration sounds on" : "Celebration sounds off")} />
            Celebration sounds
          </label>
          <button className="ghost" style={{ marginTop: 10 }} onClick={() => celebrate({ sound: settings.celebrationSounds !== false })}>🎉 Try it</button>
        </section>
      ),
      designstudio: (
        <section className="panel">
          <BusinessPhone />
          <label className="toggle-row big dr-look-opt">
            <input type="checkbox" data-act="eq-ask-setting" checked={settings.designEqAsk !== false}
              onChange={(e) => save({ designEqAsk: e.target.checked }, e.target.checked ? "Crewly asks which equipment as you place things" : "Pick equipment later")} />
            <span className="dr-set-text"><b>Ask which equipment as I place things</b><span className="muted small">Which head, what pipe, what timer… with &ldquo;Same as last time&rdquo;. Turn off to pick later (tap anything to set it).</span></span>
          </label>
          <MyEquipmentHere />
          <label className="toggle-row big dr-look-opt">
            <input type="checkbox" data-act="auto-ai" checked={settings.designAutoAi !== false}
              onChange={(e) => save({ designAutoAi: e.target.checked }, e.target.checked ? "The AI render starts when you open AI render" : "The AI render waits for you to tap it")} />
            <span className="dr-set-text"><b>Start the AI render as soon as I open it</b><span className="muted small">Only when the design doesn&rsquo;t have an AI render yet. Uses 1 AI render.</span></span>
          </label>
          <div className="dr-look" role="radiogroup" aria-label="AI render look">
            <b>AI render look</b>
            {[["whole", "Whole picture, cleaned up", "The AI redraws the whole yard crisp and clean, like a professional photo. Crewly takes out any water the AI made up outside your spray areas (and off driveways, the house and past fences)."],
              ["inside", "Only inside the spray areas", "Only the sprays come from the AI; everything else stays the real photo. Most exact, but the picture is only as sharp as the satellite photo."]].map(([k, t, d]) => (
              <label key={k} className="toggle-row big dr-look-opt">
                <input type="radio" name="ai-look" data-act={`look-${k}`} checked={(settings.designAiLook || "whole") === k}
                  onChange={() => save({ designAiLook: k }, k === "whole" ? "AI renders: whole picture, cleaned up" : "AI renders: only inside the spray areas")} />
                <span className="dr-set-text"><b>{t}</b><span className="muted small">{d}</span></span>
              </label>
            ))}
            <p className="muted small">Applies to new renders on this phone or computer.</p>
          </div>
          <div className="dr-look" role="radiogroup" aria-label="Outside the property">
            <b>Just this property: outside the property line</b>
            {[["crop", "Crop", "Zoom in on the property so the neighbours' houses are cut off."],
              ["fade", "Fade", "Keep the whole picture, but soften and lighten everything outside the property."],
              ["blank", "Blank", "Replace everything outside the property with a plain light background."]].map(([k, t, d]) => (
              <label key={k} className="toggle-row big dr-look-opt">
                <input type="radio" name="prop-look" data-act={`prop-${k}`} checked={(settings.designPropertyLook || "crop") === k}
                  onChange={() => save({ designPropertyLook: k }, `Outside the property: ${t}`)} />
                <span className="dr-set-text"><b>{t}</b><span className="muted small">{d}</span></span>
              </label>
            ))}
            <p className="muted small">The property line comes from your property fence, a Property line outline, or everything you&rsquo;ve outlined. The client&rsquo;s link and copies look the same.</p>
          </div>
        </section>
      ),
      weather: <WeatherSettings city={settings.weatherCity} onSave={(weatherCity) => save({ weatherCity }, weatherCity ? `Weather set to ${weatherCity}` : "Weather will use your location")} />,
      location: <LocationSettings />,
      notifications: <PushCard account={account} />,
      card: <CardSettings account={account} />,
      plan: <PlanSettings account={account} />,
      paid: <PaymentSettings account={account} />,
      crew: <CrewSettings account={account} />,
      finances: <FinanceSettings account={account} />,
      accounting: <AccountingSettings account={account} />,
      quotes: <QuoteSettings account={account} />,
      quotelook: <QuoteLookSettings account={account} />,
      gallery: <GallerySettings account={account} />,
      contracts: <ContractSettings account={account} />,
      calendar: <CalendarSettings account={account} />,
      missed: <MissedCallSettings account={account} />,
      followups: <FollowupSettings account={account} />,
      import: <ImportCenter account={account} />,
      reviews: <ReviewSettings account={account} />,
      referrals: <ReferralSettings account={account} />,
      leads: <LeadSourceSettings account={account} />,
      sales: <SalesSettings account={account} />,
      checklists: <ChecklistSettings account={account} />,
      tags: <TagSettings account={account} />,
      templates: <TemplateSettings account={account} />,
      setup: <SetupStatus account={account} />,
      help: <TourHelp />,
    }[section.key];
    return (
      <div className="page set-sub">
        <header className="set-subhead">
          <button className="set-back" onClick={() => (window.history.length > 1 ? router.back() : router.push("/settings"))}><ChevronLeft size={22} /> Settings</button>
          <h1>{section.label}</h1>
        </header>
        {msg && <p className="auth-msg ok">{msg}</p>}
        {body}
      </div>
    );
  }

  const t = term.trim().toLowerCase();
  const hits = t ? visible.filter((x) => `${x.label} ${x.words}`.toLowerCase().includes(t)) : null;
  const Row = ({ x }) => {
    const I = x.icon;
    return (
      <li>
        <button className="set-row" onClick={() => router.push(x.href || `/settings?s=${x.key}`)} data-act={`set-row-${x.key}`}>
          <span className="set-ico" style={{ background: x.color }}><I size={17} /></span>
          <span className="set-label">{x.label}</span>
          {value[x.key] && <span className="set-val">{value[x.key]}</span>}
          {x.key === "reviews" && reviewAtt > 0 && <span className="rv-badge">{reviewAtt}</span>}
          <ChevronRight size={18} className="set-chev" />
        </button>
      </li>
    );
  };

  return (
    <div className="page set-index">
      <header className="page-top"><h1>Settings</h1></header>
      <label className="set-search">
        <Search size={17} />
        <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search settings" aria-label="Search settings" autoComplete="off" enterKeyHint="search" />
        {term && <button className="icon-plain" onClick={() => setTerm("")} aria-label="Clear"><X size={16} /></button>}
      </label>
      {account.mode === "cloud" && !t && (
        <button className="set-me" onClick={() => router.push("/settings?s=account")}>
          <span className="avatar">{String((account.profile && account.profile.full_name) || account.user.email || "?").slice(0, 1).toUpperCase()}</span>
          <span className="grow"><b>{(account.profile && account.profile.full_name) || "Your account"}</b><small>{account.user.email} · {account.company && account.company.name}</small></span>
          <ChevronRight size={18} className="set-chev" />
        </button>
      )}
      {hits ? (
        hits.length ? <ul className="set-group">{hits.map((x) => <Row key={x.key} x={x} />)}</ul>
          : <p className="muted set-none">No settings match &ldquo;{term.trim()}&rdquo;.</p>
      ) : (
        ["You", "Business", "Setup"].map((g) => {
          const rows = visible.filter((x) => x.group === g && x.key !== "account");
          return rows.length ? (
            <div key={g}>
              <h2 className="set-gh">{g}</h2>
              <ul className="set-group">{rows.map((x) => <Row key={x.key} x={x} />)}</ul>
            </div>
          ) : null;
        })
      )}
    </div>
  );
}

// Pin up to 5 pages to the bottom bar and drag them into order.
function BottomBarSettings({ tabs, onSave }) {
  const [list, setList] = useState(tabs);
  const [dragging, setDragging] = useState(null);
  const listRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => setList(tabs), [tabs]);

  const unpinned = Object.keys(PAGES).filter((id) => !list.includes(id));

  function commit(next) {
    setList(next);
    onSave(next);
  }

  function onHandleDown(e, id) {
    e.preventDefault();
    const rows = [...listRef.current.querySelectorAll("li")];
    const h = rows[0] ? rows[0].getBoundingClientRect().height + 6 : 58;
    drag.current = { id, startY: e.clientY, rowH: h, from: list.indexOf(id), order: list };
    setDragging(id);
    const move = (ev) => {
      const d = drag.current;
      if (!d) return;
      const shift = Math.round((ev.clientY - d.startY) / d.rowH);
      const to = Math.max(0, Math.min(d.order.length - 1, d.from + shift));
      const next = d.order.filter((x) => x !== d.id);
      next.splice(to, 0, d.id);
      setList(next);
      d.latest = next;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const d = drag.current;
      drag.current = null;
      setDragging(null);
      if (d && d.latest && d.latest.join() !== d.order.join()) commit(d.latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  return (
    <section className="panel">
      <h2>Bottom bar</h2>
      <p className="muted small">Pin your favourite pages to the bar at the bottom of your phone (up to {MAX_TABS}). Drag <GripVertical size={13} /> to reorder.</p>
      <ul className="pin-list" ref={listRef}>
        {list.map((id) => {
          const Icon = PAGE_ICONS[id];
          return (
            <li key={id} className={dragging === id ? "dragging" : ""}>
              <span className="pin-handle" onPointerDown={(e) => onHandleDown(e, id)} aria-label={`Drag to reorder ${PAGES[id].label}`} role="button" tabIndex={0}>
                <GripVertical size={20} />
              </span>
              <Icon size={20} />
              <b className="grow">{PAGES[id].label}</b>
              <button className="icon-plain" disabled={list.length <= 1} onClick={() => commit(list.filter((x) => x !== id))} aria-label={`Unpin ${PAGES[id].label}`}>
                <PinOff size={18} />
              </button>
            </li>
          );
        })}
      </ul>
      {unpinned.length > 0 && (
        <>
          <h3 className="pin-sub">Not pinned</h3>
          <ul className="pin-list off">
            {unpinned.map((id) => {
              const Icon = PAGE_ICONS[id];
              return (
                <li key={id}>
                  <Icon size={20} />
                  <b className="grow">{PAGES[id].label}</b>
                  <button className="ghost pin-btn" disabled={list.length >= MAX_TABS} onClick={() => commit([...list, id])}>
                    <Pin size={16} /> Pin
                  </button>
                </li>
              );
            })}
          </ul>
          {list.length >= MAX_TABS && <p className="muted small">The bar is full. Unpin something first.</p>}
        </>
      )}
    </section>
  );
}

function WeatherSettings({ city, onSave }) {
  const [value, setValue] = useState(city);
  useEffect(() => setValue(city), [city]);
  return (
    <section className="panel">
      <h2><CloudSun size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Weather</h2>
      <p className="muted small">Leave blank to use your phone&rsquo;s location, or type a city (e.g. Newmarket).</p>
      <form className="btn-row" onSubmit={(e) => { e.preventDefault(); onSave(value.trim()); }}>
        <label className="field grow" style={{ marginTop: 0 }}>
          <span className="sr-only">City</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Use my location" />
        </label>
        <button className="primary slim" style={{ flex: "none", minWidth: 0, padding: "0 20px" }}>Save</button>
      </form>
    </section>
  );
}

function AccountSettings({ account }) {
  const router = useRouter();
  const cloud = account.mode === "cloud";
  const [name, setName] = useState((account.profile && account.profile.full_name) || "");
  const [phone, setPhone] = useState((account.profile && account.profile.phone) || "");
  const [note, setNote] = useState("");
  const [changingPw, setChangingPw] = useState(false);

  async function saveName(e) {
    e.preventDefault();
    let { error } = await supabase.from("profiles").update({ full_name: name.trim(), phone: phone.trim() }).eq("id", account.user.id);
    if (error && /phone/.test(error.message || "")) ({ error } = await supabase.from("profiles").update({ full_name: name.trim() }).eq("id", account.user.id)); // 030 not run yet
    setNote(error ? error.message : "Saved");
  }

  return (
    <section className="panel">
      <h2>Account</h2>
      {!cloud ? (
        <p className="muted small">This phone only mode: no account yet. Everything is saved on this device.</p>
      ) : (
        <>
          <form onSubmit={saveName}>
            <label className="field">
              <span>Your name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span>Email</span>
              <input value={account.user.email || ""} readOnly />
            </label>
            <label className="field">
              <span>Your mobile <em className="opt">for alerts when a client approves</em></span>
              <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="905-555-1234" autoComplete="tel" />
            </label>
            {note && <p className="muted small" style={{ marginTop: 10 }}>{note}</p>}
            <div className="btn-row">
              <button className="primary slim" disabled={!name.trim()}>Save</button>
              <button type="button" className="ghost" onClick={async () => { if (await signOutSafely()) router.replace("/login"); }}>
                <LogOut size={16} /> Sign out
              </button>
            </div>
          </form>

          <div className="pw-section">
            {!changingPw ? (
              <button className="ghost" onClick={() => { setChangingPw(true); setNote(""); }}>
                <KeyRound size={16} /> Change password
              </button>
            ) : (
              <>
                <h3>Change password</h3>
                <NewPasswordForm
                  submitLabel="Update password"
                  onDone={() => { setChangingPw(false); setNote("Password updated"); }}
                />
                <button className="link" onClick={() => setChangingPw(false)}>Cancel</button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

const LOC_TEXT = {
  off: { label: "Off", note: "You're not punched in, so nothing is shared." },
  paused: { label: "Paused", note: "You're on lunch. Sharing picks up again when you end lunch." },
  starting: { label: "Starting…", note: "Waiting for your phone to find your location." },
  sharing: { label: "On", note: "Your managers can see where you are on the live map." },
  denied: { label: "Blocked", note: "Location is turned off for Crewly in your phone or browser settings. You can still punch in; managers will see \"location off\"." },
  unsupported: { label: "Not available", note: "This browser can't share location." },
};

function LocationSettings() {
  const [loc, setLoc] = useState(getLocationState());
  useEffect(() => subscribeLocation(setLoc), []);
  const t = LOC_TEXT[loc.status] || LOC_TEXT.off;
  return (
    <section className="panel">
      <h2>Location sharing</h2>
      <p className="muted small">Only while you&rsquo;re punched in. It pauses for lunch and stops (and your position is deleted) when you punch out. Only your latest spot is kept, never a trail.</p>
      <div className="loc-status">
        <span className={`st-chip loc-${loc.status}`}>{t.label}</span>
        <span className="muted small">
          {t.note}
          {loc.status === "sharing" && loc.lastSent ? ` Last sent at ${new Date(loc.lastSent).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` : ""}
        </span>
      </div>
      <p className="muted small">Heads up: phones pause web apps in the background, so sharing only runs while Crewly is open on your screen.</p>
    </section>
  );
}

// Plan, services and tools. Services/tools: owner can change. Plan: set by us (billing comes later).
function PlanSettings({ account }) {
  const { access, setPreview, refreshAccount } = useShell();
  const company = account.company || {};
  const cloud = account.mode === "cloud";
  const isOwner = cloud && account.profile && account.profile.role === "owner";
  const [services, setServices] = useState(company.services || []);
  const [features, setFeatures] = useState(company.features && company.features.length ? company.features : FEATURE_SWITCHES.map((f) => f.key));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    setServices(company.services || []);
    if (company.features && company.features.length) setFeatures(company.features);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company.id, company.services, company.features]);

  async function saveCompany(patch, okMsg) {
    setBusy(true);
    const { error } = await supabase.from("companies").update(patch).eq("id", company.id);
    setBusy(false);
    setNote(error ? error.message : okMsg);
    setTimeout(() => setNote(""), 2500);
    if (!error) refreshAccount();
  }
  function toggleService(key) {
    const next = services.includes(key) ? services.filter((k) => k !== key) : [...services, key];
    if (next.length === 0) return;
    setServices(next);
    saveCompany({ services: next }, "Services saved");
  }
  function toggleFeature(key) {
    const next = features.includes(key) ? features.filter((k) => k !== key) : [...features, key];
    setFeatures(next);
    saveCompany({ features: next }, "Tools saved");
  }

  return (
    <section className="panel" id="plan">
      <h2>Plan &amp; services</h2>

      {access.devAccount && (
        <div className="dev-box">
          <div className="dev-box-head"><Code2 size={17} /> <b>Developer mode</b></div>
          <p className="muted small">You see every tool for every service. Preview what a customer on each plan sees (only on this device):</p>
          <div className="dev-seg">
            <button className={!access.previewing ? "on" : ""} onClick={() => setPreview("")}>Everything</button>
            {PLANS.map((p) => (
              <button key={p.key} className={access.previewing === p.key ? "on" : ""} onClick={() => setPreview(p.key)}>{p.label}</button>
            ))}
          </div>
        </div>
      )}

      <div className="plan-cards">
        {PLANS.map((p) => {
          const current = !access.dev && access.plan === p.key;
          return (
            <div key={p.key} className={`plan-card ${current ? "current" : ""}`}>
              <div className="plan-card-top">
                <b>{p.label}</b>
                {current && <span className="plan-now">Your plan</span>}
              </div>
              <p className="muted small">{p.blurb}</p>
              <ul>
                {p.perks.map((perk) => <li key={perk}><Check size={14} /> {perk}</li>)}
              </ul>
              {!current && !access.dev && (
                <button className="ghost slim" disabled><Sparkles size={14} /> Upgrades open soon</button>
              )}
            </div>
          );
        })}
      </div>

      <h3 className="plan-sub">Services you offer</h3>
      <p className="muted small">
        Decides which services show on pins and quotes, and service tools like sprinkler designs.
        {access.dev && " Developer mode shows them all anyway."}
      </p>
      <div className="svc-chips">
        {SERVICES.map((s) => {
          const on = services.includes(s.key);
          return (
            <button key={s.key} className={`svc-chip ${on ? "on" : ""}`} disabled={!isOwner || busy} onClick={() => toggleService(s.key)} aria-pressed={on}>
              {on && <Check size={14} />} {s.label}
            </button>
          );
        })}
      </div>

      <h3 className="plan-sub">Tools</h3>
      <div className="tool-list">
        {FEATURE_SWITCHES.map((f) => {
          const toolKey = f.key === "door_to_door" ? "map" : f.key === "invoicing" ? "invoices" : f.key;
          const locked = !access.dev && access.state(toolKey) === "locked";
          return (
            <label key={f.key} className="toggle-row big">
              <input type="checkbox" checked={features.includes(f.key)} disabled={!isOwner || busy} onChange={() => toggleFeature(f.key)} />
              {f.label}
              {locked && <span className="side-lock"><Lock size={11} /> {access.needs(toolKey).label}</span>}
            </label>
          );
        })}
      </div>
      {!isOwner && cloud && <p className="muted small">Only the owner can change services and tools.</p>}
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}

// Settings → Design Studio: your business phone, printed on the client's copy of their layout (owner / manager)
function BusinessPhone() {
  const { account, refreshAccount } = useShell();
  const company = (account && account.company) || {};
  const can = !!(account && account.mode === "cloud" && isManager(account));
  const [phone, setPhone] = useState(company.phone || "");
  const [note, setNote] = useState("");
  useEffect(() => { setPhone(company.phone || ""); }, [company.id, company.phone]);
  if (!account || account.mode !== "cloud") return null;
  async function save() {
    const v = phone.trim().slice(0, 30);
    if (v === (company.phone || "")) return;
    const { error } = await supabase.from("companies").update({ phone: v }).eq("id", company.id);
    setNote(error ? (/phone|schema cache|column/.test(error.message) ? "Run database update 063 first (Settings → Setup & updates)." : error.message) : "Phone saved");
    if (!error) refreshAccount && refreshAccount();
    setTimeout(() => setNote(""), 3000);
  }
  return (
    <div className="biz-phone">
      <label className="field">
        <span>Your business phone</span>
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} disabled={!can} placeholder="905-555-0123" data-act="biz-phone"
          onChange={(e) => setPhone(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} style={{ fontSize: 16 }} />
      </label>
      <p className="muted small">Printed on the client&rsquo;s copy of their sprinkler layout.{!can ? " Only the owner or a manager can change it." : ""}</p>
      {note && <p className={`auth-msg${/saved/.test(note) ? " ok" : ""}`}>{note}</p>}
    </div>
  );
}

function MyEquipmentHere() {
  const { account } = useShell();
  if (!account) return null;
  return <MyEquipment account={account} canEdit={account.mode !== "cloud" || isManager(account)} />;
}
