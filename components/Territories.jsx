"use client";

import { useEffect, useMemo, useState } from "react";
import { Hexagon, Plus, Undo2, Check, X, Trash2, Loader2, User, Eye, EyeOff } from "lucide-react";
import { supabase } from "@/lib/supabase";

// Territories: areas drawn on the door-to-door map and handed to reps.
export const TERRITORY_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ec4899", "#a855f7", "#14b8a6", "#ef4444", "#eab308"];

export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function centroid(points) {
  const n = points.length || 1;
  return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
}

export function useTerritories(account) {
  const [list, setList] = useState([]);
  const [ready, setReady] = useState(false);
  const cloud = account && account.mode === "cloud" && account.company;
  async function reload() {
    if (!cloud) return;
    const { data, error } = await supabase.from("territories").select("*").order("created_at");
    setReady(!error);
    if (!error) setList(data || []);
  }
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud && account.company.id]);
  return { list, setList, reload, ready };
}

// Draws territories (and the one being drawn) on the map.
export function TerritoryLayer({ map, territories, drawing, visible, myId }) {
  useEffect(() => {
    if (!map) return;
    const feats = visible
      ? territories
          .filter((t) => (t.points || []).length >= 3)
          .map((t) => ({
            type: "Feature",
            properties: { id: t.id, name: t.name, color: t.color, mine: myId && t.rep_id === myId ? 1 : 0 },
            geometry: { type: "Polygon", coordinates: [[...t.points, t.points[0]]] },
          }))
      : [];
    const labels = feats.map((f) => ({ type: "Feature", properties: f.properties, geometry: { type: "Point", coordinates: centroid(f.geometry.coordinates[0].slice(0, -1)) } }));
    const draft = drawing && drawing.length
      ? [
          { type: "Feature", properties: {}, geometry: drawing.length >= 3 ? { type: "Polygon", coordinates: [[...drawing, drawing[0]]] } : { type: "LineString", coordinates: drawing.length === 1 ? [drawing[0], drawing[0]] : drawing } },
          ...drawing.map((p) => ({ type: "Feature", properties: { v: 1 }, geometry: { type: "Point", coordinates: p } })),
        ]
      : [];

    const draw = () => {
      const set = (id, data) => (map.getSource(id) ? map.getSource(id).setData(data) : map.addSource(id, { type: "geojson", data }));
      set("terr", { type: "FeatureCollection", features: feats });
      set("terr-labels", { type: "FeatureCollection", features: labels });
      set("terr-draft", { type: "FeatureCollection", features: draft });
      const before = map.getLayer("clusters") ? "clusters" : undefined;
      if (!map.getLayer("terr-fill")) {
        map.addLayer({ id: "terr-fill", type: "fill", source: "terr", paint: { "fill-color": ["get", "color"], "fill-opacity": ["case", ["==", ["get", "mine"], 1], 0.22, 0.12] } }, before);
        map.addLayer({ id: "terr-line", type: "line", source: "terr", paint: { "line-color": ["get", "color"], "line-width": ["case", ["==", ["get", "mine"], 1], 4, 2.5] } }, before);
        map.addLayer({
          id: "terr-label", type: "symbol", source: "terr-labels",
          layout: { "text-field": ["get", "name"], "text-size": 14, "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"], "text-allow-overlap": false },
          paint: { "text-color": "#ffffff", "text-halo-color": ["get", "color"], "text-halo-width": 2 },
        }, before);
        map.addLayer({ id: "terr-draft-fill", type: "fill", source: "terr-draft", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#facc15", "fill-opacity": 0.18 } });
        map.addLayer({ id: "terr-draft-line", type: "line", source: "terr-draft", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": "#facc15", "line-width": 3, "line-dasharray": [2, 1] } });
        map.addLayer({ id: "terr-draft-pts", type: "circle", source: "terr-draft", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 6, "circle-color": "#facc15", "circle-stroke-width": 2, "circle-stroke-color": "#fff" } });
      }
    };
    draw();
    map.on("style.load", draw);
    return () => map.off("style.load", draw);
  }, [map, territories, drawing, visible, myId]);
  return null;
}

// While drawing: the instructions bar.
export function DrawBar({ points, onUndo, onCancel, onFinish }) {
  return (
    <div className="terr-draw glass">
      <Hexagon size={18} />
      <span>{points.length < 3 ? `Tap the map to mark the corners (${points.length}/3)` : `${points.length} corners. Keep tapping or finish.`}</span>
      <button className="icon-plain" onClick={onUndo} disabled={!points.length} aria-label="Undo last corner"><Undo2 size={18} /></button>
      <button className="icon-plain" onClick={onCancel} aria-label="Cancel"><X size={18} /></button>
      <button className="terr-finish" onClick={onFinish} disabled={points.length < 3}><Check size={16} /> Finish</button>
    </div>
  );
}

// Sheet content: list, rename, recolour, assign, delete.
export function TerritoryPanel({ account, territories, pins, onChange, onDraw, onFly, visible, onToggleVisible }) {
  const role = account && account.profile ? account.profile.role : null;
  const canEdit = !role || role === "owner" || role === "manager";
  const [team, setTeam] = useState([]);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!account || account.mode !== "cloud") return;
    supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id).order("full_name").then(({ data }) => setTeam(data || []));
  }, [account]);

  const stats = useMemo(() => {
    const out = {};
    for (const t of territories) {
      if ((t.points || []).length < 3) continue;
      const inside = pins.filter((p) => pointInPolygon([p.lng, p.lat], t.points));
      out[t.id] = { doors: inside.length, sold: inside.filter((p) => p.status === "sold" || p.status === "client").length };
    }
    return out;
  }, [territories, pins]);

  async function patch(t, fields) {
    setBusy(t.id);
    setErr("");
    onChange(territories.map((x) => (x.id === t.id ? { ...x, ...fields } : x)));
    const { error } = await supabase.from("territories").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", t.id);
    if (error) setErr(error.message);
    setBusy("");
  }
  async function remove(t) {
    if (confirm !== t.id) return setConfirm(t.id);
    setBusy(t.id);
    const { error } = await supabase.from("territories").delete().eq("id", t.id);
    if (error) setErr(error.message);
    else onChange(territories.filter((x) => x.id !== t.id));
    setConfirm(null);
    setBusy("");
  }

  const myId = account && account.user ? account.user.id : null;
  const shown = canEdit ? territories : territories.filter((t) => t.rep_id === myId);

  return (
    <div className="terr-panel">
      <div className="terr-top">
        <h2>Territories</h2>
        <button className="icon-plain" onClick={onToggleVisible} aria-label={visible ? "Hide territories" : "Show territories"}>
          {visible ? <Eye size={20} /> : <EyeOff size={20} />}
        </button>
      </div>
      <p className="muted small">{canEdit ? "Draw areas on the map and give each one to a rep, so nobody knocks the same street twice." : "The areas you've been given to knock."}</p>
      {err && <p className="auth-msg">{err}</p>}
      {shown.length === 0 && <p className="muted small">{canEdit ? "No territories yet." : "You haven't been given a territory yet."}</p>}
      <ul className="terr-list">
        {shown.map((t) => {
          const s = stats[t.id] || { doors: 0, sold: 0 };
          return (
            <li key={t.id} style={{ "--c": t.color }}>
              <div className="terr-row">
                <button className="terr-swatch" onClick={() => onFly(t)} aria-label={`Show ${t.name} on the map`} />
                {canEdit ? (
                  <input className="terr-name" value={t.name} onChange={(e) => onChange(territories.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)))} onBlur={(e) => patch(t, { name: e.target.value.trim() || "Territory" })} />
                ) : (
                  <b className="terr-name">{t.name}</b>
                )}
                {busy === t.id && <Loader2 size={16} className="spin" />}
              </div>
              <p className="terr-stats"><b>{s.doors}</b> doors pinned · <b>{s.sold}</b> sold{s.doors ? ` · ${Math.round((s.sold / s.doors) * 100)}% close rate` : ""}</p>
              {canEdit && (
                <div className="terr-edit">
                  <label className="terr-rep">
                    <User size={14} />
                    <select value={t.rep_id || ""} onChange={(e) => patch(t, { rep_id: e.target.value || null })}>
                      <option value="">Nobody yet</option>
                      {team.map((m) => <option key={m.id} value={m.id}>{m.full_name || "Teammate"}</option>)}
                    </select>
                  </label>
                  <div className="terr-colors">
                    {TERRITORY_COLORS.map((c) => (
                      <button key={c} className={t.color === c ? "on" : ""} style={{ background: c }} onClick={() => patch(t, { color: c })} aria-label="Colour" />
                    ))}
                  </div>
                  <button className={`danger-btn ${confirm === t.id ? "armed" : ""}`} onClick={() => remove(t)}>
                    <Trash2 size={14} /> {confirm === t.id ? "Tap again" : "Delete"}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <button className="primary terr-new" onClick={onDraw}><Plus size={18} /> Draw a territory</button>
      )}
    </div>
  );
}

export async function saveNewTerritory(account, points, count) {
  const row = {
    company_id: account.company.id,
    created_by: account.user.id,
    name: `Territory ${count + 1}`,
    color: TERRITORY_COLORS[count % TERRITORY_COLORS.length],
    points,
  };
  const { data, error } = await supabase.from("territories").insert(row).select().single();
  if (error) throw error;
  return data;
}
