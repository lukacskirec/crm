// Copy text that works everywhere: the clipboard API when the browser allows it, otherwise the older
// select-and-copy way (works in home-screen apps and in-app browsers that block the clipboard API).
export async function copyText(text) {
  const t = String(text ?? "");
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(t); return true; }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = t;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
    document.body.appendChild(ta);
    const sel = document.getSelection();
    const prev = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, t.length); // iPhone
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (prev && sel) { sel.removeAllRanges(); sel.addRange(prev); }
    return !!ok;
  } catch {
    return false;
  }
}

// the phone's share sheet (Messages, WhatsApp, email…), when there is one
export const canShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";
export async function shareText({ title, text, url }) {
  try { await navigator.share({ title, text, url }); return true; } catch { return false; }
}
