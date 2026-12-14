"use client";

// Phone mock-ups for the landing page. Each screen plays its little animation whenever `on` turns true
// (the CSS animations live under `.cx-scr.on`, so taking the class off and putting it back replays them).
import { useEffect, useState } from "react";
import {
  Check, CloudRain, Navigation, Camera, Clock, Star, Gift, Bell, Trophy, MapPin, Flame, Send, Undo2, Sparkles,
  TrendingUp, CalendarDays, MessageSquare, Plus, Users,
} from "lucide-react";
import CrewlyLogo from "@/components/CrewlyLogo";

export function Phone({ children, className = "", style }) {
  return (
    <div className={`cx-phone ${className}`} style={style} aria-hidden="true">
      <div className="cx-bezel">
        <div className="cx-island" />
        <div className="cx-status"><b>9:41</b><span><i /><i /><i /><em /></span></div>
        <div className="cx-screen">{children}</div>
        <div className="cx-glare" />
      </div>
    </div>
  );
}

// Counts up to `to` each time `run` turns on.
export function Count({ to, run = true, dur = 1400, delay = 0, prefix = "", suffix = "", dec = 0 }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) { setV(0); return; }
    let raf, t0;
    const step = (t) => {
      if (!t0) t0 = t;
      const p = Math.min(1, Math.max(0, (t - t0 - delay) / dur));
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [run, to, dur, delay]);
  return <>{prefix}{v.toLocaleString("en-CA", { minimumFractionDigits: dec, maximumFractionDigits: dec })}{suffix}</>;
}

function Clock2({ run }) {
  const [s, setS] = useState(6128);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  const p = (n) => String(n).padStart(2, "0");
  return <>{Math.floor(s / 3600)}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</>;
}

function Top({ title, right }) {
  return (
    <div className="sx-top">
      <CrewlyLogo size={18} />
      <b>{title}</b>
      {right && <span className="sx-top-r">{right}</span>}
    </div>
  );
}

// ---------- hero: the dashboard ----------
export function HeroScreen() {
  const bars = [38, 55, 42, 70, 62, 88, 76];
  return (
    <div className="cx-scr on sx-dash">
      <Top title="Dashboard" right={<Bell size={13} />} />
      <p className="sx-hi">Good morning <span>👋</span></p>
      <div className="sx-kpis">
        <div className="sx-kpi blue"><small>This week</small><b><Count to={4820} delay={600} prefix="$" /></b><em><TrendingUp size={10} /> 24%</em></div>
        <div className="sx-kpi green"><small>Profit</small><b><Count to={2960} delay={800} prefix="$" /></b><em>61% margin</em></div>
      </div>
      <div className="sx-card sx-bars">
        <small>Revenue</small>
        <div>{bars.map((h, i) => <i key={i} style={{ "--h": `${h}%`, "--d": `${0.9 + i * 0.08}s` }} />)}</div>
      </div>
      <div className="sx-card">
        <small>Today · 4 jobs</small>
        {[["Sarah M.", "Windows · 9:00", "b"], ["Dev P.", "Gutters · 11:30", "g"], ["The Lees", "Lights install · 2:00", "a"]].map(([n, t, c], i) => (
          <div key={n} className="sx-job" style={{ "--d": `${1.3 + i * 0.12}s` }}><i className={c} /><span><b>{n}</b><small>{t}</small></span><Check size={12} /></div>
        ))}
      </div>
    </div>
  );
}

