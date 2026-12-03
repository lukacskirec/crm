// Celebration for a won quote: confetti + a short party-horn sound made with the Web Audio API
// (synthesised here, no audio files). Browsers only allow sound after the person has tapped
// something on the page, so we unlock audio on the first tap.
import { fireConfetti } from "@/lib/confetti";

let ctx = null;

function audio() {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  return ctx;
}

// Call once at startup: unlocks sound on the first tap or key press.
export function unlockAudioOnFirstTap() {
  const unlock = () => {
    const a = audio();
    if (a && a.state === "suspended") a.resume();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

export function playPartyHorn() {
  const a = audio();
  if (!a || a.state !== "running") return false;
  const t0 = a.currentTime + 0.02;
  const out = a.createGain();
  out.gain.value = 0.55;
  out.connect(a.destination);

  // 1) the "toot": a buzzy reed that bends up, like a paper party blower unrolling
  const reed = a.createOscillator();
  reed.type = "sawtooth";
  reed.frequency.setValueAtTime(330, t0);
  reed.frequency.exponentialRampToValueAtTime(520, t0 + 0.32);
  reed.frequency.setValueAtTime(520, t0 + 0.32);
  reed.frequency.exponentialRampToValueAtTime(490, t0 + 0.55);
  const wobble = a.createOscillator(); // a little flutter
  wobble.frequency.value = 22;
  const wobbleAmt = a.createGain();
  wobbleAmt.gain.value = 9;
  wobble.connect(wobbleAmt).connect(reed.frequency);
  const tone = a.createBiquadFilter();
  tone.type = "bandpass";
  tone.frequency.value = 1400;
  tone.Q.value = 0.9;
  const reedGain = a.createGain();
  reedGain.gain.setValueAtTime(0.0001, t0);
  reedGain.gain.exponentialRampToValueAtTime(0.35, t0 + 0.04);
  reedGain.gain.setValueAtTime(0.32, t0 + 0.45);
  reedGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.62);
  reed.connect(tone).connect(reedGain).connect(out);
  reed.start(t0);
  wobble.start(t0);
  reed.stop(t0 + 0.65);
  wobble.stop(t0 + 0.65);

  // 2) a sparkly rising chime right after (C, E, G, high C)
  [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
    const t = t0 + 0.5 + i * 0.075;
    const o = a.createOscillator();
    o.type = "triangle";
    o.frequency.value = f;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.5);
  });
  return true;
}

export function celebrate({ sound = true } = {}) {
  fireConfetti({ count: 220 }); // skipped automatically when "reduce motion" is on
  if (sound) playPartyHorn();
}
