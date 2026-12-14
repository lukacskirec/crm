"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search, SlidersHorizontal, Info, Route, Plus, Sparkles, Layers,
  LocateFixed, X, Trash2, Phone, Clock, MapPin, LogOut, Users, LayoutGrid, Box,
  Mail, DollarSign, CalendarClock, Wrench, User, Crosshair, CalendarCheck, FileText, Loader2, Check, UsersRound, Hexagon, Flame,
} from "lucide-react";
import { STATUSES, STATUS_BY_KEY, RANGES, inRange, distanceM, timeAgo } from "@/lib/statuses";
import { SERVICES, SERVICE_BY_KEY, STATUS_PATHS } from "@/lib/services";
import { offeredServices } from "@/lib/plans";
import {
  loadLocal, saveLocal, loadCloud, upsertCloud, deleteCloud, fromRow, newId, samplePins,
} from "@/lib/store";
import { supabase, getAccount } from "@/lib/supabase";
import { signOutSafely } from "@/lib/offline";
import { syncPin } from "@/lib/booking";
import SuggestText from "@/components/SuggestText";
import NeighborMode from "@/components/NeighborMode";
import DoorQuote from "@/components/DoorQuote";
import { useTerritories, TerritoryLayer, DrawBar, TerritoryPanel, saveNewTerritory } from "@/components/Territories";
import { PIN_NOTES } from "@/lib/suggestions";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
// Satellite photos come from Esri (free). With an ArcGIS key set, it uses the
// keyed service (2M free tiles a month), which is the one to use for a paid product.
const ARCGIS_KEY = process.env.NEXT_PUBLIC_ARCGIS_KEY || "";
function esriTiles(path) {
  return ARCGIS_KEY
    ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${path}/MapServer/tile/{z}/{y}/{x}?token=${ARCGIS_KEY}`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/${path}/MapServer/tile/{z}/{y}/{x}`;
}
// On sharp (retina) screens, ask for tiles one level more detailed so photos aren't stretched.
const HI_DPI = typeof window !== "undefined" && (window.devicePixelRatio || 1) > 1.25;
const SAT_TILE = HI_DPI ? 128 : 256;
// Past this zoom the free photos have no more detail, so we stop there instead of stretching.
const SAT_MAX_ZOOM = HI_DPI ? 18.6 : 19.4;
const STREET_MAX_ZOOM = 22;

const SATELLITE_STYLE = {
  version: 8,
  glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
  sources: {
    imagery: {
      type: "raster",
      tiles: [esriTiles("World_Imagery")],
      tileSize: SAT_TILE,
      maxzoom: 19,
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    },
    roads: { type: "raster", tiles: [esriTiles("Reference/World_Transportation")], tileSize: SAT_TILE, maxzoom: 19 },
    places: { type: "raster", tiles: [esriTiles("Reference/World_Boundaries_and_Places")], tileSize: SAT_TILE, maxzoom: 19 },
  },
  layers: [
    { id: "imagery", type: "raster", source: "imagery", paint: { "raster-fade-duration": 150 } },
    { id: "roads", type: "raster", source: "roads", paint: { "raster-opacity": 0.85 } },
    { id: "places", type: "raster", source: "places" },
  ],
};

const STYLES = {
  satellite: SATELLITE_STYLE,
  color: "mapbox://styles/mapbox/standard",
};
const DEFAULT_CENTER = [-79.3832, 43.6532];
const ALL_STATUS_KEYS = STATUSES.map((s) => s.key);

const statusColorExpr = [
  "match", ["get", "status"],
  ...STATUSES.flatMap((s) => [s.key, s.color]),
  "#ffffff",
];

// Detailed pins drawn on a canvas: the service icon (mower, window, lights...) on a
// circle in the status colour, with a small status badge ($, follow-up arrow, check...).
// Drawn on demand for each status + service combination.
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function drawIcon(ctx, path, cx, cy, size, color, width) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(path));
  ctx.restore();
}

function makePinImage(status, service) {
  const S = 112; // drawn at 2x, shows at 56px
  const st = STATUS_BY_KEY[status] || STATUS_BY_KEY.not_home;
  const svc = SERVICE_BY_KEY[service];
  const cv = document.createElement("canvas");
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext("2d");
  const cx = 52, cy = 54, r = 36;
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath(); ctx.ellipse(cx, cy + 6, r, r, 0, 0, Math.PI * 2); ctx.fill();
  // body with a light-to-dark gradient
  const g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
  g.addColorStop(0, shade(st.color, 45));
  g.addColorStop(1, shade(st.color, -35));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = "#fff"; ctx.stroke();
  // shine
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.beginPath(); ctx.ellipse(cx, cy - 16, 22, 11, 0, 0, Math.PI * 2); ctx.fill();
  // main icon: the service if we know it, otherwise the status symbol
  drawIcon(ctx, svc ? svc.path : STATUS_PATHS[status] || "", cx, cy, svc ? 48 : 42, "#fff", svc ? 2.4 : 2.6);
  // status badge
  if (svc) {
    const bx = 86, by = 22, br = 19;
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(bx, by, br + 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = st.color;
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    drawIcon(ctx, STATUS_PATHS[status] || "", bx, by, 22, "#fff", 3.2);
  }
  return ctx.getImageData(0, 0, S, S);
}

function pinIconId(p) {
  return `pin|${p.status}|${p.service || ""}`;
}

function toGeojson(pins) {
  return {
    type: "FeatureCollection",
    features: pins.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: { id: p.id, status: p.status, icon: pinIconId(p) },
    })),
  };
}

