// "Crewly water": realistic sprinkler water painted onto the aerial photo at every head, exactly where they're drawn.
// Spray heads: a fan of fine white-blue mist with soft streaks and droplets, brightest at the nozzle. Rotors: a few
// long thin streams with mist around them. Drip: a small dark wet patch. The lawn under the water looks wet (a touch
// darker and greener). Nothing lands on dry areas, the house, or past a fence on the property line.
// It's instant and uses no AI; "Make it photo-real" sends this picture to the AI to polish.
import { sprayPath } from "@/lib/designs";
import { keepMask, blur } from "@/lib/designAccuracy";

export const WATER = { subtle: 0.6, normal: 1, strong: 1.45 };
export const WATER_LABEL = { subtle: "Subtle", normal: "Normal", strong: "Strong" };

const canvasOf = (W, H) => { const c = document.createElement("canvas"); c.width = W; c.height = H; return c; };

// the spray's shape a little wider and longer, so mist drifts past the edge and fades (the clip keeps it in bounds)
const drift = (h, extra = 14) => sprayPath(h.arc >= 360 ? { ...h, r: h.r * 1.04 } : { ...h, arc: Math.min(360, h.arc + extra), r: h.r * 1.04 });
// a rotor's streams: the same angles for the plume and the stream
function jets(h) {
  const rnd = rng(`${h.id}:jets`);
  const arc = h.arc >= 360 ? 360 : h.arc, from = h.arc >= 360 ? 0 : h.rot - arc / 2;
  const n = Math.max(1, Math.min(4, Math.round(arc / 110))); // a rotor throws one stream at a time: one for up to ~165°
  return Array.from({ length: n }, (_, i) => ({ deg: from + (arc * (i + 0.5)) / n + (rnd() - 0.5) * (arc / n) * 0.5, len: h.r * (0.86 + rnd() * 0.14) }));
}
// a repeatable random series per head (the same drawing always paints the same water)
function rng(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// compass degrees (0 = up, clockwise) → canvas radians
const rad = (deg) => ((deg - 90) * Math.PI) / 180;

// A slightly sharper copy of the photo (mild unsharp mask), so the water and the AI start from a crisper picture.
export function sharpen(img, W, H, amount = 0.55, radius = 1) {
  const c = canvasOf(W, H);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, W, H);
  const im = ctx.getImageData(0, 0, W, H);
  const d = im.data;
  for (let ch = 0; ch < 3; ch++) {
    const a = new Uint8ClampedArray(W * H);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + ch];
    const b = Float32Array.from(a);
    blur(b, W, H, radius);
    for (let i = 0; i < a.length; i++) d[i * 4 + ch] = a[i] + (a[i] - b[i]) * amount;
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

// where the water may go: the sprays, softly edged, minus dry areas / the house / past fences → a canvas with alpha
function waterClip(data, base, W, H) {
  const keep = keepMask(data, base, W, H, { trenches: false, featherFt: 2 });
  const c = canvasOf(W, H);
  const ctx = c.getContext("2d");
  const im = ctx.createImageData(W, H);
  for (let i = 0; i < keep.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = keep[i]; }
  ctx.putImageData(im, 0, 0);
  return c;
}
const masked = (layer, clip) => { const x = layer.getContext("2d"); x.save(); x.globalCompositeOperation = "destination-in"; x.drawImage(clip, 0, 0); x.restore(); return layer; };

// The photo with the water painted on. photo: a loaded image or canvas. Returns a canvas W × H.
export function paintWater(photo, data, base, { strength = "normal", W = base.w, H = base.h, sharpenPhoto = true } = {}) {
  const S = WATER[strength] || 1;
  const s = W / base.w;
  const out = sharpenPhoto ? sharpen(photo, W, H) : (() => { const c = canvasOf(W, H); c.getContext("2d").drawImage(photo, 0, 0, W, H); return c; })();
  const octx = out.getContext("2d");
  const heads = (data.heads || []).filter((h) => h.r > 0);
  const drips = (data.pipes || []).filter((p) => p.kind === "drip" && p.pts && p.pts.length >= 2);
  if (!heads.length && !drips.length) return out;
  const clip = waterClip(data, base, W, H);
  const k = Math.max(0.6, W / 1280); // line widths scale with the picture
  const ftPx = (base.ftPerPx ? 1 / base.ftPerPx : base.w * 0.012) * s; // canvas pixels per foot

  // 1. wet lawn under the water: a touch darker and greener (painted small and blown up, so its edge is soft)
  const q = 4;
  const wetSmall = canvasOf(Math.ceil(W / q), Math.ceil(H / q));
  const wctx = wetSmall.getContext("2d");
  wctx.setTransform(s / q, 0, 0, H / base.h / q, 0, 0);
  wctx.fillStyle = "rgb(196, 214, 184)";
  for (const h of heads) {
    if (h.type === "drip") continue;
    wctx.fill(new Path2D(drift(h, 8)));
  }
  // drip: a small dark wet patch
  for (const h of heads) {
    if (h.type !== "drip") continue;
    const g = wctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r);
    g.addColorStop(0, "rgb(120, 140, 110)"); g.addColorStop(0.7, "rgb(165, 182, 150)"); g.addColorStop(1, "rgba(255,255,255,0)");
    wctx.fillStyle = g; wctx.beginPath(); wctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); wctx.fill();
  }
  const wet = canvasOf(W, H);
  { const x = wet.getContext("2d"); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(wetSmall, 0, 0, W, H); }
  masked(wet, clip);
  octx.save(); octx.globalCompositeOperation = "multiply"; octx.globalAlpha = Math.min(1, 0.5 * S); octx.drawImage(wet, 0, 0); octx.restore();

  // 1b. drip lines: no spray at all, just slightly darker, damp soil along the hose (soft edged)
  if (drips.length) {
    const damp = canvasOf(Math.ceil(W / q), Math.ceil(H / q));
    const dctx = damp.getContext("2d");
    dctx.setTransform(s / q, 0, 0, H / base.h / q, 0, 0);
    dctx.lineCap = "round"; dctx.lineJoin = "round";
    const fpx = base.ftPerPx ? 1 / base.ftPerPx : base.w * 0.012; // picture pixels per foot
    for (const [w, col] of [[2.4, "rgb(205, 192, 178)"], [1.3, "rgb(160, 140, 122)"]]) {
      dctx.strokeStyle = col; dctx.lineWidth = w * fpx;
      for (const p of drips) { dctx.beginPath(); p.pts.forEach(([x, y], i) => (i ? dctx.lineTo(x, y) : dctx.moveTo(x, y))); dctx.stroke(); }
    }
    const big = canvasOf(W, H);
    { const x = big.getContext("2d"); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(damp, 0, 0, W, H); }
    octx.save(); octx.globalCompositeOperation = "multiply"; octx.globalAlpha = Math.min(1, 0.6 * S); octx.drawImage(big, 0, 0); octx.restore();
  }
  if (!heads.length) return out;

  // 2. the mist, painted small and blown up so it's soft (no canvas blur needed, works on every phone)
  const mist = canvasOf(Math.ceil(W / q), Math.ceil(H / q));
  const mctx = mist.getContext("2d");
  mctx.setTransform(s / q, 0, 0, H / base.h / q, 0, 0);
  for (const h of heads) {
    if (h.type === "drip") continue;
    const rot = h.type === "rotor";
    const rnd = rng(`${h.id}:mist`);
    const arc = h.arc >= 360 ? 360 : h.arc, from = h.arc >= 360 ? 0 : h.rot - arc / 2;
    // a cloud of soft puffs across the spray: thinner towards the edges and the end of the throw, so there's no
    // hard outline, brighter near the nozzle
    const n = Math.max(60, Math.min(700, Math.round((arc / 360) * (h.r * s) * (h.r * s) / 45)));
    for (let i = 0; i < n; i++) {
      const t = Math.sqrt(rnd()) * 0.98, deg = from + arc * rnd();
      const edge = arc >= 360 ? 1 : Math.min(1, Math.min(deg - from, from + arc - deg) / Math.min(14, arc / 4));
      const cx = h.x + Math.cos(rad(deg)) * h.r * t, cy = h.y + Math.sin(rad(deg)) * h.r * t;
      const pr = h.r * (0.08 + rnd() * 0.1) * (0.6 + t * 0.6);
      const a = (rot ? 0.09 : 0.1) * S * (1.25 - t * 0.8) * (0.35 + 0.65 * edge);
      const g = mctx.createRadialGradient(cx, cy, 0, cx, cy, pr);
      g.addColorStop(0, `rgba(240, 248, 255, ${Math.min(1, a)})`); g.addColorStop(1, "rgba(240, 248, 255, 0)");
      mctx.fillStyle = g; mctx.beginPath(); mctx.arc(cx, cy, pr, 0, Math.PI * 2); mctx.fill();
    }
    if (rot) { // a soft plume around each stream, wider and fainter further out
      for (const { deg, len } of jets(h)) {
        for (let j = 1; j <= 44; j++) {
          const t = j / 44, pr = h.r * (0.03 + t * 0.085);
          const cx = h.x + Math.cos(rad(deg)) * len * t, cy = h.y + Math.sin(rad(deg)) * len * t;
          const pg = mctx.createRadialGradient(cx, cy, 0, cx, cy, pr);
          pg.addColorStop(0, `rgba(245,250,255,${Math.min(1, (0.16 - t * 0.08) * S)})`); pg.addColorStop(1, "rgba(245,250,255,0)");
          mctx.fillStyle = pg; mctx.beginPath(); mctx.arc(cx, cy, pr, 0, Math.PI * 2); mctx.fill();
        }
      }
    }
  }
  const water = canvasOf(W, H);
  const xctx = water.getContext("2d");
  xctx.imageSmoothingEnabled = true; xctx.imageSmoothingQuality = "high";
  // a soft shadow of the mist on the grass, then the mist
  const shade = canvasOf(W, H);
  const sctx = shade.getContext("2d");
  sctx.drawImage(mist, 3 * k, 4 * k, W, H);
  sctx.globalCompositeOperation = "source-in"; sctx.fillStyle = "rgba(20, 40, 25, 1)"; sctx.fillRect(0, 0, W, H);
  masked(shade, clip);
  octx.save(); octx.globalAlpha = 0.14 * S; octx.drawImage(shade, 0, 0); octx.restore();
  xctx.drawImage(mist, 0, 0, W, H);

  // 3. streaks, jets and droplets at full size
  xctx.setTransform(s, 0, 0, H / base.h, 0, 0);
  const lw = (px) => (px * k) / s; // picture-pixel line width for `px` canvas pixels
  for (const h of heads) {
    if (h.type === "drip") continue;
    const rnd = rng(h.id);
    const arc = h.arc >= 360 ? 360 : h.arc;
    const from = h.arc >= 360 ? 0 : h.rot - arc / 2;
    if (h.type === "rotor") {
      // a few long, thin streams along the arc, each breaking into mist and drops at the end
      jets(h).forEach(({ deg, len }, i) => {
        // the stream: a short faint jet at the nozzle, then a trail of droplets spreading out
        const jet = 0.22;
        const jx = h.x + Math.cos(rad(deg)) * len * jet, jy = h.y + Math.sin(rad(deg)) * len * jet;
        const jg = xctx.createLinearGradient(h.x, h.y, jx, jy);
        jg.addColorStop(0, `rgba(250,252,255,${Math.min(1, 0.42 * S)})`); jg.addColorStop(1, `rgba(250,252,255,${Math.min(1, 0.18 * S)})`);
        xctx.strokeStyle = jg; xctx.lineCap = "round"; xctx.lineWidth = lw(1.3);
        xctx.beginPath(); xctx.moveTo(h.x, h.y); xctx.lineTo(jx, jy); xctx.stroke();
        for (let t = jet; t < 1; t += 0.012 + t * 0.018) {
          const sp = (rnd() - 0.5) * (1.5 + t * 9) + Math.sin(t * 9 + i) * 0.8;
          const dx = h.x + Math.cos(rad(deg + sp)) * len * t, dy = h.y + Math.sin(rad(deg + sp)) * len * t;
          xctx.fillStyle = `rgba(248,251,255,${Math.min(1, (0.5 - t * 0.3) * S * (0.6 + rnd() * 0.4))})`;
          xctx.beginPath(); xctx.arc(dx, dy, lw(0.7 + rnd() * 0.9), 0, Math.PI * 2); xctx.fill();
        }
        for (let j = 0; j < 26; j++) { // the stream breaking up
          const t = 0.55 + rnd() * 0.45, sp = (rnd() - 0.5) * 7;
          const dx = h.x + Math.cos(rad(deg + sp)) * len * t, dy = h.y + Math.sin(rad(deg + sp)) * len * t;
          xctx.fillStyle = `rgba(245,250,255,${Math.min(1, (0.25 + rnd() * 0.45) * S)})`;
          xctx.beginPath(); xctx.arc(dx, dy, lw(0.7 + rnd() * 1.3), 0, Math.PI * 2); xctx.fill();
        }
      });
    } else {
      // fine streaks fanning out from the nozzle
      const n = Math.max(6, Math.round(arc / 5));
      for (let i = 0; i < n; i++) {
        const deg = from + arc * ((i + rnd() * 0.8) / n);
        const len = h.r * (0.55 + rnd() * 0.42);
        const ex = h.x + Math.cos(rad(deg)) * len, ey = h.y + Math.sin(rad(deg)) * len;
        const g = xctx.createLinearGradient(h.x, h.y, ex, ey);
        g.addColorStop(0, `rgba(255,255,255,${Math.min(1, 0.24 * S)})`); g.addColorStop(1, "rgba(255,255,255,0)");
        xctx.strokeStyle = g; xctx.lineCap = "round"; xctx.lineWidth = lw(0.7 + rnd() * 0.6);
        xctx.beginPath(); xctx.moveTo(h.x, h.y); xctx.lineTo(ex, ey); xctx.stroke();
      }
      // droplets towards the edge of the throw
      const drops = Math.round((arc / 360) * Math.min(140, (h.r * s) * 0.9));
      for (let j = 0; j < drops; j++) {
        const deg = from + arc * rnd(), t = 0.45 + Math.sqrt(rnd()) * 0.55;
        const dx = h.x + Math.cos(rad(deg)) * h.r * t, dy = h.y + Math.sin(rad(deg)) * h.r * t;
        xctx.fillStyle = `rgba(245,250,255,${Math.min(1, (0.2 + rnd() * 0.4) * S)})`;
        xctx.beginPath(); xctx.arc(dx, dy, lw(0.6 + rnd() * 1.1), 0, Math.PI * 2); xctx.fill();
      }
    }
    // the bright spot at the nozzle
    const nz = xctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, Math.max(lw(5), 0.35 * ftPx / s));
    nz.addColorStop(0, `rgba(255,255,255,${Math.min(1, 0.95 * S)})`); nz.addColorStop(1, "rgba(255,255,255,0)");
    xctx.fillStyle = nz; xctx.beginPath(); xctx.arc(h.x, h.y, Math.max(lw(5), 0.35 * ftPx / s), 0, Math.PI * 2); xctx.fill();
  }
  xctx.setTransform(1, 0, 0, 1, 0, 0);
  masked(water, clip);
  // screen: the water brightens what's under it instead of greying it out
  octx.save(); octx.globalCompositeOperation = "screen"; octx.drawImage(water, 0, 0); octx.restore();
  return out;
}

