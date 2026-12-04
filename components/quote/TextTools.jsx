"use client";

import { useEffect, useState } from "react";
import { Sparkles, SpellCheck2, Loader2, Check, X, ChevronDown } from "lucide-react";
import { useAccount } from "@/components/AppShell";
import { aiReady, aiCall, TONES } from "@/lib/ai";

// Under a text box: ✨ Rewrite (Professional / Friendly / Casual / Firm / Shorter) and Fix spelling.
// Shows the suggestion with "Use it" / "Keep mine". Until the AI key is added, says so.
export default function TextTools({ value, onChange, compact = false }) {
  const account = useAccount();
  const [ok, setOk] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => { aiReady(account).then(setOk); }, [account]);
  if (!value || !value.trim()) return null;

  async function run(body, label) {
    if (!ok) { setErr("AI isn't set up yet. Ask the owner to add the AI key (docs/AI_SETUP.md)."); return; }
    setBusy(label);
    setErr("");
    setOpen(false);
    const res = await aiCall({ ...body, text: value });
    setBusy("");
    if (res.error) return setErr(res.error);
    if (res.text.trim() === value.trim()) return setErr(label === "spelling" ? "No spelling mistakes found." : "Nothing to change.");
    setResult({ text: res.text, label });
  }

  return (
    <div className={`tt${compact ? " compact" : ""}`}>
      {!result && (
        <div className="tt-row">
          <div className="tt-menu">
            <button type="button" className="tt-btn" onClick={() => setOpen((v) => !v)} disabled={!!busy} aria-expanded={open}>
              {busy && busy !== "spelling" ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} Rewrite <ChevronDown size={12} />
            </button>
            {open && (
              <div className="tt-pop">
                {TONES.map((t) => <button type="button" key={t.key} onClick={() => run({ action: "rewrite", tone: t.key }, t.label)}>{t.label}</button>)}
              </div>
            )}
          </div>
          <button type="button" className="tt-btn" onClick={() => run({ action: "spelling" }, "spelling")} disabled={!!busy}>
            {busy === "spelling" ? <Loader2 size={13} className="spin" /> : <SpellCheck2 size={13} />} Fix spelling
          </button>
          {ok === false && !err && <span className="tt-note">AI not set up</span>}
        </div>
      )}
      {err && <p className="tt-err">{err}</p>}
      {result && (
        <div className="tt-result">
          <span className="tt-label">{result.label === "spelling" ? "Spelling fixed" : `${result.label} version`}</span>
          <p>{result.text}</p>
          <div className="tt-actions">
            <button type="button" className="primary-sm" onClick={() => { onChange(result.text); setResult(null); }}><Check size={15} /> Use it</button>
            <button type="button" className="ghost-sm" onClick={() => setResult(null)}><X size={15} /> Keep mine</button>
          </div>
        </div>
      )}
    </div>
  );
}
