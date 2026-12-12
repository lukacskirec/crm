"use client";
// A design's pictures (drawing, AI renders, plan sheet), its best one, and putting it on a quote.
import { renderToStaticMarkup } from "react-dom/server";
import { supabase } from "@/lib/supabase";
import DesignSvg from "@/components/DesignSvg";
import { baseImageUrl, renderUrls } from "@/lib/designs";
import { loadImage, renderWithOverlay, toBlob } from "@/lib/designSheet";

const QUOTE_MEDIA = "quote-media"; // public: the client's quote page shows it

// AI renders for these designs, newest first: { designId: [{ id, path, created_at, chosen }] }
export async function loadRenders(designIds) {
  if (!designIds.length) return {};
  const { data, error } = await supabase.from("design_renders").select("id, design_id, path, created_at, chosen").in("design_id", designIds).order("created_at", { ascending: false });
  if (error) return {};
  const out = {};
  for (const r of data || []) (out[r.design_id] = out[r.design_id] || []).push(r);
  return out;
}

// The pictures a design has, best first: plan sheet → the render picked ("Use this one") → newest render → drawing.
export function picturesOf(design, renders = []) {
  const list = [];
  if (design.sheet_path) list.push({ kind: "sheet", label: "Plan sheet", path: design.sheet_path });
  const chosen = renders.find((r) => r.id === design.chosen_render_id) || renders.find((r) => r.chosen);
  const render = chosen || renders[0];
  if (render) list.push({ kind: "render", label: "AI render", path: render.path });
  list.push({ kind: "drawing", label: "Drawing" });
  return list;
}

// The drawing (photo + layout) as a canvas, at the photo's size (max 1600 px).
export async function drawingCanvas(design) {
  const base = design.base;
  const url = await baseImageUrl(base);
  const scale = Math.min(1, 1600 / Math.max(base.w, base.h));
  const c = document.createElement("canvas");
  c.width = Math.round(base.w * scale); c.height = Math.round(base.h * scale);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#3a4a3a"; ctx.fillRect(0, 0, c.width, c.height);
  if (url) { try { ctx.drawImage(await loadImage(url), 0, 0, c.width, c.height); } catch { /* the drawing still shows */ } }
  const svg = renderToStaticMarkup(<DesignSvg data={design.data} base={base} k={Math.max(base.w, base.h) / 700} />);
  ctx.drawImage(await loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)), 0, 0, c.width, c.height);
  return c;
}

// The best picture as a JPEG blob (render with the labels/coverage switched on for it).
export async function bestPictureBlob(design, renders = []) {
  const best = picturesOf(design, renders)[0];
  let canvas;
  if (best.kind === "drawing") canvas = await drawingCanvas(design);
  else {
    const urls = await renderUrls([best.path]);
    const url = urls[best.path];
    if (!url) throw new Error("Couldn't open the picture.");
    if (best.kind === "render") canvas = await renderWithOverlay(url, design, { labels: true, coverage: true, ...((design.data && design.data.renderOpts) || {}) });
    else {
      const im = await loadImage(url);
      canvas = document.createElement("canvas");
      canvas.width = im.naturalWidth; canvas.height = im.naturalHeight;
      canvas.getContext("2d").drawImage(im, 0, 0);
    }
  }
  return { blob: await toBlob(canvas, "image/jpeg", 0.9), kind: best.kind };
}

export const layoutCaption = (design) => `Sprinkler layout – ${design.name || "Sprinkler layout"}`;

// The client's quotes that can still change (draft or sent, not yet answered), newest first.
export async function openQuotes(customerId) {
  const { data, error } = await supabase.from("quotes").select("id, title, status, total, created_at, design_photos, customer_id")
    .eq("customer_id", customerId).in("status", ["draft", "sent"]).order("created_at", { ascending: false });
  if (error && /design_photos|schema cache/.test(error.message || "")) {
    const r = await supabase.from("quotes").select("id, title, status, total, created_at, customer_id").eq("customer_id", customerId).in("status", ["draft", "sent"]).order("created_at", { ascending: false });
    return { list: r.data || [], needsSql: true };
  }
  return { list: data || [], needsSql: false };
}

// Upload the picture where the client's quote page can show it.
export async function uploadQuotePicture(account, design, blob) {
  const path = `${account.company.id}/designs/${design.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
  const { error } = await supabase.storage.from(QUOTE_MEDIA).upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(error.message || "Couldn't upload the picture.");
  return path;
}

// Put the picture on an existing quote (replacing this design's earlier one) and link the design to it.
export async function attachToQuote(quote, design, path) {
  const before = Array.isArray(quote.design_photos) ? quote.design_photos : [];
  const old = before.filter((p) => p.design_id === design.id).map((p) => p.path);
  const photos = [...before.filter((p) => p.design_id !== design.id), { path, caption: layoutCaption(design), design_id: design.id }];
  const { error } = await supabase.from("quotes").update({ design_photos: photos, updated_at: new Date().toISOString() }).eq("id", quote.id);
  if (error) throw new Error(/design_photos|schema cache/.test(error.message) ? "Run database update 060 first (Settings → Setup & updates)." : error.message);
  if (old.length) await supabase.storage.from(QUOTE_MEDIA).remove(old);
  await supabase.from("designs").update({ quote_id: quote.id }).eq("id", design.id);
  return photos;
}

export const quoteName = (q) => (q && (q.title || "").trim()) || "the quote";
