// Tiny confetti burst on a temporary full-screen canvas. No packages.
const COLORS = ["#22c55e", "#3b82f6", "#eab308", "#ec4899", "#8b5cf6", "#f97316", "#14b8a6", "#ffffff"];

export function fireConfetti({ count = 150, duration = 2200 } = {}) {
  if (typeof window === "undefined") return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // Off screen (app in the background): skip it rather than leave a frozen frame behind.
  if (document.visibilityState === "hidden") return;

  const canvas = document.createElement("canvas");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  Object.assign(canvas.style, {
    position: "fixed", inset: "0", width: `${w}px`, height: `${h}px`, pointerEvents: "none", zIndex: "60",
  });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);

  const rand = (a, b) => a + Math.random() * (b - a);
  // Two cannons from the bottom corners, aimed up and inwards.
  const parts = Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0;
    return {
      x: left ? rand(-10, w * 0.1) : rand(w * 0.9, w + 10),
      y: h + 10,
      vx: (left ? 1 : -1) * rand(2, 7.5),
      vy: -rand(h / 55, h / 32),
      size: rand(5, 10),
      rot: rand(0, Math.PI * 2),
      vr: rand(-0.25, 0.25),
      color: COLORS[(Math.random() * COLORS.length) | 0],
      shape: Math.random() < 0.3 ? "circle" : "rect",
    };
  });

  const start = performance.now();
  function frame(t) {
    const elapsed = t - start;
    ctx.clearRect(0, 0, w, h);
    const fade = Math.max(0, Math.min(1, (duration - elapsed) / 500));
    for (const p of parts) {
      p.vy += 0.32;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      ctx.restore();
    }
    if (elapsed < duration) requestAnimationFrame(frame);
    else canvas.remove();
  }
  requestAnimationFrame(frame);
  // Safety net: always clean up, even if the browser pauses animation.
  setTimeout(() => canvas.remove(), duration + 1500);
}
