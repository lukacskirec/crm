// push-send: delivers queued notifications (push_queue) to people's phones and computers.
// Called by the database straight away when a notification is made, and every minute by pg_cron (068).
// Only the database can call it: it must send the x-push-secret that push-setup made.
// Respects each person's quiet hours (notify_prefs). Tests always go through.
// Deploy with: supabase functions deploy push-send
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// the server key: new-style secret key if the project has one, otherwise the old service role key
// (this project's old service role key is retired, so the new one must come first, as in passkey)
function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const first = Object.values(keys)[0];
    if (typeof first === "string" && first) return first;
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// minutes since midnight where that person is
function localMinutes(tz: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return h * 60 + m;
  } catch { return localMinutes("America/Toronto"); }
}
const mins = (t: string | undefined, d: number) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : d; };
function isQuiet(prefs: Record<string, any>, tz: string, topic: string) {
  const q = prefs && prefs.quiet;
  if (!q || !q.on || topic === "test") return false;
  if (topic === "booking" && q.bookings) return false; // "let new bookings through"
  const now = localMinutes(tz), from = mins(q.from, 21 * 60), to = mins(q.to, 7 * 60);
  return from <= to ? now >= from && now < to : now >= from || now < to; // e.g. 21:00 → 07:00 wraps midnight
}

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, adminKey(), { auth: { persistSession: false } });
  const { data: srv } = await admin.from("push_server").select("*").eq("id", 1).maybeSingle();
  if (!srv || !srv.send_secret || req.headers.get("x-push-secret") !== srv.send_secret) return json({ error: "Not allowed" }, 401);
  if (!srv.public_key || !srv.private_key) return json({ skipped: "no keys" });
  webpush.setVapidDetails(srv.subject || "mailto:notifications@crewly.app", srv.public_key, srv.private_key);

  // anything waiting more than 6 hours is stale now
  await admin.from("push_queue").update({ status: "skipped", error: "Too old" }).eq("status", "queued").lt("created_at", new Date(Date.now() - 6 * 3600000).toISOString());
  const { data: rows } = await admin.from("push_queue").select("*").eq("status", "queued").order("created_at").limit(200);
  const out = { sent: 0, failed: 0, quiet: 0 };
  if (!rows || !rows.length) return json(out);

  const users = [...new Set(rows.map((r) => r.user_id))];
  const [{ data: prefs }, { data: subs }] = await Promise.all([
    admin.from("notify_prefs").select("user_id, prefs, tz").in("user_id", users),
    admin.from("push_subscriptions").select("*").in("user_id", users),
  ]);
  const pref = new Map((prefs || []).map((p) => [p.user_id, p]));

  for (const p of rows) {
    // claim it, so two runs never send the same one
    const { data: claimed } = await admin.from("push_queue").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", p.id).eq("status", "queued").select("id");
    if (!claimed || !claimed.length) continue;
    const pr = pref.get(p.user_id) || { prefs: {}, tz: "America/Toronto" };
    if (isQuiet(pr.prefs || {}, pr.tz || "America/Toronto", p.topic || "other")) {
      await admin.from("push_queue").update({ status: "quiet", error: "Quiet hours" }).eq("id", p.id);
      out.quiet++;
      continue;
    }
    let ok = false, lastErr = "No device took it";
    for (const s of (subs || []).filter((x) => x.user_id === p.user_id)) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: p.title, body: p.body, url: p.url, tag: p.tag }), { TTL: 6 * 3600, urgency: p.topic === "booking" ? "high" : "normal" });
        ok = true;
        await admin.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id);
      } catch (e) {
        const code = (e as any)?.statusCode;
        lastErr = `${code || ""} ${String((e as any)?.body || (e as any)?.message || e)}`.trim().slice(0, 300);
        if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id); // that device turned them off
      }
    }
    if (ok) out.sent++;
    else { out.failed++; await admin.from("push_queue").update({ status: "failed", error: lastErr }).eq("id", p.id); }
  }
  return json(out);
});
