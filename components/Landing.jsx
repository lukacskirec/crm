"use client";

// The public landing page at "/". A scroll story: one phone, eight chapters (door to paid), then everything else.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MapPin, FileSignature, Receipt, MessageSquare, Droplets, Navigation, Repeat, Trophy,
  ArrowRight, Check, Sparkles, Home, Leaf, Lightbulb, Snowflake, TreePine, Flame, Users, CloudRain, Clock,
  WifiOff, Bell, QrCode, IdCard, Gift, Star, PhoneMissed, Inbox, Wallet, Calculator, Globe, FileUp, Lock,
  Smartphone, Layers, Target, ListChecks, Zap, Wand2, HandCoins, Sun,
} from "lucide-react";
import CrewlyLogo from "@/components/CrewlyLogo";
import { supabase } from "@/lib/supabase";
import { PLANS } from "@/lib/plans";
import {
  Phone, Count, HeroScreen, ScrMap, ScrQuote, ScrSchedule, ScrRoute, ScrRain, ScrJob, ScrPaid, ScrGrow, MiniInbox, MiniBooking,
} from "@/components/landing/Screens";
import "./landing/landing.css";

const TRADES = ["window cleaners", "landscapers", "lawn care crews", "gutter pros", "pressure washers", "light installers", "snow crews"];

const CHAPTERS = [
  { key: "knock", n: "01", label: "Knock", title: "Every door, on one map.", text: "Drop a pin at every house: not home, come back, sold. The heat map shows which streets say yes, so you knock smarter tomorrow.", tags: ["Heat map", "Territories", "Hit the neighbours", "Door stats"], Screen: ScrMap, hue: 152 },
  { key: "sign", n: "02", label: "Sign", title: "Quote it. Sign it. On the porch.", text: "Build a pro quote in seconds. They pick add-ons, sign with a finger, and it’s a client before you leave the step.", tags: ["Add-ons", "Deposits", "Contracts", "Instant pricing"], Screen: ScrQuote, hue: 217 },
  { key: "schedule", n: "03", label: "Schedule", title: "Sold turns into scheduled. On its own.", text: "The job drops onto the calendar, the crew sees it, and the client gets a confirmation text without you lifting a finger.", tags: ["Drag & drop", "Auto reminders", "Online booking", "Maintenance plans"], Screen: ScrSchedule, hue: 262 },
  { key: "route", n: "04", label: "Route", title: "The shortest day, every day.", text: "One tap puts today’s stops in the best order and opens it in Maps. Less driving, more doors.", tags: ["Best route", "Live crew map", "Today view"], Screen: ScrRoute, hue: 190 },
  { key: "rain", n: "05", label: "Rain", title: "Rain day? One button.", text: "Push the whole day back, bump everything after it, and text every client. Changed your mind? Undo.", tags: ["Rain delay", "Auto texts", "One-tap undo"], Screen: ScrRain, hue: 205 },
  { key: "work", n: "06", label: "Work", title: "Proof on every job.", text: "Before and after photos, checklists and the time clock, even with zero bars in a basement.", tags: ["Photos", "Checklists", "Time clock", "Offline mode"], Screen: ScrJob, hue: 175 },
  { key: "paid", n: "07", label: "Get paid", title: "Invoice in one tap. Watch it land.", text: "Finished job to invoice in a tap. Get paid by e-transfer and see the real profit on every single job.", tags: ["E-transfer", "QuickBooks", "Expenses", "Profit per job"], Screen: ScrPaid, hue: 142 },
  { key: "grow", n: "08", label: "Grow", title: "Then do it again. Bigger.", text: "Review requests, referral rewards, a leaderboard for your reps, and a buzz on your phone every time money comes in.", tags: ["Reviews", "Referrals", "Leaderboard", "Push alerts"], Screen: ScrGrow, hue: 45 },
];

