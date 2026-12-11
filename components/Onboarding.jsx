"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles, Home, Droplets, TreePine, Leaf, Lightbulb, Snowflake, Plus,
  FileText, CalendarDays, Receipt, Repeat, MapPin, Users, User, ArrowLeft, Check, Loader2,
  ArrowRight, Building2, UsersRound,
} from "lucide-react";
import AuthScene from "@/components/AuthScene";
import AuthField from "@/components/AuthField";
import { fireConfetti } from "@/lib/confetti";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import { markNewAccount } from "@/lib/tours";
import CrewlyLogo from "@/components/CrewlyLogo";

const SERVICES = [
  { key: "window_cleaning", label: "Window cleaning", icon: Sparkles },
  { key: "gutter_cleaning", label: "Gutter cleaning", icon: Home },
  { key: "pressure_washing", label: "Pressure washing", icon: Droplets },
  { key: "landscaping", label: "Landscaping", icon: TreePine },
  { key: "lawn_mowing", label: "Lawn mowing", icon: Leaf },
  { key: "holiday_lighting", label: "Holiday lighting", icon: Lightbulb },
  { key: "snow_removal", label: "Snow removal", icon: Snowflake },
  { key: "other", label: "Other", icon: Plus },
];
const TEAM = [
  { key: "solo", label: "Just me", hint: "Solo operator", icon: User },
  { key: "small", label: "2–5 people", hint: "A small crew", icon: Users },
  { key: "large", label: "6+ people", hint: "Multiple crews", icon: UsersRound },
];
const TITLES = [
  ["Let\u2019s build your", "Crewly"],
  ["What do you", "offer?"],
  ["How big is your", "crew?"],
  ["What should we", "turn on?"],
];
const FEATURES = [
  { key: "door_to_door", label: "Door-to-door map", icon: MapPin },
  { key: "quotes", label: "Quotes", icon: FileText },
  { key: "scheduling", label: "Scheduling", icon: CalendarDays },
  { key: "invoicing", label: "Invoicing", icon: Receipt },
  { key: "recurring", label: "Recurring jobs", icon: Repeat },
  { key: "client_portal", label: "Client portal", icon: Users },
];
const STEPS = 4;