// ---------- 1. door map ----------
const PINS = [
  [18, 22, "nh"], [40, 18, "sold"], [64, 24, "back"], [84, 20, "nh"], [24, 40, "no"], [52, 42, "sold"], [78, 44, "nh"],
  [14, 60, "sold"], [38, 62, "back"], [62, 58, "nh"], [86, 64, "sold"], [28, 80, "nh"], [56, 78, "sold"], [80, 84, "back"],
];
export function ScrMap({ on }) {
  return (
    <div className={`cx-scr sx-map ${on ? "on" : ""}`}>
      <div className="sx-sat">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="sx-roads">
          <path d="M-5 31 C 30 29, 60 35, 105 31" /><path d="M-5 70 C 35 66, 70 74, 105 70" /><path d="M47 -5 C 45 30, 49 70, 47 105" />
        </svg>
        {Array.from({ length: 28 }).map((_, i) => (
          <span key={i} className="sx-house" style={{ left: `${(i % 7) * 14 + 4}%`, top: `${Math.floor(i / 7) * 21 + 12}%` }} />
        ))}
        <div className="sx-heat h1" /><div className="sx-heat h2" /><div className="sx-heat h3" />
        {PINS.map(([x, y, s], i) => <i key={i} className={`sx-pin ${s}`} style={{ left: `${x}%`, top: `${y}%`, "--d": `${0.25 + i * 0.09}s` }} />)}
        <span className="sx-ring" style={{ left: "52%", top: "42%" }} />
        <span className="sx-me" style={{ left: "47%", top: "50%" }} />
      </div>
      <Top title="Door to door" right={<Flame size={13} />} />
      <div className="sx-chips"><span>47 doors</span><span className="g">6 sold</span><span className="a">4 come back</span></div>
      <div className="sx-sheet">
        <div className="sx-grab" />
        <div className="sx-row"><MapPin size={14} /><span><b>42 Maple St</b><small>Sold · Windows + screens</small></span><b className="g">$316</b></div>
        <div className="sx-btns"><span><Users size={12} /> Hit the neighbours</span><span className="pri">Quote</span></div>
      </div>
    </div>
  );
}

// ---------- 2. quote + signature ----------
export function ScrQuote({ on }) {
  return (
    <div className={`cx-scr sx-quote ${on ? "on" : ""}`}>
      <Top title="Quote" right="#Q-218" />
      <div className="sx-card sx-q">
        <small>For Sarah M. · 42 Maple St</small>
        <div className="sx-line" style={{ "--d": ".2s" }}><span>Exterior windows · 24</span><b>$240.00</b></div>
        <div className="sx-line add" style={{ "--d": ".45s" }}><span><em className="tg" /> Screen wash</span><b>$40.00</b></div>
        <div className="sx-line off" style={{ "--d": ".6s" }}><span><em className="tg o" /> Tracks &amp; sills</span><b>$35.00</b></div>
        <div className="sx-line sub" style={{ "--d": ".75s" }}><span>HST 13%</span><b>$36.40</b></div>
        <div className="sx-total"><span>Total</span><b><Count run={on} to={316.4} dec={2} delay={700} prefix="$" /></b></div>
      </div>
      <div className="sx-card sx-sign">
        <small>Sign here</small>
        <svg viewBox="0 0 200 60"><path d="M8 42 C 20 10, 30 10, 32 38 S 44 52, 52 30 S 62 8, 70 36 C 74 48, 84 44, 92 30 C 98 20, 104 26, 108 36 C 112 44, 122 40, 128 28 L 136 40 C 150 30, 170 26, 192 30" pathLength="1" /></svg>
        <span className="sx-signed"><Check size={12} /> Signed</span>
      </div>
      <div className="sx-confetti">{Array.from({ length: 22 }).map((_, i) => <i key={i} style={{ "--x": `${(i * 37) % 100}%`, "--r": `${(i * 53) % 360}deg`, "--d": `${2.5 + (i % 6) * 0.05}s`, "--c": ["#3b82f6", "#22c55e", "#f59e0b", "#ec4899", "#a78bfa"][i % 5] }} />)}</div>
    </div>
  );
}

