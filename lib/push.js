// Web push: let this phone/computer get Crewly notifications even when the app is closed.
import { supabase } from "@/lib/supabase";

export function pushSupport() {
  if (typeof window === "undefined") return { ok: false, why: "" };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    return { ok: false, why: ios && !standalone ? "ios-install" : "unsupported" };
  }
  return { ok: true };
}

const b64ToBytes = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
};

export async function pushState() {
  const sup = pushSupport();
  if (!sup.ok) return { ...sup, on: false };
  if (Notification.permission === "denied") return { ok: true, on: false, blocked: true };
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  return { ok: true, on: !!sub && Notification.permission === "granted" };
}

export async function enablePush(account) {
  const { data: key, error } = await supabase.rpc("get_push_public_key");
  if (error) return /get_push_public_key|schema cache/.test(error.message) ? "Notifications need a quick database update (064)." : error.message;
  if (!key) return "Notifications aren't switched on for Crewly yet. Ask Lukacs or Brock to finish the setup (docs/PUSH_SETUP.md).";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "Notifications were blocked. Allow them for this site in your phone or browser settings.";
  const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const j = sub.toJSON();
  const { error: e2 } = await supabase.from("push_subscriptions").upsert({
    user_id: account.user.id,
    company_id: account.company ? account.company.id : null,
    endpoint: j.endpoint,
    p256dh: j.keys.p256dh,
    auth: j.keys.auth,
    user_agent: navigator.userAgent.slice(0, 300),
  }, { onConflict: "endpoint" });
  if (e2) return e2.message;
  await supabase.rpc("push_test");
  return null;
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  }
}
