"use client";

import { themeOf } from "@/lib/themes";

// Full-screen scenes drawn with SVG shapes and gradients. Both are original artwork.

// The scene on its own (used for the small previews in Settings).
export function ThemeScene({ theme, small = false }) {
  const t = themeOf(theme);
  if (t.backdrop === "neon") return <NeonNights />;
  if (t.backdrop === "storm") return <StormDrop />;
  if (t.backdrop === "image" && t.image) return <PictureScene src={small && t.thumb ? t.thumb : t.image} lazy={small} />;
  return <CrewlyScene />; // the default look: same dark aurora as the website
}

// Default theme: near-black with slow-drifting colour glows, a faint grid of "doors" and film grain.
function CrewlyScene() {
  return (
    <div className="cw-scene">
      <i className="cw-orb o1" /><i className="cw-orb o2" /><i className="cw-orb o3" />
      <div className="cw-dots" />
      <div className="cw-grain" />
    </div>
  );
}

// Behind every screen.
export default function ThemeBackdrop({ theme }) {
  const scene = ThemeScene({ theme });
  if (!scene) return null;
  return <div className="theme-bg" aria-hidden="true">{scene}</div>;
}

// A photo theme: covers the screen, with a dark wash so text stays readable.
function PictureScene({ src, lazy = false }) {
  return (
    <div className="theme-photo">
      <img src={src} alt="" decoding="async" loading={lazy ? "lazy" : undefined} />
      <div className="theme-photo-shade" />
    </div>
  );
}

// ---------------- Neon Nights: 80s sunset, palms, neon grid ----------------
function Palm({ x, y, s = 1, flip = false }) {
  const fronds = [-150, -120, -95, -70, -40, -15];
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} fill="#14001f">
      <path d="M-6,0 C4,-90 22,-190 58,-300 L70,-296 C36,-186 18,-88 8,0 Z" />
      {[...Array(9)].map((_, i) => (
        <path key={i} d={`M${-4 + i * 4},${-30 - i * 30} l14,-6`} stroke="#14001f" strokeWidth="5" />
      ))}
      <g transform="translate(64 -300)">
        {fronds.map((a, i) => (
          <path
            key={i}
            transform={`rotate(${a})`}
            d="M0,0 C40,-26 95,-24 150,14 C120,4 96,4 80,10 C60,-2 34,-4 0,0 Z"
          />
        ))}
        {fronds.map((a, i) => (
          <path key={`m${i}`} transform={`rotate(${180 - a}) scale(1 -1)`} d="M0,0 C40,-26 95,-24 140,10 C110,2 80,4 0,0 Z" />
        ))}
      </g>
    </g>
  );
}

function NeonNights() {
  const vLines = [];
  for (let x = -2000; x <= 3000; x += 125) vLines.push(x);
  const hLines = [];
  for (let i = 1; i <= 12; i++) hLines.push(700 + Math.pow(i / 12, 2.2) * 300);
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMax slice" width="100%" height="100%">
      <defs>
        <linearGradient id="nn-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0d0221" />
          <stop offset=".38" stopColor="#3b0764" />
          <stop offset=".58" stopColor="#a21caf" />
          <stop offset=".66" stopColor="#ff2e88" />
          <stop offset=".70" stopColor="#ff8a00" />
        </linearGradient>
        <linearGradient id="nn-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe066" />
          <stop offset=".55" stopColor="#ff8a00" />
          <stop offset="1" stopColor="#ff2e88" />
        </linearGradient>
        <mask id="nn-sun-cut">
          <rect x="300" y="420" width="400" height="300" fill="#fff" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect key={i} x="300" y={575 + i * 19} width="400" height={3 + i * 1.6} fill="#000" />
          ))}
        </mask>
        <filter id="nn-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <linearGradient id="nn-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a0033" />
          <stop offset="1" stopColor="#06000f" />
        </linearGradient>
      </defs>
      <rect width="1000" height="1000" fill="url(#nn-sky)" />
      <g className="bg-twinkle" fill="#fff">
        {[[80, 90], [210, 160], [340, 60], [470, 130], [620, 80], [760, 170], [900, 70], [130, 260], [860, 280], [560, 230]].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={i % 3 === 0 ? 2.2 : 1.4} opacity=".85" />
        ))}
      </g>
      <circle cx="500" cy="590" r="180" fill="url(#nn-sun)" mask="url(#nn-sun-cut)" />
      <path d="M0,700 L90,655 L170,680 L260,630 L360,690 L640,690 L730,640 L820,672 L910,630 L1000,668 L1000,700 Z" fill="#2a0845" />
      <rect y="700" width="1000" height="300" fill="url(#nn-floor)" />
      <g stroke="#ff2e88" strokeWidth="2" filter="url(#nn-glow)" opacity=".85">
        {vLines.map((x) => <line key={x} x1={500 + (x - 500) * 0.06} y1="700" x2={x} y2="1000" />)}
        {hLines.map((y) => <line key={y} x1="0" x2="1000" y1={y} y2={y} />)}
      </g>
      <line x1="0" x2="1000" y1="700" y2="700" stroke="#2de2e6" strokeWidth="3" filter="url(#nn-glow)" />
      <Palm x={70} y={760} s={1.15} />
      <Palm x={190} y={735} s={0.8} />
      <Palm x={930} y={770} s={1.2} flip />
      <Palm x={820} y={738} s={0.75} flip />
    </svg>
  );
}

