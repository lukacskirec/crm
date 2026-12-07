"use client";

import { useEffect } from "react";

// On phones, the on-screen keyboard pushes fixed bars (Review & send, the bottom menu) up on top of what you're typing.
// While you're typing in a text box, <html> gets the "kb-open" class and globals.css hides those bars.
// They come back as soon as you tap out of the box or close the keyboard.
const NO_KEYBOARD = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "color", "range", "image", "hidden", "date", "time", "datetime-local", "month", "week"]);
const typing = (el) => !!el && (el.tagName === "TEXTAREA" || el.isContentEditable
  || (el.tagName === "INPUT" && !NO_KEYBOARD.has((el.getAttribute("type") || "text").toLowerCase()) && !el.readOnly && !el.disabled));

export default function KeyboardWatch() {
  useEffect(() => {
    const touch = "ontouchstart" in window || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    if (!touch) return;
    const root = document.documentElement;
    const vv = window.visualViewport;
    let base = vv ? vv.height : window.innerHeight;
    let t = null;
    let wasShrunk = false;
    const update = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (!typing(document.activeElement)) { wasShrunk = false; root.classList.remove("kb-open"); return; }
        // still in a text box: hide the bars, unless the keyboard was open and has since been closed
        // (Android back button / iPhone "Done" can close it without leaving the box)
        const shrunk = !!vv && vv.height < base * 0.8;
        if (shrunk) wasShrunk = true;
        root.classList.toggle("kb-open", !(wasShrunk && !shrunk));
      }, 80);
    };
    const onFocus = () => {
      if (typing(document.activeElement)) { wasShrunk = false; root.classList.add("kb-open"); } // hide straight away
      update();
    };
    const onResize = () => { if (vv && !typing(document.activeElement)) base = Math.max(base, vv.height); update(); };
    const onRotate = () => { setTimeout(() => { if (!typing(document.activeElement)) base = vv ? vv.height : window.innerHeight; update(); }, 400); };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", update);
    if (vv) vv.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onRotate);
    return () => {
      clearTimeout(t);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", update);
      if (vv) vv.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onRotate);
      root.classList.remove("kb-open");
    };
  }, []);
  return null;
}
