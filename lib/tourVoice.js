// "Read it to me": the tour read out loud with the device's built-in voice (Web Speech API, no cost, no keys).
// Choices are kept on this device: on/off, auto-play, speed and voice.

const KEY = "tour_voice_v1";
export const SPEEDS = [
  { key: "slow", label: "Slower", rate: 0.85 },
  { key: "normal", label: "Normal", rate: 1 },
  { key: "fast", label: "Faster", rate: 1.2 },
];
const DEFAULTS = { on: false, auto: false, speed: "normal", voice: "" };

export function voicePrefs() {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) || "{}") || {}) }; } catch { return { ...DEFAULTS }; }
}
export function setVoicePrefs(patch) {
  const next = { ...voicePrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  try { window.dispatchEvent(new CustomEvent("crewly-tour-voice", { detail: next })); } catch { /* old browser */ }
  return next;
}

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
export const isIOS = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

// English voices on this device, the most natural-sounding first
export function englishVoices() {
  if (!canSpeak()) return [];
  const all = window.speechSynthesis.getVoices() || [];
  const en = all.filter((v) => /^en([-_]|$)/i.test(v.lang || ""));
  const score = (v) => {
    const n = `${v.name} ${v.voiceURI || ""}`;
    let s = 0;
    if (/premium|enhanced|natural|neural/i.test(n)) s += 50;
    if (/samantha|ava|allison|evan|nathan|zoe|google us english|aria|jenny|guy|daniel|karen|serena/i.test(n)) s += 20;
    if (/en[-_](US|CA)/i.test(v.lang)) s += 10;
    if (v.localService) s += 3;
    if (/novelty|whisper|bells|bubbles|cellos|zarvox|trinoids|organ|bahh|boing|deranged|hysterical|albert|jester|wobble|superstar|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i.test(n)) s -= 100;
    return s;
  };
  return en.sort((a, b) => score(b) - score(a));
}
// voices load late on some devices
export function whenVoices(timeout = 1500) {
  return new Promise((res) => {
    if (!canSpeak()) return res([]);
    const now = englishVoices();
    if (now.length) return res(now);
    let done = false;
    const finish = () => { if (done) return; done = true; res(englishVoices()); };
    try { window.speechSynthesis.addEventListener("voiceschanged", finish, { once: true }); } catch { /* old browser */ }
    setTimeout(finish, timeout);
  });
}

let token = 0;
// speak text; onWord(charIndex) as each word starts, onEnd() when finished (not when stopped)
export function speak(text, { voice, speed = "normal", onWord, onEnd, onStart } = {}) {
  if (!canSpeak()) return () => {};
  const synth = window.speechSynthesis;
  const mine = ++token;
  synth.cancel(); // never talk over the last step
  const u = new SpeechSynthesisUtterance(text);
  const v = englishVoices().find((x) => x.voiceURI === voice || x.name === voice) || englishVoices()[0];
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US";
  u.rate = (SPEEDS.find((s) => s.key === speed) || SPEEDS[1]).rate;
  u.onboundary = (e) => { if (mine === token && (e.name === "word" || e.name === undefined) && onWord) onWord(e.charIndex); };
  u.onstart = () => { if (mine === token && onStart) onStart(); };
  u.onend = () => { if (mine === token && onEnd) onEnd(); };
  u.onerror = () => {};
  // iOS sometimes drops a speak() right after cancel(); a tick later is reliable
  setTimeout(() => { if (mine === token) synth.speak(u); }, 60);
  return () => { if (mine === token) { token++; synth.cancel(); } };
}
export function stopSpeaking() { if (canSpeak()) { token++; window.speechSynthesis.cancel(); } }
export function pauseSpeaking() { if (canSpeak()) window.speechSynthesis.pause(); }
export function resumeSpeaking() { if (canSpeak()) window.speechSynthesis.resume(); }
