"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles, Home, Droplets, TreePine, Leaf, Lightbulb, Snowflake, Plus,
  FileText, CalendarDays, Receipt, Repeat, MapPin, Users, User, ArrowLeft, Check, Loader2,
} from "lucide-react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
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
  { key: "solo", label: "Just me", icon: User },
  { key: "small", label: "2–5 people", icon: Users },
  { key: "large", label: "6+ people", icon: Users },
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
    router.replace("/dashboard");
  }

  if (!user) return <div className="auth"><Loader2 className="spin" /></div>;

  return (
    <div className="onb">
      <div className="onb-top">
        {step > 0 ? (
          <button className="icon-plain" onClick={() => go(step - 1)} aria-label="Back"><ArrowLeft size={22} /></button>
        ) : <span style={{ width: 44 }} />}
        <div className="progress"><div style={{ width: `${((step + 1) / STEPS) * 100}%` }} /></div>
        <span className="muted small">{step + 1}/{STEPS}</span>
      </div>

      <div key={step} className={`onb-step ${dir > 0 ? "in-right" : "in-left"}`}>
        {step === 0 && (
          <>
            <CrewlyLogo size={48} className="auth-logo onb-logo" />
            <h1>Let&rsquo;s set up your business on Crewly</h1>
            <p className="muted">This takes about 30 seconds.</p>
            <label className="field">
              <span>Business name</span>
              <input value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="Wazey Window Cleaning" autoFocus />
            </label>
            <label className="field">
              <span>Your name</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Lucas" />
            </label>
            <button className="link" onClick={() => router.push("/join")}>Joining someone else&rsquo;s team? Use an invite code</button>
          </>
        )}

        {step === 1 && (
          <>
            <h1>What services do you offer?</h1>
            <p className="muted">Pick all that apply. We&rsquo;ll set up job types for you.</p>
            <div className="cards">
              {SERVICES.map(({ key, label, icon: Icon }) => (
                <button key={key} className={`card ${services.includes(key) ? "on" : ""}`} onClick={() => toggle(services, setServices, key)}>
                  {services.includes(key) && <Check size={16} className="tick" />}
                  <Icon size={28} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1>How big is your team?</h1>
            <p className="muted">You can add teammates later.</p>
            <div className="cards one">
              {TEAM.map(({ key, label, icon: Icon }) => (
                <button key={key} className={`card row ${team === key ? "on" : ""}`} onClick={() => setTeam(key)}>
                  <Icon size={24} /> <span>{label}</span>
                  {team === key && <Check size={18} className="tick" />}
                </button>
              ))}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h1>What do you want turned on?</h1>
            <p className="muted">Turn things on or off anytime.</p>
            <div className="cards">
              {FEATURES.map(({ key, label, icon: Icon }) => (
                <button key={key} className={`card ${features.includes(key) ? "on" : ""}`} onClick={() => toggle(features, setFeatures, key)}>
                  {features.includes(key) && <Check size={16} className="tick" />}
                  <Icon size={28} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            {err && <p className="auth-msg">{err}</p>}
          </>
        )}
      </div>

      <div className="onb-bottom">
        <button
          className="primary"
          disabled={!canNext || busy}
          onClick={() => (step < STEPS - 1 ? go(step + 1) : finish())}
        >
          {busy ? <Loader2 size={20} className="spin" /> : step < STEPS - 1 ? "Continue" : "Finish setup"}
        </button>
      </div>
    </div>
  );
}
