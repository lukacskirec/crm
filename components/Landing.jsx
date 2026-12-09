"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MapPin, FileSignature, CalendarDays, Receipt, MessageSquare, Droplets, TrendingUp, Navigation,
  Repeat, Trophy, ArrowRight, Check, Sparkles, Home, Leaf, Lightbulb, Snowflake, TreePine, Star,
} from "lucide-react";
import CrewlyLogo from "@/components/CrewlyLogo";
import { supabase } from "@/lib/supabase";
import { PLANS } from "@/lib/plans";

const FEATURES = [
  { icon: MapPin, title: "Door-to-door map", text: "Satellite map with a pin for every door. Mark not home, come back, sold, and see your whole street at a glance.", hue: 160 },
  { icon: FileSignature, title: "Quotes they sign online", text: "Send a quote by text. Your client opens it, picks add-ons and signs with their finger. You get confetti.", hue: 215 },
  { icon: CalendarDays, title: "Schedule & calendar", text: "Drag jobs around, plan rain days, reschedule in two taps and build the best route for the day.", hue: 260 },
  { icon: Receipt, title: "Invoices", text: "Turn a finished job into an invoice in one tap and see who still owes you.", hue: 35 },
  { icon: MessageSquare, title: "Two-way texting", text: "Text clients from the app, with quick replies and every message saved on their file.", hue: 190 },
  { icon: Droplets, title: "Sprinkler designs", text: "Draw a layout on a photo or satellite view, get the parts list and drop it into a quote.", hue: 200 },
  { icon: TrendingUp, title: "Expenses & profit", text: "Track costs, mileage and HST so you know which jobs actually make you money.", hue: 140 },
  { icon: Navigation, title: "Live crew map", text: "See where every crew is right now, without calling around.", hue: 330 },
  { icon: Repeat, title: "Maintenance plans", text: "Monthly, seasonal or yearly visits that book themselves and draft the invoice.", hue: 280 },
  { icon: Trophy, title: "Crew goals", text: "Set monthly goals with bonuses and watch the team chase them.", hue: 45 },
];

const SERVICES = [
  { icon: Sparkles, label: "Window cleaning" },
  { icon: Home, label: "Gutter cleaning" },
  { icon: Droplets, label: "Pressure washing" },
  { icon: Leaf, label: "Lawn care" },
  { icon: TreePine, label: "Landscaping" },
  { icon: Lightbulb, label: "Holiday lighting" },
  { icon: Snowflake, label: "Snow removal" },
];

const STEPS = [
  { n: "1", title: "Knock", text: "Drop pins as you go door to door. Sold? It becomes a client and a job on its own." },
  { n: "2", title: "Quote", text: "Text a quote that looks like a pro sent it. They sign it from the couch." },
  { n: "3", title: "Do the work", text: "It lands on the schedule, the crew gets it, and photos and checklists stay with the job." },
  { n: "4", title: "Get paid", text: "Invoice in one tap. See your profit for the week on the dashboard." },
];