const TILES = [
  { icon: Wand2, t: "AI sprinkler designs", d: "Draw on the satellite view, get a photo-real render and the parts list.", big: "design", hue: 200 },
  { icon: Inbox, t: "Texting inbox + AI", d: "Every text in one place. AI writes the reply, you hit send.", big: "inbox", hue: 262 },
  { icon: Globe, t: "Online booking", d: "Clients get an instant price and pick a time. No double bookings.", big: "book", hue: 152 },
  { icon: Lightbulb, t: "Holiday lights", d: "Measure, quote, install, take down. The whole season.", big: "lights", hue: 40 },
  { icon: Flame, t: "Heat map", d: "See where your neighbourhood says yes.", hue: 14 },
  { icon: Target, t: "Territories", d: "Draw turf for each rep.", hue: 330 },
  { icon: Users, t: "Hit the neighbours", d: "Sold one? Knock the five beside it.", hue: 190 },
  { icon: Trophy, t: "Leaderboard", d: "Podium, close rate, best hour to knock.", hue: 45 },
  { icon: FileSignature, t: "E-sign quotes", d: "Add-ons, deposits and contracts.", hue: 217 },
  { icon: Layers, t: "Lead pipeline", d: "Drag leads from new to won.", hue: 280 },
  { icon: PhoneMissed, t: "Missed-call text back", d: "Miss a call, they get a text right away.", hue: 0 },
  { icon: Repeat, t: "Follow-ups", d: "Chases quotes and unpaid invoices on its own.", hue: 230 },
  { icon: Repeat, t: "Maintenance plans", d: "Visits that book themselves.", hue: 290 },
  { icon: Navigation, t: "Live crew map", d: "See every truck right now.", hue: 330 },
  { icon: Clock, t: "Time clock & payroll", d: "Punch in, timesheets, pay.", hue: 60 },
  { icon: MessageSquare, t: "Team chat", d: "Talk to the crew in the app.", hue: 205 },
  { icon: ListChecks, t: "Job checklists", d: "Nothing gets missed.", hue: 160 },
  { icon: WifiOff, t: "Works offline", d: "Saves now, syncs later.", hue: 220 },
  { icon: Wallet, t: "Expenses & mileage", d: "Snap receipts, log km, HST.", hue: 120 },
  { icon: Calculator, t: "Profit per job", d: "Know what actually made money.", hue: 142 },
  { icon: Receipt, t: "QuickBooks sync", d: "Your accountant will love you.", hue: 100 },
  { icon: Star, t: "Review requests", d: "5 stars on autopilot.", hue: 48 },
  { icon: Gift, t: "Referrals & client portal", d: "Clients refer friends and earn credit.", hue: 340 },
  { icon: QrCode, t: "QR codes & flyers", d: "Door hangers and yard signs in a click.", hue: 260 },
  { icon: IdCard, t: "Digital business card", d: "Text your card after every door.", hue: 200 },
  { icon: Bell, t: "Push notifications", d: "Buzz when money comes in.", hue: 25 },
  { icon: Trophy, t: "Crew goals & bonuses", d: "Give them something to chase.", hue: 52 },
  { icon: FileUp, t: "Import in a minute", d: "Bring clients from a spreadsheet.", hue: 180 },
  { icon: Smartphone, t: "Installs like an app", d: "Right on the home screen.", hue: 240 },
  { icon: Lock, t: "Face ID lock", d: "Your numbers stay yours.", hue: 210 },
];

const PILE = ["CRM", "Canvassing app", "Scheduler", "Texting app", "Invoicing", "Profit spreadsheet", "Time clock", "Review tool"];

const TRADE_ICONS = [
  { icon: Sparkles, label: "Window cleaning" }, { icon: Home, label: "Gutter cleaning" }, { icon: Droplets, label: "Pressure washing" },
  { icon: Leaf, label: "Lawn care" }, { icon: TreePine, label: "Landscaping" }, { icon: Lightbulb, label: "Holiday lighting" },
  { icon: Snowflake, label: "Snow removal" }, { icon: Sun, label: "Solar panel cleaning" }, { icon: Droplets, label: "Sprinklers" },
];

const reduced = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- hooks ----------
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll(".cx [data-r]");
    if (!("IntersectionObserver" in window)) { els.forEach((el) => el.classList.add("in")); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }), { threshold: 0.18, rootMargin: "0px 0px -6% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function useInView(ref, threshold = 0.3) {
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) { setV(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setV(true); io.disconnect(); } }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return v;
}

