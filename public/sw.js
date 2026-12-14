// Crewly service worker: lets the app open and run with no signal.
//
// - App pages: network first (so a new deploy shows up right away), with the last copy saved for when there's
//   no signal. Only the signed-in app is saved: never /api, sign-in, or the public pages clients open
//   (/review, /ref, /my, /f, /q, /i, /c, /r, /d, /book, /join).
// - App code (/_next/static, file names change on every deploy): saved the first time it loads, then served from
//   the phone.
// - Pictures, icons and theme backgrounds: served from the phone, refreshed in the background.
// - Supabase, maps and every other site: never touched here (the app keeps its own offline copy of the data).
// The app sends { type: "precache", urls } so today's and this week's jobs and clients open offline even if
// they were never opened on this phone. A new deploy registers /sw.js?v=<build>, which installs this again.

const PAGES = "crewly-pages-v2";
const STATIC = "crewly-static-v2";
const ASSETS = "crewly-assets-v2";
const OFFLINE = "/offline.html";
const KEEP = [PAGES, STATIC, ASSETS];
const MAX_STATIC = 600;
const REFRESH_MS = 6 * 3600 * 1000; // re-save a precached page at most every 6 hours

const NO_SAVE = /^\/(api|auth|login|signup|onboarding|reset-password|review|ref|my|f|q|i|c|r|d|book|join|admin|settings\/facebook)(\/|$)/;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.add(OFFLINE)).catch(() => {}));
  // take over straight away, including from the old network-only worker (pages still load from the network
  // first and app code files never change, so swapping workers mid-visit is safe). "Update ready" in the app
  // is driven by /api/build instead.
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("crewly-") && !KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "skip-waiting") self.skipWaiting();
  else if (d.type === "precache" && Array.isArray(d.urls)) e.waitUntil(precache(d.urls));
  else if (d.type === "forget") e.waitUntil(caches.delete(PAGES).then(() => caches.open(PAGES)).then((c) => c.add(OFFLINE)).catch(() => {}));
});

const sameOrigin = (url) => url.origin === self.location.origin;
const isRsc = (req, url) => url.searchParams.has("_rsc") || req.headers.get("RSC") === "1" || req.headers.get("Next-Router-Prefetch") === "1";
const pageKey = (url) => url.origin + url.pathname; // ?open=…, #… don't make a different page

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!sameOrigin(url)) return;

  if (req.mode === "navigate") { e.respondWith(page(req, url)); return; }
  if (isRsc(req, url)) return; // fails offline, and Next then does a full page load, which page() answers
  if (url.pathname.startsWith("/_next/static/")) { e.respondWith(fromPhoneFirst(req)); return; }
  if (/^\/(themes|icons)\//.test(url.pathname) || /\.(png|jpe?g|webp|svg|ico|woff2?)$/.test(url.pathname) || url.pathname === "/manifest.webmanifest") {
    e.respondWith(refreshInBackground(req, e));
  }
});

async function page(req, url) {
  const save = !NO_SAVE.test(url.pathname);
  try {
    const res = await fetch(req);
    if (save && res.ok && res.type === "basic" && !res.redirected) {
      const copy = await stamp(res.clone());
      caches.open(PAGES).then((c) => c.put(pageKey(url), copy)).catch(() => {});
    }
    return res;
  } catch {
    const c = await caches.open(PAGES);
    const hit = save ? await c.match(pageKey(url)) : null;
    return hit || (await c.match(OFFLINE)) || new Response("You're offline.", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}

async function fromPhoneFirst(req) {
  const c = await caches.open(STATIC);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) { c.put(req, res.clone()).then(() => trim(c)).catch(() => {}); }
  return res;
}

async function refreshInBackground(req, e) {
  const c = await caches.open(ASSETS);
  const hit = await c.match(req);
  const net = fetch(req).then((res) => { if (res.ok && res.type === "basic") c.put(req, res.clone()).catch(() => {}); return res; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net.catch(() => new Response("", { status: 504 }));
}

// a copy with the time it was saved, so precaching can skip pages saved recently
async function stamp(res) {
  const h = new Headers(res.headers);
  h.set("sw-saved-at", String(Date.now()));
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: h });
}

async function trim(c) {
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_STATIC; i++) await c.delete(keys[i]);
}

// Save these app pages, and the code they need, so they open offline.
async function precache(urls) {
  const pages = await caches.open(PAGES);
  const code = await caches.open(STATIC);
  const seen = new Set();
  for (const raw of urls.slice(0, 100)) {
    let url;
    try { url = new URL(raw, self.location.origin); } catch { continue; }
    if (!sameOrigin(url) || NO_SAVE.test(url.pathname)) continue;
    const old = await pages.match(pageKey(url));
    if (old && Date.now() - Number(old.headers.get("sw-saved-at") || 0) < REFRESH_MS) continue;
    try {
      const res = await fetch(url.pathname, { credentials: "same-origin" });
      if (!res.ok || res.redirected) continue;
      const html = await res.clone().text();
      await pages.put(pageKey(url), await stamp(res));
      // the page's code: <script src>, <link href>, and the chunk names in Next's page data
      const found = html.match(/\/?_next\/static\/[^"'\\\s)]+|static\/(?:chunks|css|media)\/[^"'\\\s)]+/g) || [];
      for (let f of found) {
        f = f.startsWith("/_next/") ? f : f.startsWith("_next/") ? `/${f}` : `/_next/${f}`;
        if (seen.has(f)) continue;
        seen.add(f);
        if (await code.match(f)) continue;
        try { const r = await fetch(f); if (r.ok) await code.put(f, r); } catch { /* lost signal: next time */ }
      }
    } catch { return; } // no signal: stop, try again on the next app open
  }
  await trim(code);
}

// ---------- push notifications (new bookings, signed quotes, texts, alerts) ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Crewly", body: e.data ? e.data.text() : "" }; }
  const title = d.title || "Crewly";
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || "/dashboard" },
    vibrate: [80, 40, 80],
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/dashboard", self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.location.origin)) {
        await w.focus();
        if ("navigate" in w) return w.navigate(url);
        return;
      }
    }
    return self.clients.openWindow(url);
  })());
});