// Fades things in as they scroll into view.
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll(".lp [data-reveal]");
    if (!("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), io.unobserve(e.target))),
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function PhoneMock() {
  return (
    <div className="lp-phone" aria-hidden="true">
      <div className="lp-phone-notch" />
      <div className="lp-phone-map">
        <div className="lp-street s1" />
        <div className="lp-street s2" />
        <div className="lp-street s3" />
        {[
          [22, 30, "sold"], [48, 22, "nh"], [70, 34, "back"], [30, 58, "sold"], [62, 62, "nh"],
          [80, 70, "sold"], [18, 80, "back"], [50, 84, "nh"],
        ].map(([x, y, s], i) => (
          <span key={i} className={`lp-pin ${s}`} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${0.6 + i * 0.12}s` }} />
        ))}
        <div className="lp-pulse" style={{ left: "48%", top: "46%" }} />
      </div>
      <div className="lp-quote">
        <div className="lp-quote-top">
          <b>Window cleaning</b>
          <span className="lp-signed"><Check size={12} /> Signed</span>
        </div>
        <div className="lp-quote-row"><span>Exterior, 24 windows</span><span>$240</span></div>
        <div className="lp-quote-row add"><span>+ Screen wash</span><span>$40</span></div>
        <div className="lp-quote-total"><span>Total</span><b>$316.40</b></div>
      </div>
      <div className="lp-toast"><Star size={13} /> New client booked</div>
    </div>
  );
}

export default function Landing() {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const heroRef = useRef(null);
  useReveal();

  // Signed in already? Straight to the app (add ?preview to look at this page while signed in).
  useEffect(() => {
    if (!supabase || new URLSearchParams(window.location.search).has("preview")) return;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) router.replace("/dashboard");
    });
  }, [router]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Orbs drift with the pointer a little.
  function onMove(e) {
    const el = heroRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${((e.clientX - r.left) / r.width - 0.5) * 30}px`);
    el.style.setProperty("--my", `${((e.clientY - r.top) / r.height - 0.5) * 30}px`);
  }

  return (
    <div className="lp">
      <header className={`lp-nav ${scrolled ? "solid" : ""}`}>
        <Link href="/" className="lp-brand"><CrewlyLogo size={32} /> <b>Crewly</b></Link>
        <nav>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <Link href="/login" className="lp-signin">Sign in</Link>
          <Link href="/login?mode=signup" className="lp-cta sm">Start free</Link>
        </nav>
      </header>

      <section className="lp-hero" ref={heroRef} onPointerMove={onMove}>
        <div className="lp-orb o1" />
        <div className="lp-orb o2" />
        <div className="lp-orb o3" />
        <div className="lp-grid" />
        <div className="lp-hero-inner">
          <div className="lp-hero-text">
            <span className="lp-kicker"><Sparkles size={14} /> Built by guys who knock doors</span>
            <h1>
              Run your whole <span className="lp-grad">home service business</span> from your phone.
            </h1>
            <p className="lp-lead">
              Door-to-door map, quotes clients sign online, scheduling, invoices, texting and profit, all in one app built for crews.
            </p>
            <div className="lp-hero-ctas">
              <Link href="/login?mode=signup" className="lp-cta">Start free <ArrowRight size={18} /></Link>
              <a href="#features" className="lp-ghost">See what&rsquo;s inside</a>
            </div>
            <p className="lp-fine">Free during early access. No card needed.</p>
          </div>
          <PhoneMock />
        </div>
      </section>

      <section className="lp-services" data-reveal>
        <p>Made for</p>
        <div className="lp-marquee">
          <div className="lp-marquee-track">
            {[...SERVICES, ...SERVICES].map((s, i) => {
              const Icon = s.icon;
              return <span key={i} className="lp-svc"><Icon size={16} /> {s.label}</span>;
            })}
          </div>
        </div>
      </section>

      <section className="lp-section" id="features">
        <div className="lp-head" data-reveal>
          <h2>One app instead of three.</h2>
          <p>Stop paying for a CRM, a scheduling app and a canvassing app that don&rsquo;t talk to each other. In Crewly, every door, quote, job and invoice is linked.</p>
        </div>
        <div className="lp-features">
          {FEATURES.map((f, i) => {
            const Icon = f.icon;
            return (
              <article key={f.title} className="lp-feature" data-reveal style={{ "--h": f.hue, transitionDelay: `${(i % 3) * 70}ms` }}>
                <div className="lp-ficon"><Icon size={22} /></div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-head" data-reveal>
          <h2>From the door to paid.</h2>
          <p>Everything flows into the next step on its own.</p>
        </div>
        <ol className="lp-steps">
          {STEPS.map((s, i) => (
            <li key={s.n} data-reveal style={{ transitionDelay: `${i * 90}ms` }}>
              <span className="lp-step-n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="lp-section" id="pricing">
        <div className="lp-head" data-reveal>
          <h2>Pick your size.</h2>
          <p>Every plan is free while we&rsquo;re in early access. Choose your services and you only see the tools for your trade.</p>
        </div>
        <div className="lp-plans">
          {PLANS.map((p, i) => (
            <div key={p.key} className={`lp-plan ${p.key === "pro" ? "hot" : ""}`} data-reveal style={{ transitionDelay: `${i * 90}ms` }}>
              {p.key === "pro" && <span className="lp-hot">Most popular</span>}
              <h3>{p.label}</h3>
              <p className="lp-plan-blurb">{p.blurb}</p>
              <div className="lp-price"><b>Free</b> <span>early access</span></div>
              <ul>
                {p.perks.map((perk) => <li key={perk}><Check size={15} /> {perk}</li>)}
              </ul>
              <Link href="/login?mode=signup" className={p.key === "pro" ? "lp-cta block" : "lp-ghost block"}>Start free</Link>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-final" data-reveal>
        <div className="lp-orb o2" />
        <h2>Your next door could be your next client.</h2>
        <p>Set up your business in under a minute.</p>
        <Link href="/login?mode=signup" className="lp-cta big">Start free <ArrowRight size={20} /></Link>
      </section>

      <footer className="lp-foot">
        <span><CrewlyLogo size={22} /> Crewly</span>
        <span><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · &copy; {new Date().getFullYear()} Crewly</span>
      </footer>
    </div>
  );
}
