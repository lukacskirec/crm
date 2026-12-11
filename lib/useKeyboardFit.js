"use client";
import { useEffect, useState } from "react";

// For bottom sheets with a text box: the iPhone keyboard covers the bottom of the screen, so while it's open
// the overlay is fitted to the part of the screen you can still see and the sheet sits right above the keyboard.
// Spread the result on the .dash-overlay: <div className="dash-overlay" style={useKeyboardFit()}>
export default function useKeyboardFit() {
  const [style, setStyle] = useState(undefined);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const fit = () => {
      const kb = window.innerHeight - vv.height - vv.offsetTop;
      setStyle(kb > 80 ? { top: `${vv.offsetTop}px`, bottom: "auto", height: `${vv.height}px`, "--sheet-max": `${Math.round(vv.height - 12)}px` } : undefined);
    };
    fit();
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);
  return style;
}
