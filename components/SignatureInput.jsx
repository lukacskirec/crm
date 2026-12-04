"use client";

import { useEffect, useState } from "react";
import { PenLine, Type } from "lucide-react";
import { SignaturePad } from "@/components/PublicQuote";

// Draw a signature with a finger, or type your name and it's written in a signature style.
export default function SignatureInput({ name, onChange, light = true }) {
  const [mode, setMode] = useState("draw");
  const [typed, setTyped] = useState("");

  // typed signature → PNG
  useEffect(() => {
    if (mode !== "type") return;
    const text = (typed || name || "").trim();
    if (!text) { onChange(""); return; }
    const cv = document.createElement("canvas");
    cv.width = 900; cv.height = 240;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#0f172a";
    let size = 96;
    const font = (s) => `italic ${s}px "Segoe Script", "Brush Script MT", "Snell Roundhand", "Apple Chancery", cursive`;
    ctx.font = font(size);
    while (ctx.measureText(text).width > 840 && size > 30) { size -= 4; ctx.font = font(size); }
    ctx.textBaseline = "middle";
    ctx.fillText(text, 30, 125);
    onChange(cv.toDataURL("image/png"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, typed, name]);

  return (
    <div className={`sig-input${light ? " light" : ""}`}>
      <div className="sig-tabs">
        <button type="button" className={mode === "draw" ? "on" : ""} onClick={() => { setMode("draw"); onChange(""); }}><PenLine size={14} /> Draw</button>
        <button type="button" className={mode === "type" ? "on" : ""} onClick={() => setMode("type")}><Type size={14} /> Type</button>
      </div>
      {mode === "draw" ? <SignaturePad onChange={onChange} /> : (
        <div className="sig-typed">
          <input value={typed || name || ""} onChange={(e) => setTyped(e.target.value)} placeholder="Type your full name" aria-label="Type your signature" />
          <p className="sig-preview">{typed || name || "Your signature"}</p>
        </div>
      )}
    </div>
  );
}
