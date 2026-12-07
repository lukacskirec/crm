"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Navigation, Maximize2, LocateFixed, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { timeAgo } from "@/lib/statuses";
import { loadLiveData, jobWhen, JOB_COLORS, STALE_MIN } from "@/lib/livemap";
import { setupMsg } from "@/lib/dbUpdates";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
const DEFAULT_CENTER = [-79.42, 43.95]; // York Region / GTA
const REFRESH_MS = 30000;

// Build DOM without innerHTML so names and addresses can't inject anything.
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function jobPopup(j) {
  const box = el("div", "lm-pop");
  box.append(el("b", null, j.customer_name || "Job"));
  if (j.address) box.append(el("span", null, j.address));
  box.append(el("span", null, jobWhen(j)));
  if (j.crewNames) box.append(el("span", null, `Crew: ${j.crewNames}`));
  const st = el("span", `lm-pop-status st-${j.status}`, j.status === "in_progress" ? "In progress" : "Scheduled");
  box.append(st);
  const a = el("a", "lm-pop-link", "Open job →");
  a.href = `/jobs/${j.id}`;
  box.append(a);
  return box;
}

function crewPopup(c) {
  const box = el("div", "lm-pop");
  box.append(el("b", null, c.name));
  box.append(el("span", `lm-pop-status ${c.status === "lunch" ? "st-lunch" : "st-working"}`, c.status === "lunch" ? "On lunch" : "Working"));
  box.append(el("span", null, `Last seen ${timeAgo(c.loc.at)}`));
  box.append(el("span", null, c.jobToday ? `Today: ${c.jobToday}` : "No job assigned today"));
  return box;
}