// ---------- 3. schedule ----------
export function ScrSchedule({ on }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const blocks = [[0, 8, 22, "b"], [0, 40, 18, "g"], [1, 14, 26, "a"], [2, 6, 20, "b"], [2, 34, 16, "p"], [3, 20, 30, "g"], [4, 10, 18, "b"], [4, 36, 22, "a"], [1, 50, 20, "new"]];
  return (
    <div className={`cx-scr sx-sched ${on ? "on" : ""}`}>
      <Top title="Calendar" right={<CalendarDays size={13} />} />
      <div className="sx-week">
        {days.map((d, i) => <div key={d} className="sx-day"><small>{d}</small><b>{15 + i}</b></div>)}
      </div>
      <div className="sx-grid">
        {days.map((d) => <div key={d} className="sx-col" />)}
        {blocks.map(([c, t, h, k], i) => (
          <i key={i} className={`sx-blk ${k}`} style={{ left: `${c * 20 + 1}%`, top: `${t}%`, height: `${h}%`, "--d": `${0.2 + i * 0.1}s` }}>{k === "new" && <span>Sarah M.</span>}</i>
        ))}
      </div>
      <div className="sx-bubble"><MessageSquare size={12} /><span><small>Sent to Sarah automatically</small>See you Tuesday at 9 for your windows ✓</span></div>
    </div>
  );
}

// ---------- 4. route ----------
const STOPS = [[22, 78], [34, 58], [58, 64], [72, 44], [52, 28], [76, 16]];
export function ScrRoute({ on }) {
  const d = STOPS.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  return (
    <div className={`cx-scr sx-route ${on ? "on" : ""}`}>
      <div className="sx-sat dim">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="sx-roads">
          <path d="M-5 58 C 30 55, 60 66, 105 60" /><path d="M30 -5 C 34 40, 26 70, 32 105" /><path d="M70 -5 C 64 30, 76 70, 70 105" /><path d="M-5 28 C 40 24, 60 30, 105 22" />
        </svg>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="sx-path"><path d={d} pathLength="1" /></svg>
        {STOPS.map(([x, y], i) => <span key={i} className="sx-stop" style={{ left: `${x}%`, top: `${y}%`, "--d": `${0.3 + i * 0.32}s` }}>{i + 1}</span>)}
        <span className="sx-van" />
      </div>
      <Top title="Best route" right={<Navigation size={13} />} />
      <div className="sx-sheet">
        <div className="sx-grab" />
        <div className="sx-stats"><span><b><Count run={on} to={6} dur={600} delay={300} /></b><small>stops</small></span><span><b><Count run={on} to={24} delay={300} /> km</b><small>driving</small></span><span><b>4:10</b><small>done by</small></span></div>
        <div className="sx-btns"><span className="pri wide"><Navigation size={12} /> Open in Maps</span></div>
      </div>
    </div>
  );
}

// ---------- 5. rain day ----------
export function ScrRain({ on }) {
  const jobs = [["Sarah M.", "Windows"], ["Dev P.", "Gutters"], ["The Lees", "Pressure wash"], ["Omar K.", "Windows"]];
  return (
    <div className={`cx-scr sx-rain ${on ? "on" : ""}`}>
      <div className="sx-drops">{Array.from({ length: 34 }).map((_, i) => <i key={i} style={{ left: `${(i * 29) % 100}%`, "--d": `${(i % 10) * 0.12}s`, "--s": `${0.55 + (i % 4) * 0.12}s` }} />)}</div>
      <Top title="Rain delay" right={<CloudRain size={13} />} />
      <div className="sx-card sx-wx"><CloudRain size={28} /><span><b>Tuesday · 90% rain</b><small>4 jobs, 6 clients to tell</small></span></div>
      <div className="sx-card">
        {jobs.map(([n, s], i) => (
          <div key={n} className="sx-mv" style={{ "--d": `${0.9 + i * 0.18}s` }}>
            <span><b>{n}</b><small>{s}</small></span>
            <em className="sx-flip"><span>Tue</span><span>Wed</span></em>
          </div>
        ))}
      </div>
      <div className="sx-toast"><Send size={12} /><span><b>6 clients texted</b><small>Everything after moved too</small></span><em><Undo2 size={11} /> Undo</em></div>
    </div>
  );
}

