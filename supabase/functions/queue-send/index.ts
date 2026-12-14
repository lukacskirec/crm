// queue-send — sends queued texts: calendar messages to clients (booked, moved, day-before reminder, on the way),
// signed-quote confirmations to clients, and "quote approved" alerts to your salesperson.
// Run every few minutes by a Supabase cron job (see docs/CALENDAR_MESSAGES.md). Nothing calls it from the app.
//   POST with header  x-queue-secret: <QUEUE_SECRET>   -> { sent, failed, skipped, waiting_email }
// Texts: sent through Twilio once its secrets are set (same ones as sms-send), re-checking CASL consent.
// Emails: sent through Resend when RESEND_API_KEY is set (EMAIL_FROM optional); otherwise they wait in the queue.
import { createClient } from "npm:@supabase/supabase-js@2";
import { toE164, withOptOut, consentAllows } from "../_shared/sms.js";
import webpush from "npm:web-push@3.6.7";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("QUEUE_SECRET") || "";
  if (!secret || req.headers.get("x-queue-secret") !== secret) return json({ error: "Not allowed" }, 401);

  const SID = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
  const TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  const FROM = Deno.env.get("TWILIO_FROM") || "";
  const MSID = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const SITE = (Deno.env.get("SITE_URL") || "").replace(/\/$/, ""); // e.g. https://crm-lb-b1fc.vercel.app, for links in texts
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const out = { sent: 0, failed: 0, skipped: 0, waiting_email: 0, texting: !!(SID && TOKEN && (FROM || MSID)) };

  // emails (automatic follow-ups, booking confirmations …) go through Resend once RESEND_API_KEY is set.
  // Anything older than 3 days is skipped, so turning email on doesn't send a backlog.
  const RESEND = Deno.env.get("RESEND_API_KEY") || "";
  if (RESEND) {
    await admin.from("message_queue").update({ status: "skipped", error: "Too old to send" })
      .eq("status", "queued").eq("channel", "email").lt("send_after", new Date(Date.now() - 3 * 86400000).toISOString());
    const { data: mails } = await admin.from("message_queue").select("*, companies(name)")
      .eq("status", "queued").eq("channel", "email").lte("send_after", new Date().toISOString()).order("send_after").limit(30);
    for (const m of mails || []) {
      const { data: claimed } = await admin.from("message_queue").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", m.id).eq("status", "queued").select("id");
      if (!claimed || !claimed.length) continue;
      const company = (m.companies && m.companies.name) || "Crewly";
      const from = Deno.env.get("EMAIL_FROM") || `${company.replace(/[<>"]/g, "")} <onboarding@resend.dev>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [m.to_addr], subject: m.subject || `A message from ${company}`, text: String(m.body || "").replaceAll("{site}", SITE) }),
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); await admin.from("message_queue").update({ status: "failed", sent_at: null, error: String(e.message || `Email error ${r.status}`) }).eq("id", m.id); out.failed += 1; continue; }
      out.sent += 1;
    }
  }
  const { count } = await admin.from("message_queue").select("id", { count: "exact", head: true })
    .eq("status", "queued").eq("channel", "email").lte("send_after", new Date().toISOString());
  out.waiting_email = count || 0;
  // push notifications to phones/computers (docs/PUSH_SETUP.md). Free; needs VAPID keys.
  const VPUB = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const VPRIV = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  (out as any).push = { sent: 0, failed: 0, on: !!(VPUB && VPRIV) };
  if (VPUB && VPRIV) {
    try {
      webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:support@crewly.app", VPUB, VPRIV);
      await admin.from("push_queue").update({ status: "skipped", error: "Too old" }).eq("status", "queued").lt("created_at", new Date(Date.now() - 6 * 3600000).toISOString());
      const { data: pushes } = await admin.from("push_queue").select("*").eq("status", "queued").order("created_at").limit(100);
      for (const p of pushes || []) {
        const { data: claimed } = await admin.from("push_queue").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", p.id).eq("status", "queued").select("id");
        if (!claimed || !claimed.length) continue;
        const { data: subs } = await admin.from("push_subscriptions").select("*").eq("user_id", p.user_id);
        let ok = 0;
        for (const sub of subs || []) {
          try {
            await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              JSON.stringify({ title: p.title, body: p.body, url: p.url, tag: p.tag }), { TTL: 3600 });
            ok++;
            await admin.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", sub.id);
          } catch (e) {
            const code = (e && (e as any).statusCode) || 0;
            if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id); // phone unsubscribed
          }
        }
        if (ok) (out as any).push.sent++;
        else { (out as any).push.failed++; await admin.from("push_queue").update({ status: "failed", error: "No device took it" }).eq("id", p.id); }
      }
    } catch (e) {
      (out as any).push.error = String((e as any)?.message || e);
    }
  }

  if (!out.texting) return json(out); // nothing to do until Twilio is connected

  const { data: due } = await admin.from("message_queue").select("*")
    .eq("status", "queued").eq("channel", "sms").lte("send_after", new Date().toISOString()).order("send_after").limit(50);

  for (const m of due || []) {
    // claim it first so two runs never send the same text
    const { data: claimed } = await admin.from("message_queue").update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("id", m.id).eq("status", "queued").select("id");
    if (!claimed || !claimed.length) continue;
    const fail = async (why: string, status = "failed") => { await admin.from("message_queue").update({ status, sent_at: null, error: why }).eq("id", m.id); out[status === "skipped" ? "skipped" : "failed"] += 1; };

    const text = String(m.body || "").replaceAll("{site}", SITE);

    // a heads-up to your own team (no client attached): straight to their number
    if (m.kind === "team_alert" || !m.customer_id) {
      const toTeam = toE164(m.to_addr);
      if (!toTeam) { await fail("No valid mobile number", "skipped"); continue; }
      const f = new URLSearchParams({ To: toTeam, Body: text });
      if (MSID) f.set("MessagingServiceSid", MSID); else f.set("From", FROM);
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
        method: "POST", headers: { Authorization: "Basic " + btoa(`${SID}:${TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" }, body: f,
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); await fail(String(e.message || `Twilio error ${r.status}`)); continue; }
      out.sent += 1;
      continue;
    }

    const { data: c } = await admin.from("customers").select("id, company_id, phone, extra_phones, sms_consent, sms_intro_sent").eq("id", m.customer_id).maybeSingle();
    if (!c) { await fail("Client not found", "skipped"); continue; }
    const to = toE164(m.to_addr) || toE164(c.phone);
    if (!to) { await fail("No valid mobile number", "skipped"); continue; }
    const { data: lastIn } = await admin.from("messages").select("created_at").eq("customer_id", c.id).eq("direction", "in").order("created_at", { ascending: false }).limit(1);
    const check = consentAllows({ consent: c.sms_consent, lastInboundAt: lastIn && lastIn[0] ? lastIn[0].created_at : null, hasBookedJob: true, service: true });
    if (!check.ok) { await fail(check.why, "skipped"); continue; }

    const body = withOptOut(text, c.sms_intro_sent);
    const form = new URLSearchParams({ To: to, Body: body });
    if (MSID) form.set("MessagingServiceSid", MSID); else form.set("From", FROM);
    form.set("StatusCallback", `${url}/functions/v1/sms-webhook`);
    const tw = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(`${SID}:${TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const res = await tw.json().catch(() => ({}));
    await admin.from("messages").insert({
      company_id: c.company_id, customer_id: c.id, direction: "out", body, to_phone: to, from_phone: FROM || "",
      status: tw.ok ? (res.status || "queued") : "failed", error: tw.ok ? "" : String(res.message || `Twilio error ${tw.status}`),
      twilio_sid: tw.ok ? res.sid : null, sent_by: null, sent_by_name: "Crewly (automatic)",
    });
    if (!tw.ok) { await fail(String(res.message || `Twilio error ${tw.status}`)); continue; }
    if (!c.sms_intro_sent) await admin.from("customers").update({ sms_intro_sent: true }).eq("id", c.id);
    out.sent += 1;
  }
  return json(out);
});
