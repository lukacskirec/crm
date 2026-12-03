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

  if (isPublic || !theme) return null;
  return <ThemeBackdrop theme={theme} />;
}
