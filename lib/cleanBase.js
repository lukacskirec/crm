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
  const path = `${account.company.id}/designs/${design.id}/base/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-clean.jpg`;
  const up = await supabase.storage.from(BUCKET).upload(path, await toBlob(c), { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error(`Couldn't save the picture: ${up.error.message}`);
  await supabase.storage.from(BUCKET).remove([data.path]).catch(() => {}); // the raw AI picture isn't needed
  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return { guided: hasOutlines, path, url: signed ? signed.signedUrl : URL.createObjectURL(await toBlob(c)), look, model: data.model || "", fit: { s: fit.s, dx: fit.dx, dy: fit.dy, moved: !!fit.moved }, at: new Date().toISOString() };
}

// a picture that was made but not used ("Try again", Cancel)
export async function dropCleanBase(path) {
  if (path) await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
}