async function reverseGeocode(lng, lat) {
  try {
    const r = await fetch(
      `https://api.mapbox.com/search/geocode/v6/reverse?longitude=${lng}&latitude=${lat}&types=address&limit=1&access_token=${TOKEN}`
    );
    const j = await r.json();
    const f = j.features && j.features[0];
    return (f && (f.properties.full_address || f.properties.name)) || "Unknown address";
  } catch {
    return "Unknown address";
  }
}

export default function DoorMap() {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const mapboxRef = useRef(null);
  const geoRef = useRef(null);
  const draftMarkerRef = useRef(null);
  const userPosRef = useRef(null);
  const geojsonRef = useRef(toGeojson([]));
  const routeRef = useRef(null);
  const loadedRef = useRef(false);
  const accountRef = useRef(null);
  const dirtyRef = useRef(new Set());
  const syncTimer = useRef(null);
  const router = useRouter();
  const [account, setAccount] = useState(null);

  const [pins, setPins] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [neighborId, setNeighborId] = useState(null); // "Hit the neighbors" around this pin
  const [doorQuote, setDoorQuote] = useState(null); // pin being quoted + signed at the door
  const [mapReady, setMapReady] = useState(false);
  const [drawPts, setDrawPts] = useState(null); // territory being drawn: [[lng, lat], ...]
  const drawRef = useRef(false);
  const [terrVisible, setTerrVisible] = useState(true);
  const [heatOn, setHeatOn] = useState(false); // heat map of where you sell
  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("heat")) setHeatOn(true);
  }, []);
  // Heat map: sales glow hottest, "come back" a little, misses a touch.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const W = { sold: 1, client: 1, come_back: 0.35, not_interested: 0.08, not_home: 0.04 };
    const data = {
      type: "FeatureCollection",
      features: heatOn ? pins.filter((p) => W[p.status]).map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] }, properties: { w: W[p.status] } })) : [],
    };
    const draw = () => {
      if (map.getSource("heat")) map.getSource("heat").setData(data);
      else map.addSource("heat", { type: "geojson", data });
      if (!map.getLayer("heat")) {
        map.addLayer({
          id: "heat", type: "heatmap", source: "heat", maxzoom: 20,
          paint: {
            "heatmap-weight": ["get", "w"],
            "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 17, 2.2],
            "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 14, 15, 30, 18, 60],
            "heatmap-opacity": 0.78,
            "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
              0, "rgba(0,0,0,0)", 0.15, "rgba(59,130,246,0.55)", 0.35, "rgba(34,197,94,0.75)", 0.6, "rgba(250,204,21,0.85)", 0.85, "rgba(249,115,22,0.92)", 1, "rgba(239,68,68,1)"],
          },
        }, map.getLayer("clusters") ? "clusters" : undefined);
      }
    };
    draw();
    map.on("style.load", draw);
    return () => map.off("style.load", draw);
  }, [heatOn, pins, mapReady]);
  const terr = useTerritories(account);
  useEffect(() => { drawRef.current = drawPts !== null; }, [drawPts]);

  function startDrawing() {
    setSheet(null);
    setSelectedId(null);
    setDrawPts([]);
    flash("Tap the map to mark the corners of the area");
  }
  async function finishDrawing() {
    const pts = drawPts || [];
    setDrawPts(null);
    if (pts.length < 3) return;
    try {
      const t = await saveNewTerritory(account, pts, terr.list.length);
      terr.setList((l) => [...l, t]);
      setSheet("terr");
      flash("Territory saved. Name it and pick a rep.");
    } catch (e) {
      flash(/territories/.test(e.message || "") ? "Territories aren't switched on yet" : e.message);
    }
  }
  function flyToTerritory(t) {
    const map = mapRef.current;
    if (!map || !(t.points || []).length) return;
    const lngs = t.points.map((p) => p[0]);
    const lats = t.points.map((p) => p[1]);
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 80, bottom: 360, left: 40, right: 40 }, duration: 900 });
  }
  const [styleMode, setStyleMode] = useState("satellite");
  const [statusFilter, setStatusFilter] = useState(ALL_STATUS_KEYS);
  const [range, setRange] = useState("all");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [routeOn, setRouteOn] = useState(false);
  const [toast, setToast] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selected = pins.find((p) => p.id === selectedId) || null;

  const visiblePins = useMemo(
    () =>
      pins.filter(
        (p) =>
          statusFilter.includes(p.status) &&
          (p.status === "client" || p.status === "dnk" || inRange(p.updatedAt, range))
      ),
    [pins, statusFilter, range]
  );

  const toastTimer = useRef(null);
  const lastServiceRef = useRef("");
  const linkingRef = useRef(new Set());
  function flash(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }

  // ---------- load / save pins ----------
  useEffect(() => {
    let channel;
    (async () => {
      const acc = await getAccount();
      if (acc.mode === "cloud" && !acc.user) return router.replace("/login");
      if (acc.mode === "cloud" && !acc.company) return router.replace("/onboarding");
      accountRef.current = acc;
      setAccount(acc);
      if (acc.mode === "local") {
        setPins(loadLocal());
        loadedRef.current = true;
        return;
      }
      try {
        setPins(await loadCloud());
      } catch {
        flash("Couldn't load pins. Check your connection.");
      }
      loadedRef.current = true;
      // live updates from teammates
      channel = supabase
        .channel("pins-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "pins" }, (msg) => {
          if (msg.eventType === "DELETE") {
            const id = msg.old && msg.old.id;
            setPins((cur) => cur.filter((p) => p.id !== id));
            return;
          }
          const pin = fromRow(msg.new);
          if (dirtyRef.current.has(pin.id)) return; // our own unsaved edit wins
          setPins((cur) =>
            cur.some((p) => p.id === pin.id) ? cur.map((p) => (p.id === pin.id ? pin : p)) : [...cur, pin]
          );
        })
        .subscribe();
    })();
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // save changes: this phone only, or the shared database
  useEffect(() => {
    if (!loadedRef.current) return;
    const acc = accountRef.current;
    if (!acc || acc.mode === "local") {
      saveLocal(pins);
      return;
    }
    if (!dirtyRef.current.size) return;
    clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(async () => {
      const ids = new Set(dirtyRef.current);
      dirtyRef.current.clear();
      try {
        const saved = pins.filter((p) => ids.has(p.id));
        await upsertCloud(saved, acc.company.id, acc.user.id);
        // link sold doors to customers / jobs, and priced doors to quotes
        for (const p of saved) {
          const needs = ["sold", "client"].includes(p.status) || Number(p.price) > 0;
          if (!needs || linkingRef.current.has(p.id)) continue;
          linkingRef.current.add(p.id);
          syncPin(p, acc)
            .then((got) => {
              if (got.customerId !== (p.customerId || null) || got.jobId !== (p.jobId || null) || got.quoteId !== (p.quoteId || null)) {
                updatePin(p.id, got);
                if (got.jobId && !p.jobId) flash("Added to Customers and the Schedule");
                else if (got.customerId && !p.customerId) flash("Added to Customers");
                else if (got.quoteId && !p.quoteId) flash("Quote added to the Quotes tab");
              }
            })
            .catch(() => {})
            .finally(() => linkingRef.current.delete(p.id));
        }
      } catch {
        ids.forEach((id) => dirtyRef.current.add(id));
        flash("Not saved yet, will retry");
      }
    }, 600);
  }, [pins]);

  // Stop the browser from pinch-zooming the whole page (trackpad pinch / ctrl+scroll
  // over a button). The map handles its own zoom.
  useEffect(() => {
    const onWheel = (e) => { if (e.ctrlKey) e.preventDefault(); };
    const onGesture = (e) => e.preventDefault();
    window.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("gesturestart", onGesture);
    document.addEventListener("gesturechange", onGesture);
    return () => {
      window.removeEventListener("wheel", onWheel);
      document.removeEventListener("gesturestart", onGesture);
      document.removeEventListener("gesturechange", onGesture);
    };
  }, []);

  // ---------- create the map ONCE ----------
  useEffect(() => {
    if (!TOKEN || !containerRef.current) return;
    let cancelled = false;
    let map;

    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled) return;
      mapboxRef.current = mapboxgl;
      mapboxgl.accessToken = TOKEN;

      map = new mapboxgl.Map({
        container: containerRef.current,
        style: STYLES.satellite,
        center: DEFAULT_CENTER,
        zoom: 12,
        pitch: 50,
        maxPitch: 75,
        maxZoom: SAT_MAX_ZOOM,
        antialias: true,
      });
      mapRef.current = map;

      const geo = new mapboxgl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
        showUserHeading: true,
        showAccuracyCircle: false,
        fitBoundsOptions: { maxZoom: 18 },
      });
      geoRef.current = geo;
      map.addControl(geo, "top-left");

      let firstFix = true;
      geo.on("geolocate", (e) => {
        const pos = [e.coords.longitude, e.coords.latitude];
        userPosRef.current = pos;
        if (firstFix) {
          firstFix = false;
          map.flyTo({ center: pos, zoom: Math.min(18.5, SAT_MAX_ZOOM), pitch: 50, duration: 1800 });
          try {
            if (!localStorage.getItem("d2d_seeded")) {
              localStorage.setItem("d2d_seeded", "1");
              if (!accountRef.current || accountRef.current.mode === "local") {
                setPins((cur) => (cur.length ? cur : samplePins(pos)));
              }
            }
          } catch {}
        }
      });
      geo.on("error", () => flash("Turn on location to see where you are"));

      map.on("style.load", () => addLayers(map));
      // draw each status + service pin the first time the map needs it
      map.on("styleimagemissing", (e) => {
        if (!e.id || !e.id.startsWith("pin|")) return;
        const [, status, service] = e.id.split("|");
        try {
          map.addImage(e.id, makePinImage(status, service), { pixelRatio: 2 });
        } catch {}
      });
      map.on("load", () => { geo.trigger(); setMapReady(true); });
      map.on("click", (e) => onMapClick(map, e));
      map.on("mouseenter", "pins", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "pins", () => (map.getCanvas().style.cursor = ""));
    })();

    return () => {
      cancelled = true;
      if (map) map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addLayers(map) {
    // cleaner satellite: no shop/transit labels cluttering the houses
    try {
      map.setConfigProperty("basemap", "showPointOfInterestLabels", false);
      map.setConfigProperty("basemap", "showTransitLabels", false);
    } catch {}
    if (!map.getSource("pins")) {
      map.addSource("pins", {
        type: "geojson",
        data: geojsonRef.current,
        cluster: true,
        clusterMaxZoom: 16,
        clusterRadius: 42,
      });
    }
    if (!map.getSource("route")) {
      map.addSource("route", {
        type: "geojson",
        data: routeRef.current || { type: "FeatureCollection", features: [] },
      });
    }
    if (!map.getLayer("route-line")) {
      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#a855f7", "line-width": 5, "line-dasharray": [1, 1.6] },
      });
    }
    if (!map.getLayer("clusters")) {
      map.addLayer({
        id: "clusters",
        type: "circle",
        source: "pins",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#0B1220",
          "circle-opacity": 0.9,
          "circle-radius": ["step", ["get", "point_count"], 20, 10, 26, 50, 32],
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
          "circle-pitch-alignment": "viewport",
        },
      });
    }
    if (!map.getLayer("cluster-count")) {
      map.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: "pins",
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": ["DIN Pro Medium", "Arial Unicode MS Bold"],
          "text-size": 14,
        },
        paint: { "text-color": "#ffffff" },
      });
    }
    if (!map.getLayer("pin-selected")) {
      map.addLayer({
        id: "pin-selected",
        type: "circle",
        source: "pins",
        filter: ["==", ["get", "id"], "__none__"],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 14, 16, 22, 19, 30],
          "circle-color": "rgba(255,255,255,0.35)",
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
          "circle-pitch-alignment": "viewport",
          "circle-translate": [0, -2],
        },
      });
    }
    if (!map.getLayer("pins")) {
      map.addLayer({
        id: "pins",
        type: "symbol",
        source: "pins",
        filter: ["!", ["has", "point_count"]],
        layout: {
          "icon-image": ["get", "icon"],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.45, 16, 0.75, 19, 1.05],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-pitch-alignment": "viewport",
          "icon-rotation-alignment": "viewport",
        },
      });
    }
  }

  function onMapClick(map, e) {
    if (drawRef.current) {
      setDrawPts((pts) => [...(pts || []), [e.lngLat.lng, e.lngLat.lat]]);
      return;
    }
    const layers = ["clusters", "pins"].filter((l) => map.getLayer(l));
    const feats = map.queryRenderedFeatures(e.point, { layers });
    if (feats.length) {
      const f = feats[0];
      if (f.properties.cluster_id !== undefined) {
        map.getSource("pins").getClusterExpansionZoom(f.properties.cluster_id, (err, zoom) => {
          if (!err) map.easeTo({ center: f.geometry.coordinates, zoom: zoom + 0.5 });
        });
        return;
      }
      openPin(f.properties.id);
      return;
    }
    startDraft(e.lngLat.lng, e.lngLat.lat);
  }

  // ---------- keep map in sync with React state ----------
  useEffect(() => {
    geojsonRef.current = toGeojson(visiblePins);
    const src = mapRef.current && mapRef.current.getSource("pins");
    if (src) src.setData(geojsonRef.current);
  }, [visiblePins]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && map.getLayer("pin-selected")) {
      map.setFilter("pin-selected", ["==", ["get", "id"], selectedId || "__none__"]);
    }
  }, [selectedId, styleMode, pins]);

  // ---------- draft pin (tap on a house) ----------
  function clearDraft() {
    if (draftMarkerRef.current) draftMarkerRef.current.remove();
    draftMarkerRef.current = null;
    setDraft(null);
  }

  async function startDraft(lng, lat) {
    const mapboxgl = mapboxRef.current;
    const map = mapRef.current;
    if (!mapboxgl || !map) return;
    if (draftMarkerRef.current) draftMarkerRef.current.remove();
    const el = document.createElement("div");
    el.className = "draft-pin";
    draftMarkerRef.current = new mapboxgl.Marker({ element: el, anchor: "bottom" })
      .setLngLat([lng, lat])
      .addTo(map);
    setSelectedId(null);
    setConfirmDelete(false);
    setDraft({ lng, lat, address: "Finding address…" });
    setSheet("pin");
    const address = await reverseGeocode(lng, lat);
    setDraft((d) => (d && d.lng === lng && d.lat === lat ? { ...d, address } : d));
  }

  function openPin(id) {
    clearDraft();
    setConfirmDelete(false);
    setSelectedId(id);
    setSheet("pin");
  }

  function closeSheet() {
    setSheet(null);
    setSelectedId(null);
    setConfirmDelete(false);
    clearDraft();
  }

  // ---------- pin actions ----------
  function setStatus(status) {
    const now = Date.now();
    if (draft) {
      const pin = {
        id: newId(),
        lng: draft.lng,
        lat: draft.lat,
        address: draft.address,
        status,
        name: "",
        phone: "",
        email: "",
        price: "",
        service: lastServiceRef.current || defaultService(),
        scheduledAt: "",
        notes: "",
        callbackAt: "",
        createdAt: now,
        updatedAt: now,
        history: [{ status, at: now, ...(account && account.user ? { by: account.user.id } : {}) }],
      };
      dirtyRef.current.add(pin.id);
      setPins((cur) => [...cur, pin]);
      clearDraft();
      setSelectedId(pin.id);
      flash(status === "sold" ? "Sold! Hit the neighbors next" : `Saved: ${STATUS_BY_KEY[status].label}`);
      return pin;
    }
    if (!selected) return;
    updatePin(selected.id, {
      status,
      updatedAt: now,
      history: [...(selected.history || []), { status, at: now, ...(account && account.user ? { by: account.user.id } : {}) }],
    });
    flash(`Updated: ${STATUS_BY_KEY[status].label}`);
  }

  // Services this company offers (from onboarding); falls back to all of them.
  const companyServices = offeredServices(account);
  function defaultService() {
    return companyServices.length === 1 ? companyServices[0].key : "";
  }

  async function recheckAddress(pin) {
    flash("Checking the address from GPS…");
    const address = await reverseGeocode(pin.lng, pin.lat);
    updatePin(pin.id, { address });
    flash("Address updated from GPS");
  }

  function updatePin(id, patch) {
    if (patch.service) lastServiceRef.current = patch.service;
    dirtyRef.current.add(id);
    setPins((cur) => cur.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  function deletePin() {
    if (!selected) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const id = selected.id;
    dirtyRef.current.delete(id);
    setPins((cur) => cur.filter((p) => p.id !== id));
    if (accountRef.current && accountRef.current.mode === "cloud") {
      deleteCloud(id).catch(() => flash("Couldn't delete, try again"));
    }
    closeSheet();
    flash("Pin deleted");
  }

  // ---------- buttons ----------
  function recenter() {
    const map = mapRef.current;
    if (userPosRef.current && map) map.flyTo({ center: userPosRef.current, zoom: 18 });
    else if (geoRef.current) geoRef.current.trigger();
  }

  function dropAtMe() {
    if (!userPosRef.current) {
      flash("Waiting for your location…");
      recenter();
      return;
    }
    const [lng, lat] = userPosRef.current;
    mapRef.current.flyTo({ center: [lng, lat], zoom: 18.5 });
    startDraft(lng, lat);
  }

  const [is3d, setIs3d] = useState(true);
  function toggle3d() {
    const map = mapRef.current;
    if (!map) return;
    const next = !is3d;
    setIs3d(next);
    map.easeTo({ pitch: next ? 50 : 0, bearing: next ? map.getBearing() : 0, duration: 800 });
  }

  function toggleStyle() {
    const next = styleMode === "satellite" ? "color" : "satellite";
    setStyleMode(next);
    if (mapRef.current) {
      mapRef.current.setMaxZoom(next === "satellite" ? SAT_MAX_ZOOM : STREET_MAX_ZOOM);
      mapRef.current.setStyle(STYLES[next]);
    }
  }

  function toggleRoute() {
    const map = mapRef.current;
    if (!map) return;
    if (routeOn) {
      routeRef.current = null;
      const src = map.getSource("route");
      if (src) src.setData({ type: "FeatureCollection", features: [] });
      setRouteOn(false);
      return;
    }
    const stops = pins.filter((p) => p.status === "come_back" || p.status === "not_home");
    if (!stops.length) {
      flash("No Come back or Not home doors to route");
      return;
    }
    let cur = userPosRef.current || map.getCenter().toArray();
    const left = stops.map((p) => [p.lng, p.lat]);
    const path = [cur];
    while (left.length) {
      let bi = 0;
      left.forEach((pt, i) => {
        if (distanceM(cur, pt) < distanceM(cur, left[bi])) bi = i;
      });
      cur = left.splice(bi, 1)[0];
      path.push(cur);
    }
    routeRef.current = {
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry: { type: "LineString", coordinates: path }, properties: {} }],
    };
    const src = map.getSource("route");
    if (src) src.setData(routeRef.current);
    setRouteOn(true);
    flash(`Route: ${stops.length} doors to revisit`);
  }

  // ---------- search ----------
  async function runSearch(e) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    const prox = userPosRef.current
      ? `&proximity=${userPosRef.current[0]},${userPosRef.current[1]}`
      : "";
    try {
      const r = await fetch(
        `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}&limit=5${prox}&access_token=${TOKEN}`
      );
      const j = await r.json();
      const list = (j.features || []).map((f) => ({
        id: f.id,
        label: f.properties.full_address || f.properties.name,
        center: f.geometry.coordinates,
      }));
      setResults(list);
      if (!list.length) flash("No results");
    } catch {
      flash("Search failed");
    }
  }

  function goTo(r) {
    setResults([]);
    setQuery(r.label);
    mapRef.current && mapRef.current.flyTo({ center: r.center, zoom: 18 });
  }

  // ---------- stats ----------
  const today = pins.filter((p) => inRange(p.updatedAt, "today"));
  const soldToday = today.filter((p) => p.status === "sold").length;
  const comeBacks = pins
    .filter((p) => p.status === "come_back")
    .sort((a, b) => (a.callbackAt || "z").localeCompare(b.callbackAt || "z"));

  if (!TOKEN) {
    return (
      <div className="no-token">
        <MapPin size={40} />
        <h1>Mapbox token missing</h1>
        <p>
          Add <code>NEXT_PUBLIC_MAPBOX_TOKEN</code> (your <code>pk.</code> token) in Vercel →
          Project → Settings → Environment Variables, then redeploy.
        </p>
      </div>
    );
  }

  const pinInSheet = draft || selected;

  return (
    <div className="screen">
      <div ref={containerRef} className="map" />

      {/* Search */}
      <form className="search light" onSubmit={runSearch}>
        <Search size={20} className="search-icon" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search address, city, neighborhood"
          enterKeyHint="search"
        />
        {query && (
          <button type="button" className="icon-plain" onClick={() => { setQuery(""); setResults([]); }} aria-label="Clear">
            <X size={18} />
          </button>
        )}
        <button type="submit" className="search-btn">Search</button>
      </form>
      {results.length > 0 && (
        <div className="results light">
          {results.map((r) => (
            <button key={r.id} onClick={() => goTo(r)}>
              <MapPin size={16} /> <span>{r.label}</span>
            </button>
          ))}
        </div>
      )}

      {neighborId && pins.find((p) => p.id === neighborId) && mapRef.current && (() => {
        const np = pins.find((p) => p.id === neighborId);
        return (
          <NeighborMode
            map={mapRef.current}
            pin={np}
            pins={pins}
            serviceLabel={SERVICE_BY_KEY[np.service] ? SERVICE_BY_KEY[np.service].label : ""}
            onClose={() => setNeighborId(null)}
            onOpenPin={openPin}
            hidden={!!sheet}
          />
        );
      })()}

      {mapReady && (
        <TerritoryLayer map={mapRef.current} territories={terr.list} drawing={drawPts} visible={terrVisible} myId={account && account.user ? account.user.id : null} />
      )}
      {drawPts !== null && (
        <DrawBar points={drawPts} onUndo={() => setDrawPts((p) => p.slice(0, -1))} onCancel={() => setDrawPts(null)} onFinish={finishDrawing} />
      )}

      {doorQuote && account && (
        <DoorQuote
          account={account}
          pin={pins.find((p) => p.id === doorQuote.id) || doorQuote}
          onClose={() => setDoorQuote(null)}
          onSigned={(patch) => {
            const p = pins.find((x) => x.id === doorQuote.id) || doorQuote;
            const now = Date.now();
            updatePin(p.id, { ...patch, updatedAt: now, history: [...(p.history || []), { status: "sold", at: now, ...(account.user ? { by: account.user.id } : {}) }] });
            flash("Signed! Client and job added");
          }}
        />
      )}

      {/* Left controls */}
      <div className="stack-left">
        <button className="fab glass" onClick={() => router.push("/dashboard")} aria-label="Dashboard">
          <LayoutGrid size={22} />
        </button>
        <button className={`fab glass ${is3d ? "on3d" : ""}`} onClick={toggle3d} aria-label="Toggle 3D">
          <Box size={22} />
        </button>
        <button className="pill glass" onClick={toggleStyle}>
          <Layers size={18} /> {styleMode === "satellite" ? "Street view" : "Satellite"}
        </button>
        <button className="fab glass" onClick={() => setSheet(sheet === "filter" ? null : "filter")} aria-label="Filters">
          <SlidersHorizontal size={22} />
        </button>
        <button className="fab glass" onClick={() => setSheet(sheet === "info" ? null : "info")} aria-label="Legend">
          <Info size={22} />
        </button>
        <button className={`fab glass ${heatOn ? "on heat" : ""}`} onClick={() => { setHeatOn((h) => !h); flash(heatOn ? "Heat map off" : "Heat map: where you sell the most"); }} aria-label="Heat map">
          <Flame size={22} />
        </button>
        {account && account.mode === "cloud" && (
          <button className={`fab glass ${sheet === "terr" ? "on" : ""}`} onClick={() => setSheet(sheet === "terr" ? null : "terr")} aria-label="Territories">
            <Hexagon size={22} />
          </button>
        )}
      </div>

      {/* Right controls */}
      <div className="stack-right">
        <button className="fab glass" onClick={recenter} aria-label="My location">
          <LocateFixed size={22} />
        </button>
        <button className={`fab glass ${routeOn ? "on" : ""}`} onClick={toggleRoute} aria-label="Route">
          <Route size={22} />
        </button>
        <div className="row">
          <button className="leads" onClick={() => setSheet(sheet === "leads" ? null : "leads")}>
            <Sparkles size={18} /> Find Leads
          </button>
          <button className="plus" onClick={dropAtMe} aria-label="Drop pin here">
            <Plus size={30} />
          </button>
        </div>
      </div>

      {toast && <div className="toast glass">{toast}</div>}

      {/* Bottom sheet */}
      <div className={`sheet glass ${sheet ? "open" : ""}`}>
        <div className="grab" />
        <button className="sheet-x icon-plain" onClick={closeSheet} aria-label="Close"><X size={22} /></button>

        {sheet === "pin" && pinInSheet && (
          <div>
            <h2 className="addr">{pinInSheet.address}</h2>
            {selected && (
              <p className="muted">
                <span className="dot" style={{ background: STATUS_BY_KEY[selected.status].color }} />
                {STATUS_BY_KEY[selected.status].label} · {timeAgo(selected.updatedAt)}
              </p>
            )}
            {draft && <p className="muted">How did this door go?</p>}
            {account && account.mode === "cloud" && (
              <button className="dq-open" onClick={() => {
                const p = draft ? setStatus("come_back") : selected;
                if (!p) return;
                setSheet(null);
                setDoorQuote(p);
              }}>
                <FileText size={19} /> <span><b>Quote &amp; sign at the door</b><em>Price it, hand them the phone, they sign</em></span>
              </button>
            )}

            <div className="status-grid" key={draft ? "draft" : selected ? selected.id : "none"}>
              {STATUSES.map((s, i) => {
                const active = selected && selected.status === s.key;
                return (
                  <button
                    key={s.key}
                    className={`status-btn ${active ? "active" : ""}`}
                    style={{ "--c": s.color, animationDelay: `${i * 40}ms` }}
                    onClick={() => setStatus(s.key)}
                  >
                    <span className="st-ico" key={active ? "on" : "off"}>
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d={STATUS_PATHS[s.key]} />
                      </svg>
                    </span>
                    <span className="st-label">{s.label}</span>
                  </button>
                );
              })}
            </div>

            {selected && (
              <>
                {selected.status === "come_back" && (
                  <label className="field">
                    <span><Clock size={14} /> Come back on</span>
                    <input
                      type="datetime-local"
                      value={selected.callbackAt || ""}
                      onChange={(e) => updatePin(selected.id, { callbackAt: e.target.value })}
                    />
                  </label>
                )}
                <div className="field-grid">
                  <label className="field">
                    <span><User size={14} /> Name</span>
                    <input value={selected.name || ""} onChange={(e) => updatePin(selected.id, { name: e.target.value })} placeholder="Homeowner name" autoComplete="off" />
                  </label>
                  <label className="field">
                    <span><Phone size={14} /> Phone</span>
                    <input type="tel" inputMode="tel" value={selected.phone || ""} onChange={(e) => updatePin(selected.id, { phone: e.target.value })} placeholder="Phone number" autoComplete="off" />
                  </label>
                </div>

                <label className="field">
                  <span><MapPin size={14} /> Address</span>
                  <div className="field-with-btn">
                    <input value={selected.address || ""} onChange={(e) => updatePin(selected.id, { address: e.target.value })} placeholder="Street address" autoComplete="off" />
                    <button type="button" className="mini-btn" onClick={() => recheckAddress(selected)} title="Re-check address from GPS">
                      <Crosshair size={16} /> GPS
                    </button>
                  </div>
                  <small className="muted">Double-check this matches the house. GPS: {selected.lat.toFixed(5)}, {selected.lng.toFixed(5)}</small>
                </label>

                <label className="field">
                  <span><Wrench size={14} /> Service</span>
                  <div className="svc-chips">
                    {companyServices.map((sv) => (
                      <button
                        type="button"
                        key={sv.key}
                        className={`svc-chip ${selected.service === sv.key ? "on" : ""}`}
                        onClick={() => updatePin(selected.id, { service: selected.service === sv.key ? "" : sv.key })}
                      >
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={sv.path} /></svg>
                        {sv.label}
                      </button>
                    ))}
                  </div>
                </label>

                <div className="field-grid">
                  <label className="field">
                    <span><DollarSign size={14} /> Price</span>
                    <input type="number" inputMode="decimal" min="0" step="1" value={selected.price ?? ""} onChange={(e) => updatePin(selected.id, { price: e.target.value })} placeholder="0" />
                  </label>
                  <label className="field">
                    <span><CalendarClock size={14} /> Scheduled for</span>
                    <input type="datetime-local" value={selected.scheduledAt || ""} onChange={(e) => updatePin(selected.id, { scheduledAt: e.target.value })} />
                  </label>
                </div>

                {(["sold", "client"].includes(selected.status) || Number(selected.price) > 0) && (
                  <div className="sold-box">
                    <p className="link-title">Linked automatically</p>
                    <div className="link-chips">
                      {["sold", "client"].includes(selected.status) && (
                        <button className={`link-chip ${selected.customerId ? "on" : ""}`} onClick={() => selected.customerId && router.push("/customers")}>
                          {selected.customerId ? <Check size={16} /> : <Loader2 size={16} className="spin" />} Customer
                        </button>
                      )}
                      {["sold", "client"].includes(selected.status) && (
                        <button className={`link-chip ${selected.jobId ? "on" : ""}`} onClick={() => selected.jobId && router.push("/schedule")} disabled={!selected.scheduledAt}>
                          {selected.jobId ? <Check size={16} /> : <CalendarCheck size={16} />}
                          {selected.jobId && selected.scheduledAt
                            ? new Date(selected.scheduledAt).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
                            : selected.scheduledAt ? "Scheduling…" : "Add a date to schedule"}
                        </button>
                      )}
                      {Number(selected.price) > 0 && (
                        <button className={`link-chip ${selected.quoteId ? "on" : ""}`} onClick={() => selected.quoteId && router.push(`/quotes/${selected.quoteId}`)}>
                          {selected.quoteId ? <Check size={16} /> : <Loader2 size={16} className="spin" />} Quote ${Number(selected.price).toLocaleString()}
                        </button>
                      )}
                    </div>
                    {["sold", "client"].includes(selected.status) && (
                      <button className="sold-btn nbr" style={{ width: "100%", marginTop: 10 }} onClick={() => { const id = selected.id; closeSheet(); setNeighborId(id); }}>
                        <UsersRound size={18} /> Hit the neighbors
                      </button>
                    )}
                    {selected.quoteId && selected.status !== "sold" && selected.status !== "client" && (
                      <button className="sold-btn quote" style={{ width: "100%", marginTop: 10 }} onClick={() => router.push(`/quotes/${selected.quoteId}`)}>
                        <FileText size={18} /> Open quote to send it
                      </button>
                    )}
                  </div>
                )}

                <label className="field">
                  <span><Mail size={14} /> Email <em className="opt">optional</em></span>
                  <input type="email" inputMode="email" value={selected.email || ""} onChange={(e) => updatePin(selected.id, { email: e.target.value })} placeholder="name@email.com" autoComplete="off" />
                </label>

                <label className="field">
                  <span>Notes</span>
                  <SuggestText multiline rows={3} value={selected.notes || ""} onChange={(e) => updatePin(selected.id, { notes: e.target.value })} suggestion={PIN_NOTES} />
                </label>

                <h3>Visit history</h3>
                <ul className="history">
                  {[...(selected.history || [])].reverse().map((h, i) => (
                    <li key={i}>
                      <span className="dot" style={{ background: STATUS_BY_KEY[h.status]?.color }} />
                      {STATUS_BY_KEY[h.status]?.label}
                      <span className="muted"> · {new Date(h.at).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>

                <button className={`delete ${confirmDelete ? "confirm" : ""}`} onClick={deletePin}>
                  <Trash2 size={18} /> {confirmDelete ? "Tap again to delete" : "Delete pin"}
                </button>
              </>
            )}
          </div>
        )}

        {sheet === "filter" && (
          <div>
            <h2>Filters</h2>
            <h3>Show</h3>
            <div className="chips">
              {STATUSES.map((s) => {
                const on = statusFilter.includes(s.key);
                return (
                  <button
                    key={s.key}
                    className={`chip ${on ? "on" : ""}`}
                    onClick={() =>
                      setStatusFilter((cur) => (on ? cur.filter((k) => k !== s.key) : [...cur, s.key]))
                    }
                  >
                    <span className="dot" style={{ background: s.color }} /> {s.label}
                    <span className="count">{pins.filter((p) => p.status === s.key).length}</span>
                  </button>
                );
              })}
            </div>
            <h3>Knocked in</h3>
            <div className="seg">
              {RANGES.map((r) => (
                <button key={r.key} className={range === r.key ? "on" : ""} onClick={() => setRange(r.key)}>
                  {r.label}
                </button>
              ))}
            </div>
            <button className="link" onClick={() => { setStatusFilter(ALL_STATUS_KEYS); setRange("all"); }}>
              Reset filters
            </button>
          </div>
        )}

        {sheet === "info" && (
          <div>
            {account && account.company && (
              <p className="muted small">{account.company.name}</p>
            )}
            <h2>Today</h2>
            <div className="stats">
              <div><b>{today.length}</b><span>doors</span></div>
              <div><b>{soldToday}</b><span>sold</span></div>
              <div><b>{today.length ? Math.round((soldToday / today.length) * 100) : 0}%</b><span>close rate</span></div>
            </div>
            <h3>Pin colors</h3>
            <ul className="legend">
              {STATUSES.map((s) => (
                <li key={s.key}><span className="dot big" style={{ background: s.color }} /> {s.label}</li>
              ))}
            </ul>
            <p className="muted small">Tap any house on the map to drop a pin. {account && account.mode === "cloud" ? "Pins are shared live with your whole team." : "Pins are saved on this phone only until team accounts are set up."}</p>
            {(!account || account.mode === "local") && (
              <button
                className="link danger"
                onClick={() => { setPins((cur) => cur.filter((p) => !p.sample)); flash("Sample pins removed"); }}
              >
                Remove sample pins
              </button>
            )}
            {account && account.mode === "cloud" && (
              <button className="team-btn" onClick={() => router.push("/team")}>
                <Users size={18} /> Team &amp; invites
              </button>
            )}
            {account && account.mode === "cloud" && (
              <button
                className="link"
                onClick={async () => { if (await signOutSafely()) router.replace("/login"); }}
              >
                <LogOut size={16} /> Sign out
              </button>
            )}
          </div>
        )}

        {sheet === "terr" && (
          <TerritoryPanel
            account={account}
            territories={terr.list}
            pins={pins}
            onChange={terr.setList}
            onDraw={startDrawing}
            onFly={(t) => { flyToTerritory(t); }}
            visible={terrVisible}
            onToggleVisible={() => setTerrVisible((v) => !v)}
          />
        )}

        {sheet === "leads" && (
          <div>
            <h2>Find Leads</h2>
            <p className="muted">Doors to come back to, soonest first.</p>
            {comeBacks.length === 0 && <p className="empty">No come-backs yet. Mark a door "Come back" and it shows up here.</p>}
            <ul className="leads-list">
              {comeBacks.map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => {
                      mapRef.current && mapRef.current.flyTo({ center: [p.lng, p.lat], zoom: 19 });
                      openPin(p.id);
                    }}
                  >
                    <span className="dot" style={{ background: STATUS_BY_KEY.come_back.color }} />
                    <span className="grow">
                      <b>{p.name || p.address}</b>
                      <span className="muted small">
                        {p.callbackAt ? new Date(p.callbackAt).toLocaleString() : "No time set"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