// ---------- 6. on the job ----------
export function ScrJob({ on }) {
  const items = ["Exterior glass", "Screens washed", "Sills wiped", "Photos taken"];
  return (
    <div className={`cx-scr sx-work ${on ? "on" : ""}`}>
      <Top title="Sarah M. · Windows" right={<Camera size={13} />} />
      <div className="sx-ba">
        <div className="sx-win dirty" />
        <div className="sx-win clean"><span className="sx-shine" /></div>
        <span className="sx-squeegee" />
        <em className="l">Before</em><em className="r">After</em>
      </div>
      <div className="sx-card sx-check">
        {items.map((t, i) => <div key={t} style={{ "--d": `${1.6 + i * 0.3}s` }}><i><Check size={10} /></i>{t}</div>)}
      </div>
      <div className="sx-clock"><span className="dot" /><Clock size={13} /><span>On the clock</span><b><Clock2 run={on} /></b></div>
    </div>
  );
}

// ---------- 7. get paid ----------
export function ScrPaid({ on }) {
  return (
    <div className={`cx-scr sx-paid ${on ? "on" : ""}`}>
      <div className="sx-push"><CrewlyLogo size={20} /><span><b>Payment received</b><small>Sarah M. paid $316.40 by e-transfer</small></span><em>now</em></div>
      <Top title="Invoice #1043" />
      <div className="sx-card sx-inv">
        <small>Sarah M. · Windows + screens</small>
        <div className="sx-line" style={{ "--d": ".1s" }}><span>Exterior windows</span><b>$240.00</b></div>
        <div className="sx-line" style={{ "--d": ".2s" }}><span>Screen wash</span><b>$40.00</b></div>
        <div className="sx-total"><span>Total</span><b>$316.40</b></div>
        <span className="sx-stamp">PAID</span>
      </div>
      <div className="sx-card sx-chart">
        <small>Profit this month</small>
        <b><Count run={on} to={11380} delay={1400} prefix="$" /></b>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none"><defs><linearGradient id="sxg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#22c55e" stopOpacity=".45" /><stop offset="1" stopColor="#22c55e" stopOpacity="0" /></linearGradient></defs>
          <path className="fill" d="M0 34 L14 30 L28 31 L42 22 L56 24 L70 14 L84 12 L100 4 L100 40 L0 40Z" fill="url(#sxg)" />
          <path className="ln" d="M0 34 L14 30 L28 31 L42 22 L56 24 L70 14 L84 12 L100 4" pathLength="1" /></svg>
      </div>
    </div>
  );
}

// ---------- 8. grow ----------
export function ScrGrow({ on }) {
  const pod = [["MA", "Maya", 11, 70, "s"], ["JO", "Jordan", 14, 100, "g"], ["TY", "Tyler", 8, 52, "b"]];
  return (
    <div className={`cx-scr sx-grow ${on ? "on" : ""}`}>
      <Top title="Door stats" right={<Trophy size={13} />} />
      <div className="sx-pod">
        {pod.map(([a, n, s, h, m], i) => (
          <div key={n} className={`sx-step ${m}`} style={{ "--h": `${h}%`, "--d": `${0.2 + [1, 0, 2][i] * 0.25}s` }}>
            <span className="av">{a}</span><b>{n}</b><small>{s} sales</small><i />
          </div>
        ))}
      </div>
      <div className="sx-card sx-rev">
        <small>Review request · Sarah M.</small>
        <div className="sx-stars">{[0, 1, 2, 3, 4].map((i) => <Star key={i} size={20} style={{ "--d": `${1.3 + i * 0.15}s` }} />)}</div>
        <span className="sx-posted"><Check size={11} /> Posted to Google</span>
      </div>
      <div className="sx-card sx-ref"><Gift size={16} /><span><b>Sarah referred Dev P.</b><small>$25 credit on her next visit</small></span></div>
    </div>
  );
}

// small visuals for the bento grid
export function MiniInbox() {
  return (
    <div className="mx-inbox">
      <p className="in">Hey do you guys do gutters too?</p>
      <p className="ai"><Sparkles size={11} /> Yes! Gutters start at $149. Want me to book you in Thursday?</p>
    </div>
  );
}

export function MiniBooking() {
  return (
    <div className="mx-book">
      <div><span>Windows · 2 storey</span><b>$289</b></div>
      <div className="slots"><i>9:00</i><i className="on">11:30</i><i>2:00</i></div>
      <span className="go"><Plus size={11} /> Book now</span>
    </div>
  );
}
