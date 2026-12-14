"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import { applyTheme, lastTheme, loadSettings, THEME_EVENT } from "@/lib/settings";
import { PUBLIC_PATH } from "@/lib/themes";
import ThemeBackdrop from "@/components/ThemeBackdrop";

// Mounted once in app/layout.js, so the chosen theme covers EVERY screen: dashboard, sidebar
// pages, the door-to-door map, sign-in, onboarding, join, reset password, settings, live map.
// The <head> script already painted the saved theme before this loads; this keeps it in step.
export default function ThemeRoot() {
  const pathname = usePathname() || "";
  const isPublic = PUBLIC_PATH.test(pathname); // the customer's quote page keeps the default look
  const [theme, setTheme] = useState(null);

  // Start from what's saved on this device.
  useEffect(() => {
    setTheme(lastTheme());
    const onTheme = (e) => setTheme(e.detail.theme);
    // Another tab changed it: apply here too.
    const onStorage = (e) => {
      if (e.key === "last_theme" && e.newValue) applyTheme(e.newValue, { remember: false });
    };
    window.addEventListener(THEME_EVENT, onTheme);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(THEME_EVENT, onTheme);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // Re-apply on every page change (handles going to and from the customer quote page).
  useEffect(() => {
    applyTheme(lastTheme(), { remember: false });
  }, [pathname]);

  // After sign-in, the account's theme wins (so it follows the person to a new phone).
  // Signing out keeps whatever this device last used.
  useEffect(() => {
    if (!hasSupabase) return;
    let alive = true;
    async function fromAccount() {
      const acc = await getAccount();
      if (!alive || !acc.user) return;
      const s = await loadSettings(acc.user.id);
      if (alive && s && s.theme) applyTheme(s.theme);
    }
    fromAccount();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") setTimeout(fromAccount, 0);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Cards light up where the pointer is (like the website). One listener for the whole app.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia("(hover: hover)").matches) return;
    let last = null, raf = 0, ev = null;
    const tick = () => {
      raf = 0;
      const card = ev.target instanceof Element ? ev.target.closest(".panel, .dash-card, .crows li, .cw-glow") : null;
      if (last && last !== card) last.style.removeProperty("--mx");
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${ev.clientX - r.left}px`);
        card.style.setProperty("--my", `${ev.clientY - r.top}px`);
      }
      last = card;
    };
    const onMove = (e) => { ev = e; if (!raf) raf = requestAnimationFrame(tick); };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(raf); };
  }, []);

  if (isPublic || !theme) return null;
  return <ThemeBackdrop theme={theme} />;
}
