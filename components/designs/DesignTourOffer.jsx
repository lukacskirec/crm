"use client";

import { useEffect, useState } from "react";
import { PlayCircle, X } from "lucide-react";
import { useTour } from "@/components/tour/Tour";

// First visit to Design Studio (kind "list") or to a design (kind "editor"): offer the short tour once.
// "Not now" or finishing it hides it for good (saved with the person's tours); ? replays it any time.
export default function DesignTourOffer({ kind }) {
  const { start, state, ready, running, dismiss, stepsFor } = useTour();
  const id = kind === "editor" ? "topic-design-editor" : "topic-designs";
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!ready || running || !state) return setShow(false);
    const done = (state.finished && state.finished[id]) || (state.dismissed && state.dismissed[id]);
    // let the page settle first so the card doesn't flash on a quick visit
    const t = setTimeout(() => setShow(!done && stepsFor(id).length > 0), 900);
    return () => clearTimeout(t);
  }, [ready, running, state, id, stepsFor]);
  if (!show) return null;
  const go = () => {
    setShow(false);
    const steps = stepsFor(id).filter((s) => s.page === "designs");
    dismiss(id); // offered once; it's on ? from now on
    start(id, { steps });
  };
  return (
    <div className="dto glass" role="region" aria-label="Design Studio tour">
      <PlayCircle size={22} />
      <div className="grow">
        <b>{kind === "editor" ? "First design? Take the 1-minute tour" : "New to Design Studio? Take the 1-minute tour"}</b>
        <span className="muted small">{kind === "editor" ? "Heads, pipes, valve boxes, the AI render and the plan sheet, on this screen." : "Where designs live, starting one, and finding them again."}</span>
      </div>
      <button className="primary-sm" onClick={go} data-act="tour-start">Start</button>
      <button className="icon-plain" aria-label="Not now" onClick={() => { setShow(false); dismiss(id); }}><X size={18} /></button>
    </div>
  );
}