export default function Onboarding() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [user, setUser] = useState(null);
  const [business, setBusiness] = useState("");
  const [fullName, setFullName] = useState("");
  const [services, setServices] = useState([]);
  const [team, setTeam] = useState("");
  const [features, setFeatures] = useState(["door_to_door", "quotes", "scheduling", "invoicing"]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [built, setBuilt] = useState(-1); // -1 = not finished; 0..n = build steps ticked

  useEffect(() => {
    if (!hasSupabase) {
      router.replace("/dashboard");
      return;
    }
    getAccount().then((acc) => {
      if (!acc.user) return router.replace("/login");
      if (acc.company) return router.replace("/dashboard");
      setUser(acc.user);
      setFullName((acc.user.user_metadata && acc.user.user_metadata.full_name) || "");
    });
  }, [router]);

  const toggle = (list, setList, key) =>
    setList(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

  const canNext = [
    business.trim().length > 1 && fullName.trim().length > 0,
    services.length > 0,
    Boolean(team),
    features.length > 0,
  ][step];

  function go(n) {
    setDir(n > step ? 1 : -1);
    setStep(n);
  }

  async function finish() {
    setBusy(true);
    setErr("");
    const { error } = await supabase.rpc("create_company", {
      p_name: business.trim(),
      p_services: services,
      p_team_size: team,
      p_features: features,
      p_full_name: fullName.trim(),
    });
    if (error) {
      setErr(error.message);
      setBusy(false);
      return;
    }
    // Celebrate: tick through what we just set up, then go to the dashboard.
    setBuilt(0);
    [1, 2, 3, 4].forEach((n, i) => setTimeout(() => setBuilt(n), 450 * (i + 1)));
    setTimeout(() => fireConfetti({ count: 180 }), 1900);
    markNewAccount(); // offer the guided tour on the dashboard
    setTimeout(() => router.replace("/dashboard"), 3400);
  }

  if (!user) return <div className="auth2"><AuthScene /><Loader2 className="spin center-spin" /></div>;

  const name = business.trim() || "Your business";
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  if (built >= 0) {
    const steps = [
      `Creating ${name}`,
      `Setting up ${services.length} service${services.length === 1 ? "" : "s"}`,
      features.includes("door_to_door") ? "Dropping you on the door-to-door map" : "Turning on your tools",
      "Building your dashboard",
    ];
    return (
      <div className="auth2">
        <AuthScene />
        <div className="obuild">
          <div className="obiz-icon big pop">{initials}</div>
          <h1>{built >= 4 ? `Welcome to Crewly, ${fullName.trim().split(" ")[0] || "boss"}!` : "Setting things up\u2026"}</h1>
          <ul>
            {steps.map((t, i) => (
              <li key={t} className={built > i ? "done" : built === i ? "now" : ""}>
                <span className="obuild-dot">{built > i ? <Check size={14} /> : <Loader2 size={14} className="spin" />}</span>
                {t}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  const [t1, t2] = TITLES[step];

  return (
    <div className="auth2">
      <AuthScene />
      <div className="onb2">
        <div className="onb2-top">
          {step > 0 ? (
            <button className="icon-plain" onClick={() => go(step - 1)} aria-label="Back"><ArrowLeft size={22} /></button>
          ) : <CrewlyLogo size={36} className="auth-logo" />}
          <div className="odots">
            {Array.from({ length: STEPS }).map((_, i) => (
              <span key={i} className={i < step ? "done" : i === step ? "now" : ""} />
            ))}
          </div>
          <span className="muted small">{step + 1} of {STEPS}</span>
        </div>

        <div key={step} className={`onb2-step ${dir > 0 ? "in-right" : "in-left"}`}>
          <h1 className="otitle">
            <span>{t1}</span> <em>{t2}</em>
          </h1>

          {step === 0 && (
            <>
              <p className="muted">Takes about 30 seconds. You can change all of this later.</p>
              <div className="obiz">
                <div className="obiz-icon" key={initials}>{initials || <Building2 size={22} />}</div>
                <div>
                  <b>{name}</b>
                  <span className="muted small">{fullName.trim() ? `Owner: ${fullName.trim()}` : "Your crew\u2019s new home"}</span>
                </div>
              </div>
              <AuthField icon={Building2} label="Business name" value={business} onChange={setBusiness} autoFocus />
              <AuthField icon={User} label="Your name" value={fullName} onChange={setFullName} />
              <button className="link" onClick={() => router.push("/join")}>Joining someone else&rsquo;s team? Use an invite code</button>
            </>
          )}

          {step === 1 && (
            <>
              <p className="muted">Pick everything you do. We&rsquo;ll set up job types and pricing for each.</p>
              <div className="ocards">
                {SERVICES.map(({ key, label, icon: Icon }, i) => {
                  const on = services.includes(key);
                  return (
                    <button key={key} style={{ animationDelay: `${i * 45}ms` }} className={`ocard ${on ? "on" : ""}`} onClick={() => toggle(services, setServices, key)}>
                      <span className="ocard-icon" key={on ? "on" : "off"}><Icon size={24} /></span>
                      <span>{label}</span>
                      <span className="ocheck"><Check size={14} /></span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="muted">You can invite teammates anytime.</p>
              <div className="ocards one">
                {TEAM.map(({ key, label, hint, icon: Icon }, i) => {
                  const on = team === key;
                  return (
                    <button key={key} style={{ animationDelay: `${i * 70}ms` }} className={`ocard row ${on ? "on" : ""}`} onClick={() => setTeam(key)}>
                      <span className="ocard-icon" key={on ? "on" : "off"}><Icon size={24} /></span>
                      <span className="grow"><b>{label}</b><span className="muted small">{hint}</span></span>
                      <span className="ocheck"><Check size={14} /></span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <p className="muted">Flip things on or off anytime in Settings.</p>
              <div className="otoggles">
                {FEATURES.map(({ key, label, icon: Icon }, i) => {
                  const on = features.includes(key);
                  return (
                    <button key={key} style={{ animationDelay: `${i * 50}ms` }} className={`otoggle ${on ? "on" : ""}`} onClick={() => toggle(features, setFeatures, key)} role="switch" aria-checked={on}>
                      <span className="ocard-icon small"><Icon size={19} /></span>
                      <span className="grow">{label}</span>
                      <span className="oswitch"><span /></span>
                    </button>
                  );
                })}
              </div>
              {err && <p className="auth-msg">{err}</p>}
            </>
          )}
        </div>

        <div className="onb2-bottom">
          <button
            className="abtn"
            disabled={!canNext || busy}
            onClick={() => (step < STEPS - 1 ? go(step + 1) : finish())}
          >
            {busy ? <Loader2 size={20} className="spin" /> : (
              <>
                {step < STEPS - 1 ? "Continue" : "Launch my Crewly"}
                <ArrowRight size={19} className="abtn-arrow" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