export default function LiveMap({ account, compact = false, editing = false }) {
  const router = useRouter();
  const wrapRef = useRef(null);
  const mapRef = useRef(null);
  const glRef = useRef(null);
  const markers = useRef(new Map()); // key -> { marker, sig }
  const userMoved = useRef(false);
  const fitted = useRef(false);
  const dataRef = useRef(null);
  const [range, setRange] = useState("upcoming"); // which booked jobs show as pins
  const rangeRef = useRef("upcoming");
  rangeRef.current = range;
  const [data, setData] = useState(null);
  const [ready, setReady] = useState(false);

  // ---------- data: load, refresh every 30 s, and live on crew position changes ----------
  useEffect(() => {
    if (!account) return;
    let alive = true;
    let timer = null;
    const load = async () => {
      const d = await loadLiveData(account, rangeRef.current);
      if (alive) setData(d);
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 800);
    };
    load();
    const iv = setInterval(load, REFRESH_MS);
    let channel = null;
    if (supabase && account.mode === "cloud") {
      channel = supabase
        .channel(`crew-locations-${Math.random().toString(36).slice(2)}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "crew_locations" }, soon)
        .subscribe();
    }
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(iv);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) supabase.removeChannel(channel);
    };
  }, [account, range]);

  // ---------- map ----------
  useEffect(() => {
    if (!TOKEN || !wrapRef.current) return;
    let map;
    let ro;
    let cancelled = false;
    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled) return;
      glRef.current = mapboxgl;
      mapboxgl.accessToken = TOKEN;
      map = new mapboxgl.Map({
        container: wrapRef.current,
        style: "mapbox://styles/mapbox/dark-v11",
        center: DEFAULT_CENTER,
        zoom: 9,
        attributionControl: false,
        cooperativeGestures: compact, // on the dashboard, one finger scrolls the page
      });
      map.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-right");
      const mark = (e) => { if (e.originalEvent) userMoved.current = true; };
      map.on("dragstart", mark);
      map.on("zoomstart", mark);
      map.on("load", () => setReady(true));
      mapRef.current = map;
      ro = new ResizeObserver(() => map.resize());
      ro.observe(wrapRef.current);
    })();
    return () => {
      cancelled = true;
      if (ro) ro.disconnect();
      markers.current.forEach((m) => m.marker.remove());
      markers.current.clear();
      if (map) map.remove();
      mapRef.current = null;
    };
  }, [compact]);

  // Lock the map while the dashboard is being rearranged so it doesn't steal drags.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const handlers = ["dragPan", "scrollZoom", "boxZoom", "dragRotate", "keyboard", "doubleClickZoom", "touchZoomRotate"];
    for (const h of handlers) {
      if (!map[h]) continue;
      if (editing) map[h].disable();
      else if (!(compact && h === "dragRotate")) map[h].enable();
    }
  }, [editing, ready, compact]);

  function fit(animate) {
    const map = mapRef.current;
    const gl = glRef.current;
    const d = dataRef.current;
    if (!map || !gl || !d) return;
    const pts = [...d.jobs.filter((j) => j.coord).map((j) => j.coord), ...d.crew.map((c) => c.loc.coord)];
    if (!pts.length) return;
    if (pts.length === 1) {
      map.easeTo({ center: pts[0], zoom: 13, offset: [0, 8], duration: animate ? 600 : 0 });
      return;
    }
    const b = new gl.LngLatBounds(pts[0], pts[0]);
    pts.forEach((p) => b.extend(p));
    // leave room for the title bar on top and the chips at the bottom
    const pad = compact ? { top: 76, bottom: 64, left: 36, right: 36 } : { top: 110, bottom: 90, left: 60, right: 60 };
    map.fitBounds(b, { padding: pad, maxZoom: 14, duration: animate ? 600 : 0 });
  }

  // ---------- draw markers whenever data changes ----------
  useEffect(() => {
    dataRef.current = data;
    const map = mapRef.current;
    const gl = glRef.current;
    if (!map || !gl || !ready || !data) return;
    const seen = new Set();
    const crewNames = Object.fromEntries([...data.crew, ...data.locationOff].map((c) => [c.id, c.name]));

    const upsert = (key, sig, coord, build, popup) => {
      seen.add(key);
      const prev = markers.current.get(key);
      if (prev && prev.sig === sig) {
        prev.marker.setLngLat(coord);
        return;
      }
      if (prev) prev.marker.remove();
      const marker = new gl.Marker({ element: build(), anchor: "center" })
        .setLngLat(coord)
        .setPopup(new gl.Popup({ offset: 18, closeButton: true, maxWidth: "260px" }).setDOMContent(popup()))
        .addTo(map);
      markers.current.set(key, { marker, sig });
    };

    for (const j of data.jobs) {
      if (!j.coord) continue;
      const names = (j.crew_ids || []).map((id) => crewNames[id]).filter(Boolean).join(", ");
      const job = { ...j, crewNames: names };
      const label = `${(j.customer_name || "Job").split(" ")[0]} · ${jobWhen(j).replace("Today · ", "")}`;
      upsert(`job:${j.id}`, `${j.status}|${label}|${names}|${j.address}`, j.coord, () => {
        const m = el("div", "lm-job");
        m.style.setProperty("--c", JOB_COLORS[j.status] || "#3b82f6");
        m.append(el("span", "lm-job-dot"));
        if (!compact || data.jobs.length <= 12) m.append(el("span", "lm-job-label", label));
        m.setAttribute("aria-label", `Job: ${j.customer_name || "Job"}`);
        return m;
      }, () => jobPopup(job));
    }

    for (const c of data.crew) {
      const stale = Date.now() - c.loc.at > STALE_MIN * 60000;
      upsert(`crew:${c.id}`, `${c.status}|${stale}|${c.name}|${c.jobToday}|${Math.floor(c.loc.at / 60000)}`, c.loc.coord, () => {
        const m = el("div", `lm-crew ${c.status === "lunch" ? "lunch" : "working"} ${stale ? "stale" : ""}`);
        m.append(el("span", null, (c.name || "?").slice(0, 1).toUpperCase()));
        m.setAttribute("aria-label", `${c.name}, ${c.status === "lunch" ? "on lunch" : "working"}`);
        return m;
      }, () => crewPopup(c));
    }

    for (const [key, m] of markers.current) {
      if (!seen.has(key)) {
        m.marker.remove();
        markers.current.delete(key);
      }
    }
    if (!fitted.current || !userMoved.current) {
      fit(fitted.current);
      fitted.current = true;
    }
  }, [data, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = { onPointerDown: (e) => e.stopPropagation(), onClick: (e) => e.stopPropagation() };
  const jobsShown = data ? data.jobs.length : 0;
  const crewShown = data ? data.crew.length + data.locationOff.length : 0;

  return (
    <div className={`lm ${compact ? "lm-compact" : "lm-full"}`}>
      {TOKEN ? <div ref={wrapRef} className="lm-map" /> : (
        <div className="lm-map lm-nokey"><span className="muted small">Add a Mapbox key (NEXT_PUBLIC_MAPBOX_TOKEN) to see the map.</span></div>
      )}

      <div className="lm-top">
        <div className="lm-title">
          <Navigation size={15} /> <b>Live map</b>
          <span className="lm-live"><i /> Live</span>
        </div>
        <div className="lm-actions">
          <button className="lm-btn w-ctl" {...stop} onClick={(e) => { e.stopPropagation(); userMoved.current = false; fit(true); }} aria-label="Re-center the map">
            <LocateFixed size={17} />
          </button>
          {compact && (
            <button className="lm-btn w-ctl" {...stop} onClick={(e) => { e.stopPropagation(); router.push("/live-map"); }} aria-label="Open full-screen map">
              <Maximize2 size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="lm-bottom">
        {!data ? (
          <span className="lm-chip"><Loader2 size={13} className="spin" /> Loading…</span>
        ) : (
          <>
            <span className="lm-chip lm-range" {...stop}>
              {[["today", "Today"], ["week", "This week"], ["upcoming", "All upcoming"]].map(([k, l]) => (
                <button key={k} className={range === k ? "on" : ""} onClick={(e) => { e.stopPropagation(); setRange(k); }}>{l}</button>
              ))}
            </span>
            <span className="lm-chip"><i style={{ background: JOB_COLORS.scheduled }} /> {jobsShown} {jobsShown === 1 ? "job" : "jobs"}<i style={{ background: JOB_COLORS.in_progress, marginLeft: 6 }} /> in progress</span>
            <span className="lm-chip"><i className="crew" /> {crewShown} on the clock</span>
            {data.locationOff.length > 0 && (
              <span className="lm-chip off" title={data.locationOff.map((c) => c.name).join(", ")}>
                📍 Location off: {data.locationOff.map((c) => c.name.split(" ")[0]).join(", ")}
              </span>
            )}
            {data.unplaced > 0 && <span className="lm-chip off">{data.unplaced} not on the map (no address found)</span>}
            {data.missingSql && <span className="lm-chip off">{setupMsg("010")}</span>}
          </>
        )}
      </div>
    </div>
  );
}