// ---------- hero background: a field of doors lighting up ----------
function DoorField() {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    let w = 0, h = 0, dpr = 1, dots = [], raf = 0, running = true, mx = -999, my = -999;
    const COLORS = ["34,197,94", "245,158,11", "59,130,246", "239,68,68"];
    const gap = 34;
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dots = [];
      for (let y = gap / 2; y < h; y += gap) for (let x = gap / 2; x < w; x += gap) dots.push({ x, y, life: 0, c: 0 });
    }
    function frame(t) {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);
      if (Math.random() < 0.22 && dots.length) {
        const d = dots[(Math.random() * dots.length) | 0];
        d.life = 1; d.c = Math.random() < 0.45 ? 0 : (Math.random() * 4) | 0;
      }
      for (const d of dots) {
        const dx = d.x - mx, dy = d.y - my, near = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 160);
        if (d.life > 0) {
          const col = COLORS[d.c];
          const r = 3 + (1 - d.life) * 22;
          ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, 6.283);
          ctx.strokeStyle = `rgba(${col},${d.life * 0.35})`; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.beginPath(); ctx.arc(d.x, d.y, 2.4, 0, 6.283);
          ctx.fillStyle = `rgba(${col},${0.25 + d.life * 0.75})`; ctx.fill();
          d.life -= 0.006;
        } else {
          ctx.beginPath(); ctx.arc(d.x, d.y, 1.1 + near * 1.6, 0, 6.283);
          ctx.fillStyle = `rgba(148,163,184,${0.13 + near * 0.55})`; ctx.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    }
    size();
    const onMove = (e) => { const r = cv.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; };
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", onMove, { passive: true });
    if (reduced()) { running = false; frame(0); }
    const io = new IntersectionObserver(([e]) => {
      const vis = e.isIntersecting && !reduced();
      if (vis && !running) { running = true; raf = requestAnimationFrame(frame); }
      if (!vis) { running = false; cancelAnimationFrame(raf); }
    });
    io.observe(cv);
    raf = requestAnimationFrame(frame);
    return () => { running = false; cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener("resize", size); window.removeEventListener("pointermove", onMove); };
  }, []);
  return <canvas ref={ref} className="cx-field" aria-hidden="true" />;
}

function TradeRotator() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % TRADES.length), 2200);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="cx-rot">
      {TRADES.map((t, k) => <span key={t} className={k === i ? "on" : k === (i + TRADES.length - 1) % TRADES.length ? "out" : ""}>{t}</span>)}
      <span className="cx-rot-size">{TRADES[i]}</span>
    </span>
  );
}