// How much brighter the sprays are than the photo (0–255, average over the core of the spray areas).
export function waterLift(pic, photo, data, base, W, H) {
  const keep = keepMask(data, base, W, H, { trenches: false, featherFt: 0.6 });
  const read = (img) => { const c = canvasOf(W, H); const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
  const a = read(pic), b = read(photo);
  let sum = 0, n = 0;
  for (let i = 0; i < keep.length; i += 3) {
    if (keep[i] < 200) continue;
    const j = i * 4;
    sum += (a[j] + a[j + 1] + a[j + 2] - b[j] - b[j + 1] - b[j + 2]) / 3; n++;
  }
  return n ? sum / n : 0;
}

// The AI's picture kept the water fainter than Crewly painted it: lay the painted water back in at `amount` inside the
// sprays, so the spray never disappears.
export function boostWater(aiPic, painted, data, base, W, H, amount = 0.5) {
  const keep = keepMask(data, base, W, H, { trenches: false, featherFt: 0.6 });
  const c = canvasOf(W, H);
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(aiPic, 0, 0, W, H);
  const o = x.getImageData(0, 0, W, H);
  const pc = canvasOf(W, H); const px = pc.getContext("2d", { willReadFrequently: true }); px.drawImage(painted, 0, 0, W, H);
  const p = px.getImageData(0, 0, W, H).data;
  for (let i = 0; i < keep.length; i++) {
    const m = (keep[i] / 255) * amount;
    if (!m) continue;
    const j = i * 4;
    for (let ch = 0; ch < 3; ch++) o.data[j + ch] = o.data[j + ch] * (1 - m) + p[j + ch] * m;
  }
  x.putImageData(o, 0, 0);
  return c;
}
