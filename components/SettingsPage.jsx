"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, GripVertical, Pin, PinOff, Loader2, LogOut, CloudSun, KeyRound, Code2, Lock, Sparkles } from "lucide-react";
import { PLANS, FEATURE_SWITCHES } from "@/lib/plans";
import { SERVICES } from "@/lib/services";
import { supabase } from "@/lib/supabase";
import { PAGES, THEMES, MAX_TABS } from "@/lib/settings";
import { useShell, useAccount, PAGE_ICONS } from "@/components/AppShell";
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
import PaymentSettings from "@/components/PaymentSettings";
import SetupStatus from "@/components/SetupStatus";
import ChecklistSettings from "@/components/ChecklistSettings";
import CalendarSettings from "@/components/CalendarSettings";
import SalesSettings from "@/components/SalesSettings";
import TemplateSettings from "@/components/TemplateSettings";
import { setupMsg } from "@/lib/dbUpdates";

export default function SettingsPage() {
  const account = useAccount();
  const { settings, updateSettings } = useShell();
  const [msg, setMsg] = useState("");

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;

  async function save(patch, okMsg) {
    const res = await updateSettings(patch);
    setMsg(res.ok ? okMsg : setupMsg("005"));
    setTimeout(() => setMsg(""), 3000);
  }

  return (
    <div className="page">
      <header className="page-top"><h1>Settings</h1></header>
      {msg && <p className="auth-msg">{msg}</p>}

      <SetupStatus account={account} />
      <PlanSettings account={account} />

      <section className="panel">
        <h2>Theme</h2>
        <p className="muted small">The scene behind the whole app, and the accent colour for buttons.</p>
        <div className="theme-cards">
          {THEMES.map((t) => (
            <button
              key={t.key}
              className={`theme-card ${settings.theme === t.key ? "on" : ""}`}
              onClick={() => save({ theme: t.key }, `${t.label} theme on`)}
              aria-pressed={settings.theme === t.key}
            >
              <div className={`theme-thumb thumb-${t.key}`}><ThemeScene theme={t.key} small /></div>
              <div className="theme-name">
                <b>{t.label}</b>
                {settings.theme === t.key && <Check size={18} />}
              </div>
              <span className="muted small">{t.hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Celebrations</h2>
        <p className="muted small">When a client approves a quote, everyone with Crewly open gets confetti and a party horn.</p>
        <label className="toggle-row big">
          <input
            type="checkbox"
            checked={settings.celebrationSounds !== false}
            onChange={(e) => save({ celebrationSounds: e.target.checked }, e.target.checked ? "Celebration sounds on" : "Celebration sounds off")}
          />
          Celebration sounds
        </label>
        <button className="ghost" style={{ marginTop: 10 }} onClick={() => celebrate({ sound: settings.celebrationSounds !== false })}>
          🎉 Try it
        </button>
      </section>

      <BottomBarSettings tabs={settings.bottomTabs} onSave={(bottomTabs) => save({ bottomTabs }, "Bottom bar saved")} />

      <WeatherSettings city={settings.weatherCity} onSave={(weatherCity) => save({ weatherCity }, weatherCity ? `Weather set to ${weatherCity}` : "Weather will use your location")} />

      <QuoteSettings account={account} />

      <QuoteLookSettings account={account} />

      <GallerySettings account={account} />

      <ContractSettings account={account} />
      <PaymentSettings account={account} />
      <FinanceSettings account={account} />
      <CalendarSettings account={account} />
      <SalesSettings account={account} />
      <ChecklistSettings account={account} />

      <TagSettings account={account} />

      <TemplateSettings account={account} />

      <AccountSettings account={account} />

      {account.mode === "cloud" && <LocationSettings />}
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
              <button type="button" className="ghost" onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}>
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
