"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Sparkles, SpellCheck2, Loader2, Check, X, Undo2, Settings } from "lucide-react";
import { useAccount, isManager } from "@/components/AppShell";
import { aiStatus, aiCall, TONES, AI_REASON } from "@/lib/ai";

// Under a text box: ✨ Rewrite (Professional / Friendly / Casual / Firm / Shorter) and Fix spelling.
// The tones open inline (never a floating menu that a card can hide). Every outcome says something.
export default function TextTools({ value, onChange, compact = false }) {
  const account = useAccount();
  const [st, setSt] = useState(null); // { ok, reason }
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");
  const [undo, setUndo] = useState(null);
  const undoTimer = useRef(null);

  useEffect(() => { aiStatus(account).then(setSt); }, [account]);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const empty = !value || !value.trim();
  const off = st && !st.ok;

  async function run(body, label) {
    setOpen(false);
    if (empty) return setErr("There's no text to rewrite yet. Type something first.");
    let s = st;
    if (!s) { setBusy(label); s = await aiStatus(account); setSt(s); setBusy(""); } // still checking: wait, don't guess
    if (!s.ok) return setErr(AI_REASON[s.reason] || AI_REASON.offline);
    setBusy(label);
    setErr("");
    const res = await aiCall({ ...body, text: value });
    setBusy("");
    if (res.error) return setErr(res.error);
    if (!res.text.trim()) return setErr("The AI didn't send anything back. Try again.");
    if (res.text.trim() === value.trim()) return setErr(label === "spelling" ? "No spelling mistakes found." : "It already reads that way. Nothing to change.");
    setResult({ text: res.text, label });
  }
  function use() {
    const before = value;
    onChange(result.text);
    setResult(null);
    setUndo(before);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 8000);
  }

  return (
    <div className={`tt${compact ? " compact" : ""}`}>
      {!result && (
        <div className={`tt-row${off ? " off" : ""}`}>
          <button type="button" className={`tt-btn${open ? " on" : ""}`} onClick={() => (off ? run({}, "x") : setOpen((v) => !v))} disabled={!!busy} aria-expanded={open}>
            {busy && busy !== "spelling" ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} {busy && busy !== "spelling" ? `Rewriting${busy !== "x" ? ` (${busy})` : ""}…` : "Rewrite"}
          </button>
          <button type="button" className="tt-btn" onClick={() => run({ action: "spelling" }, "spelling")} disabled={!!busy}>
            {busy === "spelling" ? <><Loader2 size={13} className="spin" /> Checking…</> : <><SpellCheck2 size={13} /> Fix spelling</>}
          </button>
          {off && (isManager(account)
            ? <Link className="tt-setup" href="/settings#ai"><Settings size={12} /> Set up AI</Link>
            : <span className="tt-note">AI not switched on yet</span>)}
          {undo !== null && <button type="button" className="tt-btn" onClick={() => { onChange(undo); setUndo(null); }}><Undo2 size={13} /> Undo</button>}
        </div>
      )}
      {open && !result && (
        <div className="tt-tones" role="group" aria-label="Rewrite as">
          {TONES.map((t) => <button type="button" key={t.key} onClick={() => run({ action: "rewrite", tone: t.key }, t.label)}>{t.label}</button>)}
          <button type="button" className="tt-x" onClick={() => setOpen(false)} aria-label="Close"><X size={14} /></button>
        </div>
      )}
      {err && <p className="tt-err" role="status">{err}</p>}
      {result && (
        <div className="tt-result">
          <span className="tt-label">{result.label === "spelling" ? "Spelling fixed" : `${result.label} version`}</span>
          <p>{result.text}</p>
          <div className="tt-actions">
            <button type="button" className="primary-sm" onClick={use}><Check size={15} /> Use this</button>
            <button type="button" className="ghost-sm" onClick={() => setResult(null)}><X size={15} /> Keep original</button>
          </div>
        </div>
      )}
    </div>
  );
}
