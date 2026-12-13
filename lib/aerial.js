// Aerial photos for sprinkler designs, from Esri World Imagery (the same photos as the door-to-door map).
// The framing screen shows the tiles live; "Use this view" stitches the exact square from the sharpest
// level Esri has there and saves it as the design's picture, with feet per pixel so distances stay real.
import { supabase } from "@/lib/supabase";
import { waybackTile, monthLabel } from "@/lib/wayback";

// With an ArcGIS key (NEXT_PUBLIC_ARCGIS_KEY in Vercel) it uses the keyed service, which is the one to use for a
// paid product (Esri's free tier is generous). Without one it uses the public tiles, like the door map.
const ARCGIS_KEY = process.env.NEXT_PUBLIC_ARCGIS_KEY || "";
export const esriTile = (z, y, x) => (ARCGIS_KEY
  ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${ARCGIS_KEY}`
  : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`);
export const ESRI_TILES = ARCGIS_KEY
  ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${ARCGIS_KEY}`
  : "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
export const ESRI_ATTRIBUTION = "Imagery © Esri, Maxar, Earthstar Geographics";
export const ESRI_MAX_ZOOM = 19; // live map: the level every area has (about 0.2 m per pixel in Ontario)

const TILE = 256;
const R = 6378137;
// metres per pixel of a 256-px tile at zoom z
export const mPerTilePx = (lat, z) => (2 * Math.PI * R * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);
// lng/lat → world pixel at zoom z
function worldPx(lng, lat, z) {
  const n = TILE * 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

const loadImg = (src) => new Promise((res, rej) => {
  const im = new Image();
  im.crossOrigin = "anonymous";
  im.onload = () => res(im);
  im.onerror = () => rej(new Error("tile"));
  im.src = src;
});

// Where a level is missing Esri sends a grey (#ccc) "Map data not yet available" tile: mostly that grey.
function isBlank(im) {
  const c = document.createElement("canvas");
  c.width = 32; c.height = 32;
  const x = c.getContext("2d");
  x.drawImage(im, 0, 0, 32, 32);
  const d = x.getImageData(0, 0, 32, 32).data;
  let grey = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 204) < 10 && Math.abs(d[i + 1] - 204) < 10 && Math.abs(d[i + 2] - 204) < 10) grey++;
  return grey > 32 * 32 * 0.7;
}

// The square `widthM` metres across, centred on lng/lat, as a JPEG canvas `out` px wide.
// release: an older photo from Esri Wayback (see lib/wayback.js); none = the current photo.
export async function captureAerial({ lng, lat, widthM, release }, out = 1280) {
  const tileUrl = release ? waybackTile(release) : esriTile;
  // the sharpest level Esri has here: some cities go to 20 or 21, most of Ontario stops at 19
  let z = 21;
  for (; z >= 16; z--) {
    const [cx, cy] = worldPx(lng, lat, z);
    try { if (!isBlank(await loadImg(tileUrl(z, Math.floor(cy / TILE), Math.floor(cx / TILE))))) break; } catch { /* try a level down */ }
  }
  const [cx, cy] = worldPx(lng, lat, z);
  const half = widthM / 2 / mPerTilePx(lat, z);
  const [x0, y0, x1, y1] = [cx - half, cy - half, cx + half, cy + half];
  // Stitch the tiles at their own size first, then enlarge the square once. (Enlarging each tile on its own left a
  // visible line where tiles met: each tile blurred up to its own edge.)
  const tx0 = Math.floor(x0 / TILE), ty0 = Math.floor(y0 / TILE), tx1 = Math.floor(x1 / TILE), ty1 = Math.floor(y1 / TILE);
  const mosaic = document.createElement("canvas");
  mosaic.width = (tx1 - tx0 + 1) * TILE; mosaic.height = (ty1 - ty0 + 1) * TILE;
  const mctx = mosaic.getContext("2d");
  mctx.fillStyle = "#3a4a3a";
  mctx.fillRect(0, 0, mosaic.width, mosaic.height);
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(loadImg(tileUrl(z, ty, tx)).then((im) => { mctx.drawImage(im, (tx - tx0) * TILE, (ty - ty0) * TILE); return true; }).catch(() => false));
    }
  }
  const ok = await Promise.all(jobs);
  if (!ok.some(Boolean)) throw new Error("Couldn't load the satellite photo. Check your signal and try again.");
  const canvas = document.createElement("canvas");
  canvas.width = out; canvas.height = out;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mosaic, x0 - tx0 * TILE, y0 - ty0 * TILE, x1 - x0, y1 - y0, 0, 0, out, out);
  // how much the photo had to be enlarged (past about 4.5× it looks soft: zoom out a little for a sharper picture)
  return { canvas, zoom: z, nativeM: mPerTilePx(lat, z), enlarged: (mPerTilePx(lat, z) * out) / widthM };
}

// Make the design's picture: capture, upload (or keep on this phone when signed out), and describe it.
export async function aerialBase(account, view, out = 1280) {
  const { canvas, zoom } = await captureAerial(view, out);
  const ftPerPx = (view.widthM * 3.28084) / out;
  // an older photo: remember which and when it was taken ("Photo: Apr 2023" under the picture)
  const when = view.release && view.taken ? monthLabel(view.taken) : "";
  const meta = { source: "aerial", provider: "esri", lng: view.lng, lat: view.lat, zoom, w: out, h: out, ftPerPx,
    attribution: when ? `${ESRI_ATTRIBUTION} · Photo: ${when}` : ESRI_ATTRIBUTION,
    ...(view.release ? { release: view.release, photoDate: view.taken || null } : {}) };
  if (!account || account.mode !== "cloud") return { ...meta, dataUrl: canvas.toDataURL("image/jpeg", 0.85) };
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.88));
  const path = `${account.company.id}/designs/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from("property-photos").upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(error.message || "Couldn't save the satellite photo.");
  return { ...meta, path };
}
