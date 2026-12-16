// The clean base picture: the AI redraws the blurry aerial photo crisp ("Clean photo") or as a landscape-plan
// illustration ("Plan drawing"), in exactly the same framing. Crewly lines it up with the photo (same size, shift and
// scale corrected) so feet, outlines and everything drawn stay put, and saves it next to the design.
// design.base gets: clean: { path, look, model, fit, at }, useClean: true | false
import { supabase } from "@/lib/supabase";
import { baseImageUrl, renderAspect } from "@/lib/designs";
import { alignAi } from "@/lib/designAccuracy";
import { guideCanvas, guideLines, outlinesOf } from "@/lib/cleanGuide";

const BUCKET = "property-photos";
export const CLEAN_LOOKS = { photo: "Clean photo", plan: "Plan drawing" };

const loadImage = (src) => new Promise((res, rej) => { const im = new Image(); if (!src.startsWith("data:") && !src.startsWith("blob:")) im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => rej(new Error("Couldn't load the picture.")); im.src = src; });
const toBlob = (c, type = "image/jpeg", q = 0.92) => new Promise((res) => c.toBlob(res, type, q));

// → { path, url, look, model, fit, at } (not saved on the design yet: "Use this" does that)
export async function makeCleanBase({ account, design, look = "photo", provider = "" }) {
  const base = design.base;
  const photoUrl = await baseImageUrl(base, { original: true });
  if (!photoUrl) throw new Error("This design has no photo to clean up.");
  const photo = await loadImage(photoUrl);
  const W = photo.naturalWidth, H = photo.naturalHeight;
  // what's sent: the photo, at most 1280 px
  const sc = Math.min(1, 1280 / Math.max(W, H));
  const small = document.createElement("canvas");
  small.width = Math.round(W * sc); small.height = Math.round(H * sc);
  small.getContext("2d").drawImage(photo, 0, 0, small.width, small.height);
  const plain = small.toDataURL("image/jpeg", 0.9);
  // the owner's rough outlines: a guide picture (the photo with them drawn on) and a written list
  const hasOutlines = outlinesOf(design.data || {}).length > 0;
  const drawn = hasOutlines ? guideCanvas(photo, design.data, base, small.width, small.height).toDataURL("image/jpeg", 0.9) : "";
  const outlines = hasOutlines ? guideLines(design.data, base).join("\n").slice(0, 4000) : "";
  const { data, error } = await supabase.functions.invoke("design-render", {
    body: { action: "clean_base", design_id: design.id, plain, look, aspect: renderAspect(base), ...(drawn ? { drawn, outlines } : {}), ...(provider ? { provider } : {}) },
  });
  if (error) {
    let m = "";
    try { const j = await error.context.json(); m = (j && j.error) || ""; } catch { /* not json */ }
    throw new Error(m || "The AI couldn't be reached. Try again.");
  }
  if (!data || !data.url) throw new Error((data && data.error) || "The AI didn't send a picture back. Try again.");
  // line it up with the photo, at the photo's own size; the photo fills any edge the AI picture doesn't reach
  const ai = await loadImage(data.url);
  const fit = alignAi(ai, photo, new Uint8ClampedArray(W * H), W, H);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.drawImage(photo, 0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + fit.dx * W, H / 2 + fit.dy * H); ctx.scale(fit.s, fit.s);
  ctx.drawImage(ai, -W / 2, -H / 2, W, H);
  ctx.restore();
  // safety net: a pool (or any patch of blue water) the AI made up is taken out — the photo goes back there
  const madeUp = removeMadeUpWater(c, photo, design.data || {}, base, W, H);
  const path = `${account.company.id}/designs/${design.id}/base/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-clean.jpg`;
  const up = await supabase.storage.from(BUCKET).upload(path, await toBlob(c), { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error(`Couldn't save the picture: ${up.error.message}`);
  await supabase.storage.from(BUCKET).remove([data.path]).catch(() => {}); // the raw AI picture isn't needed
  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return { guided: hasOutlines, removedWater: madeUp, path, url: signed ? signed.signedUrl : URL.createObjectURL(await toBlob(c)), look, model: data.model || "", fit: { s: fit.s, dx: fit.dx, dy: fit.dy, moved: !!fit.moved }, at: new Date().toISOString() };
}

// a picture that was made but not used ("Try again", Cancel)
export async function dropCleanBase(path) {
  if (path) await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
}

// Patches of pool-blue water in the clean picture that aren't in the photo and aren't inside an outlined Pool.
// They're replaced by the photo (soft edge). → how many patches were taken out
export function removeMadeUpWater(canvas, photo, data, base, W, H) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const q = 4, cw = Math.ceil(W / q), ch = Math.ceil(H / q);
  const small = (src) => { const t = document.createElement("canvas"); t.width = cw; t.height = ch; const x = t.getContext("2d", { willReadFrequently: true }); x.drawImage(src, 0, 0, cw, ch); return x.getImageData(0, 0, cw, ch).data; };
  const a = small(canvas), p = small(photo);
  const water = (d, i, loose) => { const r = d[i], g = d[i + 1], b = d[i + 2]; return loose ? b - r > 35 && b > 90 : b - r > 60 && b > 120 && g - r > 25; };
  // outlined pools are allowed
  const pools = (data.dry || []).filter((x) => x.label === "Pool" && x.pts && x.pts.length >= 3);
  const inPool = (x, y) => pools.some((pl) => { let c = false; const pts = pl.pts; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; });
  const sx = base.w / cw, sy = base.h / ch;
  const cand = new Uint8Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) {
    const k = i * 4;
    if (!water(a, k, false) || water(p, k, true)) continue;
    const x = (i % cw + 0.5) * sx, y = (Math.floor(i / cw) + 0.5) * sy;
    if (inPool(x, y)) continue;
    cand[i] = 1;
  }
  // real patches only (bigger than ~0.15% of the picture)
  const minCells = Math.max(12, Math.round(cw * ch * 0.0015));
  const keep = new Uint8Array(cw * ch), seen = new Uint8Array(cw * ch);
  let removed = 0;
  for (let s0 = 0; s0 < cand.length; s0++) {
    if (!cand[s0] || seen[s0]) continue;
    const stack = [s0], cells = []; seen[s0] = 1;
    while (stack.length) {
      const k = stack.pop(); cells.push(k);
      const x = k % cw, y = (k / cw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const nk = ny * cw + nx; if (cand[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
      }
    }
    if (cells.length < minCells) continue;
    removed++;
    for (const k of cells) keep[k] = 1;
  }
  if (!removed) return 0;
  // grow a little (the pool's edge / coping), soften, and put the photo back there
  const m = document.createElement("canvas"); m.width = cw; m.height = ch;
  const mx = m.getContext("2d"); const md = mx.createImageData(cw, ch);
  for (let i = 0; i < keep.length; i++) if (keep[i]) { md.data[i * 4 + 3] = 255; }
  mx.putImageData(md, 0, 0);
  const big = document.createElement("canvas"); big.width = W; big.height = H;
  const bx = big.getContext("2d");
  bx.filter = `blur(${Math.max(2, Math.round(W / 300))}px)`;
  bx.drawImage(m, -W * 0.004, -H * 0.004, W * 1.008, H * 1.008); bx.drawImage(m, 0, 0, W, H);
  bx.filter = "none";
  bx.globalCompositeOperation = "source-in"; bx.drawImage(photo, 0, 0, W, H);
  ctx.drawImage(big, 0, 0);
  return removed;
}