// ---------------- Storm Drop: storm sky, floating islands ----------------
function Island({ x, y, s = 1, delay = 0 }) {
  return (
    <g className="bg-float" style={{ animationDelay: `${delay}s` }}>
      <g transform={`translate(${x} ${y}) scale(${s})`}>
        <path d="M-120,0 C-100,40 -60,70 -30,120 C-15,150 0,175 6,190 C14,160 30,130 60,95 C90,60 110,30 120,0 Z" fill="#6b3f1f" />
        <path d="M-120,0 C-100,40 -60,70 -30,120 L-10,40 Z" fill="#8a5a2b" />
        <ellipse cx="0" cy="0" rx="124" ry="26" fill="#22c55e" />
        <ellipse cx="0" cy="-6" rx="112" ry="18" fill="#4ade80" />
        <rect x="-62" y="-58" width="9" height="50" rx="4" fill="#7c4a1e" />
        <circle cx="-58" cy="-70" r="30" fill="#16a34a" />
        <circle cx="-40" cy="-58" r="20" fill="#22c55e" />
        <rect x="44" y="-40" width="8" height="36" rx="4" fill="#7c4a1e" />
        <circle cx="48" cy="-50" r="22" fill="#15803d" />
        <rect x="-8" y="-30" width="28" height="24" rx="6" fill="#fde68a" />
        <path d="M-14,-30 L6,-48 L26,-30 Z" fill="#ef4444" />
      </g>
    </g>
  );
}

function Spark({ x, y, s = 1 }) {
  return (
    <path
      className="bg-twinkle"
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0,-14 C2,-4 4,-2 14,0 C4,2 2,4 0,14 C-2,4 -4,2 -14,0 C-4,-2 -2,-4 0,-14 Z"
      fill="#fcd34d"
    />
  );
}

function StormDrop() {
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMax slice" width="100%" height="100%">
      <defs>
        <linearGradient id="sd-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e0b4b" />
          <stop offset=".35" stopColor="#4c1d95" />
          <stop offset=".65" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#38bdf8" />
        </linearGradient>
        <radialGradient id="sd-swirl" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#f0abfc" stopOpacity=".55" />
          <stop offset="1" stopColor="#7c3aed" stopOpacity="0" />
        </radialGradient>
        <filter id="sd-blur"><feGaussianBlur stdDeviation="18" /></filter>
        <filter id="sd-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="5" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <rect width="1000" height="1000" fill="url(#sd-sky)" />
      <g className="bg-spin" style={{ transformOrigin: "500px 330px" }}>
        <ellipse cx="500" cy="330" rx="460" ry="190" fill="none" stroke="#c084fc" strokeWidth="26" opacity=".35" filter="url(#sd-blur)" />
        <ellipse cx="500" cy="330" rx="330" ry="130" fill="none" stroke="#e879f9" strokeWidth="18" opacity=".35" filter="url(#sd-blur)" />
      </g>
      <circle cx="500" cy="330" r="260" fill="url(#sd-swirl)" />
      <g fill="#2e1065" opacity=".7" filter="url(#sd-blur)">
        <ellipse cx="160" cy="140" rx="220" ry="70" />
        <ellipse cx="840" cy="120" rx="240" ry="80" />
      </g>
      <g stroke="#fef9c3" strokeWidth="6" fill="none" strokeLinejoin="round" filter="url(#sd-glow)">
        <path d="M250,150 L215,250 L250,250 L205,370" />
        <path d="M770,170 L740,260 L775,262 L735,360" />
      </g>
      <Island x={210} y={560} s={0.75} delay={0} />
      <Island x={790} y={520} s={0.95} delay={1.4} />
      <Island x={520} y={700} s={0.55} delay={0.7} />
      <Spark x={120} y={420} s={1.2} />
      <Spark x={880} y={380} s={1} />
      <Spark x={640} y={180} s={0.8} />
      <Spark x={360} y={250} s={0.9} />
      <g fill="#ffffff" opacity=".92">
        {[[60, 960, 90], [190, 990, 120], [340, 970, 100], [500, 1000, 130], [660, 975, 110], [820, 995, 125], [960, 965, 95]].map(([cx, cy, r], i) => (
          <circle key={i} cx={cx} cy={cy} r={r} />
        ))}
      </g>
    </svg>
  );
}