function Magnetic({ children, className, href }) {
  const ref = useRef(null);
  function move(e) {
    const el = ref.current; if (!el || reduced()) return;
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.25}px)`;
  }
  const leave = () => { if (ref.current) ref.current.style.transform = ""; };
  return <Link ref={ref} href={href} className={className} onPointerMove={move} onPointerLeave={leave}>{children}</Link>;
}

const FLOATERS = [
  { icon: FileSignature, b: "Quote signed", s: "$316.40 · Sarah M.", c: "blue", pos: "f1" },
  { icon: MapPin, b: "Sold!", s: "42 Maple St", c: "green", pos: "f2" },
  { icon: CloudRain, b: "Rain day moved", s: "6 clients texted", c: "sky", pos: "f3" },
  { icon: HandCoins, b: "Paid", s: "Invoice #1043", c: "green", pos: "f4" },
  { icon: Star, b: "New 5-star review", s: "Google", c: "amber", pos: "f5" },
];

function Hero() {
  const ref = useRef(null);
  const tilt = useRef(null);
  function move(e) {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--sx", `${x * 100}%`); el.style.setProperty("--sy", `${y * 100}%`);
    if (tilt.current && !reduced()) tilt.current.style.transform = `rotateY(${(x - 0.5) * 22}deg) rotateX(${(0.5 - y) * 14}deg)`;
  }
  const words = "Run your whole crew from one app.".split(" ");
  return (
    <section className="cx-hero" ref={ref} onPointerMove={move}>
      <DoorField />
      <div className="cx-aurora"><i /><i /><i /></div>
      <div className="cx-spot" />
      <div className="cx-hero-in">
        <div className="cx-hero-copy">
          <span className="cx-kicker"><span className="dot" /> Built by guys who knock doors</span>
          <h1>
            {words.map((w, i) => <span key={i} className="cx-w" style={{ "--d": `${0.08 * i}s` }}>{w === "crew" ? <span className="grad">{w}</span> : w}&nbsp;</span>)}
          </h1>
          <p className="cx-for">For <TradeRotator /></p>
          <p className="cx-lead">Door knocking, quotes they sign on the spot, scheduling, routes, invoices, texting and profit. One app, everything linked, built for crews.</p>
          <div className="cx-ctas">
            <Magnetic href="/login?mode=signup" className="cx-btn">Start free <ArrowRight size={18} /></Magnetic>
            <a href="#story" className="cx-btn ghost">Watch it work</a>
          </div>
          <p className="cx-fine"><Check size={14} /> Free during early access <Check size={14} /> No card needed <Check size={14} /> Set up in 60 seconds</p>
        </div>
        <div className="cx-hero-phone">
          <div className="cx-tilt" ref={tilt}>
            <Phone className="hero"><HeroScreen /></Phone>
            {FLOATERS.map((f, i) => {
              const I = f.icon;
              return <div key={i} className={`cx-float ${f.pos} ${f.c}`} style={{ "--d": `${1 + i * 0.35}s` }}><i><I size={15} /></i><span><b>{f.b}</b><small>{f.s}</small></span></div>;
            })}
          </div>
        </div>
      </div>
      <a href="#story" className="cx-scroll" aria-label="Scroll"><span /></a>
    </section>
  );
}

// ---------- the scroll story ----------
function Story() {
  const ref = useRef(null);
  const [idx, setIdx] = useState(0);
  const [prog, setProg] = useState(0);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      raf = 0;
      const el = ref.current; if (!el) return;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      const p = Math.min(1, Math.max(0, -r.top / total));
      setProg(p);
      setIdx(Math.min(CHAPTERS.length - 1, Math.floor(p * CHAPTERS.length * 0.9999)));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  function jump(i) {
    const el = ref.current; if (!el) return;
    const total = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.offsetTop + total * ((i + 0.5) / CHAPTERS.length), behavior: reduced() ? "auto" : "smooth" });
  }
  const ch = CHAPTERS[idx];
  return (
    <section id="story" className="cx-story" ref={ref} style={{ "--n": CHAPTERS.length, "--hue": ch.hue }}>
      <div className="cx-stick">
        <div className="cx-story-glow" />
        <nav className="cx-chapnav" aria-label="Chapters">
          {CHAPTERS.map((c, i) => (
            <button key={c.key} className={i === idx ? "on" : i < idx ? "past" : ""} onClick={() => jump(i)}>
              <span>{c.n}</span><b>{c.label}</b>
            </button>
          ))}
        </nav>
        <div className="cx-chaps">
          {CHAPTERS.map((c, i) => (
            <article key={c.key} className={`cx-chap ${i === idx ? "on" : ""}`} aria-hidden={i !== idx}>
              <span className="cx-num">{c.n}<i>/{String(CHAPTERS.length).padStart(2, "0")}</i></span>
              <h2>{c.title.split(" ").map((w, k) => <span key={k} style={{ "--d": `${k * 0.045}s` }}>{w}&nbsp;</span>)}</h2>
              <p>{c.text}</p>
              <ul>{c.tags.map((t, k) => <li key={t} style={{ "--d": `${0.25 + k * 0.06}s` }}><Check size={13} /> {t}</li>)}</ul>
            </article>
          ))}
        </div>
        <div className="cx-story-phone">
          <div className="cx-halo" />
          <Phone>
            {CHAPTERS.map((c, i) => { const S = c.Screen; return <S key={c.key} on={i === idx} />; })}
          </Phone>
        </div>
        <div className="cx-dots">{CHAPTERS.map((c, i) => <button key={c.key} aria-label={c.label} className={i === idx ? "on" : ""} onClick={() => jump(i)} />)}</div>
        <div className="cx-bar"><i style={{ transform: `scaleX(${prog})` }} /></div>
      </div>
    </section>
  );
}

// giant words that slide sideways as you scroll
function Kinetic() {
  const ref = useRef(null);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      raf = 0;
      const el = ref.current; if (!el) return;
      const r = el.getBoundingClientRect();
      const p = (window.innerHeight - r.top) / (window.innerHeight + r.height);
      el.style.setProperty("--k", Math.min(1.2, Math.max(-0.2, p)).toFixed(4));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, []);
  const a = "KNOCK · QUOTE · SIGN · SCHEDULE · ", b = "CLEAN · INVOICE · GET PAID · REPEAT · ";
  return (
    <section className="cx-kin" ref={ref} aria-hidden="true">
      <div className="r1">{a.repeat(3)}</div>
      <div className="r2">{b.repeat(3)}</div>
    </section>
  );
}

function Merge() {
  const ref = useRef(null);
  const v = useInView(ref, 0.45);
  return (
    <section className={`cx-merge ${v ? "in" : ""}`} ref={ref}>
      <div className="cx-head">
        <h2>Eight apps walk into a truck.<br /><span className="grad">One drives out.</span></h2>
        <p>Stop paying for a pile of apps that don&rsquo;t talk to each other. In Crewly every door, quote, job, text and dollar is linked.</p>
      </div>
      <div className="cx-pile">
        {PILE.map((p, i) => {
          const a = (i / PILE.length) * Math.PI * 2;
          return <span key={p} className="cx-app" style={{ "--x": `${Math.cos(a) * 42}%`, "--y": `${Math.sin(a) * 38}%`, "--r": `${(i % 2 ? 1 : -1) * (6 + i * 2)}deg`, "--d": `${i * 0.06}s` }}>{p}<s>$$/mo</s></span>;
        })}
        <div className="cx-core"><span className="wave" /><span className="wave w2" /><CrewlyLogo size={96} /><b>Crewly</b></div>
      </div>
    </section>
  );
}

function Bento() {
  const ref = useRef(null);
  function move(e) {
    const g = ref.current; if (!g) return;
    for (const el of g.children) {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--x", `${e.clientX - r.left}px`); el.style.setProperty("--y", `${e.clientY - r.top}px`);
    }
  }
  return (
    <section className="cx-sec" id="features">
      <div className="cx-head" data-r>
        <span className="cx-eyebrow">And that&rsquo;s not even half of it</span>
        <h2>Everything a crew needs.<br /><span className="grad">Nothing it doesn&rsquo;t.</span></h2>
        <p>Pick your trade and Crewly only shows you the tools you&rsquo;ll actually use.</p>
      </div>
      <div className="cx-bento" ref={ref} onPointerMove={move}>
        {TILES.map((t, i) => {
          const I = t.icon;
          return (
            <article key={t.t} className={`cx-tile ${t.big ? `big ${t.big}` : ""}`} data-r style={{ "--h": t.hue, "--d": `${(i % 6) * 0.05}s` }}>
              <div className="ic"><I size={t.big ? 22 : 18} /></div>
              <h3>{t.t}</h3>
              <p>{t.d}</p>
              {t.big === "inbox" && <MiniInbox />}
              {t.big === "book" && <MiniBooking />}
              {t.big === "design" && <div className="mx-design"><svg viewBox="0 0 160 80"><rect x="6" y="8" width="148" height="64" rx="8" /><path d="M20 60 L60 30 L100 52 L140 22" pathLength="1" />{[[20, 60], [60, 30], [100, 52], [140, 22]].map(([x, y], k) => <circle key={k} cx={x} cy={y} r="5" style={{ "--d": `${k * 0.2}s` }} />)}{[[40, 44], [80, 40], [120, 36]].map(([x, y], k) => <circle key={`s${k}`} className="spray" cx={x} cy={y} r="14" style={{ "--d": `${0.6 + k * 0.3}s` }} />)}</svg></div>}
              {t.big === "lights" && <div className="mx-lights">{Array.from({ length: 18 }).map((_, k) => <i key={k} style={{ "--d": `${(k % 6) * 0.18}s`, "--c": ["#ef4444", "#22c55e", "#f59e0b", "#3b82f6", "#ec4899", "#fde047"][k % 6] }} />)}</div>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Numbers() {
  const ref = useRef(null);
  const v = useInView(ref, 0.4);
  const n = [[45, "+", "tools in one app"], [1, "", "tap to invoice"], [60, "s", "to set up"], [0, "", "spreadsheets"]];
  return (
    <section className="cx-nums" ref={ref}>
      {n.map(([to, suf, l], i) => (
        <div key={l} className={v ? "in" : ""} style={{ "--d": `${i * 0.1}s` }}>
          <b><Count run={v} to={to} dur={to > 5 ? 1600 : 500} delay={i * 120} suffix={suf} /></b>
          <span>{l}</span>
        </div>
      ))}
    </section>
  );
}

function Founders() {
  return (
    <section className="cx-sec cx-founders" data-r>
      <div className="cx-quote">
        <Zap size={26} />
        <p>We built Crewly because we were sick of running our crews out of five apps, a notes app and a pile of paper. So we built the one we actually wanted. We use it every day on our own jobs.</p>
        <div className="cx-sig"><span className="av">L</span><span className="av b">B</span><span><b>Lukacs &amp; Brock</b><small>Window cleaning &amp; landscaping · Founders of Crewly</small></span></div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section className="cx-sec" id="pricing">
      <div className="cx-head" data-r>
        <span className="cx-eyebrow">Pricing</span>
        <h2>Free while we&rsquo;re in <span className="grad">early access.</span></h2>
        <p>Get in now, lock in your spot, and help shape what we build next.</p>
      </div>
      <div className="cx-plans">
        {PLANS.map((p, i) => (
          <div key={p.key} className={`cx-plan ${p.key === "pro" ? "hot" : ""}`} data-r style={{ "--d": `${i * 0.1}s` }}>
            {p.key === "pro" && <span className="cx-hot">Most popular</span>}
            <h3>{p.label}</h3>
            <p className="muted">{p.blurb}</p>
            <div className="cx-price"><b>$0</b><span>/ early access</span></div>
            <ul>{p.perks.map((x) => <li key={x}><Check size={15} /> {x}</li>)}</ul>
            <Link href="/login?mode=signup" className={`cx-btn ${p.key === "pro" ? "" : "ghost"} block`}>Start free</Link>
          </div>
        ))}
      </div>
    </section>
  );
}

function Final() {
  const ref = useRef(null);
  function move(e) {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--fx", `${e.clientX - r.left}px`); el.style.setProperty("--fy", `${e.clientY - r.top}px`);
  }
  return (
    <section className="cx-final" ref={ref} onPointerMove={move}>
      <div className="cx-aurora"><i /><i /><i /></div>
      <h2 data-r>Your next door<br />could be your <span className="grad">next client.</span></h2>
      <p data-r>Set up your business in under a minute. Free.</p>
      <Magnetic href="/login?mode=signup" className="cx-btn big">Start free <ArrowRight size={20} /></Magnetic>
    </section>
  );
}

export default function Landing() {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [pct, setPct] = useState(0);
  useReveal();

  // Signed in already? Straight to the app (add ?preview to look at this page while signed in).
  useEffect(() => {
    if (!supabase || new URLSearchParams(window.location.search).has("preview")) return;
    supabase.auth.getSession().then(({ data }) => { if (data.session) router.replace("/dashboard"); });
  }, [router]);

  useEffect(() => {
    const on = () => {
      setScrolled(window.scrollY > 10);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setPct(max > 0 ? window.scrollY / max : 0);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="cx">
      <div className="cx-progress" style={{ transform: `scaleX(${pct})` }} />
      <header className={`cx-nav ${scrolled ? "solid" : ""}`}>
        <Link href="/" className="cx-brand"><CrewlyLogo size={30} /> <b>Crewly</b></Link>
        <nav>
          <a href="#story">How it works</a>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <Link href="/login" className="cx-signin">Sign in</Link>
          <Link href="/login?mode=signup" className="cx-btn sm">Start free</Link>
        </nav>
      </header>

      <Hero />

      <section className="cx-trades">
        <div className="cx-marq"><div>{[...TRADE_ICONS, ...TRADE_ICONS].map((s, i) => { const I = s.icon; return <span key={i}><I size={17} /> {s.label}</span>; })}</div></div>
      </section>

      <div className="cx-intro" data-r>
        <span className="cx-eyebrow">From the door to paid</span>
        <h2>Watch one client go from <span className="grad">a knock to cash.</span></h2>
      </div>
      <Story />
      <Kinetic />
      <Merge />
      <Bento />
      <Numbers />
      <Founders />
      <Pricing />
      <Final />

      <footer className="cx-foot">
        <span><CrewlyLogo size={22} /> Crewly</span>
        <span><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · &copy; {new Date().getFullYear()} Crewly</span>
      </footer>
    </div>
  );
}
