"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Loader2 } from "lucide-react";

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";

// Address box that suggests real addresses as you type (Mapbox). Without a Mapbox
// token it's a normal text box. Suggestions show under the box (not floating), so
// they never get cut off inside a bottom sheet.
export default function AddressInput({ value, onChange, onPick, required, autoFocus, placeholder }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hi, setHi] = useState(-1);
  const typed = useRef(false); // only search after the person types (not for a saved address)
  const ctrl = useRef(null);

  useEffect(() => {
    if (!TOKEN || !typed.current) return;
    const q = (value || "").trim();
    if (q.length < 3) { setList([]); setOpen(false); return; }
    const t = setTimeout(async () => {
      if (ctrl.current) ctrl.current.abort();
      const c = new AbortController();
      ctrl.current = c;
      setBusy(true);
      try {
        const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json` +
          `?access_token=${TOKEN}&autocomplete=true&types=address&country=ca,us&limit=5&proximity=ip&language=en`;
        const r = await fetch(url, { signal: c.signal });
        const j = await r.json();
        const feats = (j.features || []).map((f) => ({ id: f.id, text: f.place_name, center: f.center }));
        setList(feats);
        setOpen(feats.length > 0);
        setHi(-1);
      } catch (e) {
        if (e.name !== "AbortError") setList([]);
      } finally {
        if (ctrl.current === c) setBusy(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [value]);

  function pick(s) {
    typed.current = false;
    onChange(s.text);
    if (onPick) onPick({ address: s.text, lng: s.center ? s.center[0] : null, lat: s.center ? s.center[1] : null });
    setOpen(false);
    setList([]);
  }

  function onKey(e) {
    if (!open || list.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter" && hi >= 0) { e.preventDefault(); pick(list[hi]); }
    else if (e.key === "Escape") setOpen(false);
  }

  return (
    <div className="addr">
      <div className="addr-box">
        <input
          value={value || ""}
          onChange={(e) => { typed.current = true; onChange(e.target.value); }}
          onKeyDown={onKey}
          onFocus={() => list.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          required={required}
          autoFocus={autoFocus}
          placeholder={placeholder || "Start typing an address"}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
        />
        {busy && <Loader2 size={16} className="spin addr-spin" />}
      </div>
      {open && (
        <ul className="addr-list" role="listbox">
          {list.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === hi}>
              <button type="button" className={i === hi ? "hi" : ""} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)}>
                <MapPin size={15} /> <span>{s.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
