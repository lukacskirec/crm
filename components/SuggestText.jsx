"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";

// A text box whose grey example can be USED: swipe right across it, press Tab or → on a computer,
// or tap "Use suggestion". Only while the box is empty, so nothing you've typed is ever replaced.
// Drop-in for <input>/<textarea>: same props, plus
//   suggestion — the example text (shown grey, filled in when used)
//   multiline  — render a textarea (grows with its text when autoGrow)
//   chip       — "always" (default) | "focus" (only while the box is focused, for long lists) | "never"
// onChange is called the normal way: onChange(event), with event.target.value set.
export default function SuggestText({ suggestion = "", placeholder, multiline = false, autoGrow = false, chip = "always", value, onChange, onFocus, onBlur, onKeyDown, className = "", disabled, rows, ...rest }) {
  const ref = useRef(null);
  const touch = useRef(null);
  const [focused, setFocused] = useState(false);
  const empty = !String(value ?? "").length;
  const can = !!suggestion && empty && !disabled;

  function use() {
    if (!can) return;
    onChange && onChange({ target: { value: suggestion }, currentTarget: { value: suggestion } });
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) { el.focus(); try { el.setSelectionRange(suggestion.length, suggestion.length); } catch { /* not all inputs */ } }
    });
  }
  // grow the textarea to fit its text
  useEffect(() => {
    if (!multiline || !autoGrow || !ref.current) return;
    const el = ref.current;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 320)}px`;
  }, [value, multiline, autoGrow]);

  const handlers = {
    onTouchStart: (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; },
    onTouchEnd: (e) => {
      const s = touch.current; touch.current = null;
      if (!s || !can) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x, dy = Math.abs(t.clientY - s.y);
      if (dx > 50 && dy < 40) { e.preventDefault(); use(); } // swipe right
    },
    onKeyDown: (e) => {
      if (can && (e.key === "Tab" && !e.shiftKey || e.key === "ArrowRight")) { e.preventDefault(); use(); return; }
      onKeyDown && onKeyDown(e);
    },
    onFocus: (e) => { setFocused(true); onFocus && onFocus(e); },
    onBlur: (e) => { setTimeout(() => setFocused(false), 150); onBlur && onBlur(e); },
  };
  const showChip = can && (chip === "always" || (chip === "focus" && focused));
  const Tag = multiline ? "textarea" : "input";

  return (
    <span className={`sg${showChip ? " sg-has" : ""}`}>
      <Tag ref={ref} value={value ?? ""} onChange={onChange} disabled={disabled} placeholder={suggestion || placeholder}
        rows={multiline ? rows || 3 : undefined} className={className} {...rest} {...handlers} />
      {showChip && (
        <button type="button" className="sg-chip" onMouseDown={(e) => e.preventDefault()} onClick={use} aria-label={`Use suggestion: ${suggestion}`}>
          <Sparkles size={13} /> Use suggestion <small>or swipe →</small>
        </button>
      )}
    </span>
  );
}
