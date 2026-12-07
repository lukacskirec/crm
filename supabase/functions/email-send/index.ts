// email-send — sends email from inside Crewly through Resend (resend.com).
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY (required)
//   EMAIL_FROM (optional) e.g. "Edens Sprinklers <quotes@edenslandscapedesign.com>" once your domain is verified in Resend.
//     Without it, mail comes from Resend's test address, which only delivers to the email you signed up to Resend with.
// Called from the app with the signed-in person's token:
//   { action: "status" }                                                -> { configured, from_set }
//   { action: "send", to, subject, text, button?: { label, url }, test? } -> { id }
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// a simple, good-looking email: logo or company name at the top, the message, an optional button
function html({ company, logo, color, text, button, test }: { company: string; logo: string; color: string; text: string; button?: { label: string; url: string }; test?: boolean }) {
  const body = esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:' + color + '">$1</a>').replace(/\n/g, "<br>");
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
${test ? `<tr><td style="background:#fef3c7;color:#92400e;font-size:13px;font-weight:700;text-align:center;padding:8px">TEST — only you got this. Your client hasn't been sent anything.</td></tr>` : ""}
<tr><td style="padding:24px 28px 8px;border-bottom:4px solid ${color}">
${logo ? `<img src="${esc(logo)}" alt="${esc(company)}" style="max-height:56px;max-width:220px;display:block">` : `<div style="font-size:20px;font-weight:800">${esc(company)}</div>`}
</td></tr>
<tr><td style="padding:22px 28px;font-size:16px;line-height:1.55">${body}</td></tr>
${button && button.url ? `<tr><td style="padding:0 28px 28px"><a href="${esc(button.url)}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px">${esc(button.label || "Open")}</a></td></tr>` : ""}
<tr><td style="padding:14px 28px 22px;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0">Sent by ${esc(company)}</td></tr>
</table></td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const KEY = Deno.env.get("RESEND_API_KEY") || "";
  const FROM_SET = Deno.env.get("EMAIL_FROM") || "";

  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (input.action === "status") return json({ configured: !!KEY, from_set: !!FROM_SET });
  if (!KEY) return json({ error: "Email isn't connected yet." }, 503);

  // signed-in team members only, and only for their own company
  const url = Deno.env.get("SUPABASE_URL")!;
  const sb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: u } = await sb.auth.getUser();
  if (!u || !u.user) return json({ error: "Please sign in again." }, 401);
  // read the sender's profile and company with their own sign-in (the same access the app has), so this
  // doesn't depend on the service-role key; fall back to it only if that comes back empty
  let { data: prof } = await sb.from("profiles").select("company_id, full_name, role").eq("id", u.user.id).maybeSingle();
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const admin = svc ? createClient(url, svc) : null;
  if ((!prof || !prof.company_id) && admin) ({ data: prof } = await admin.from("profiles").select("company_id, full_name, role").eq("id", u.user.id).maybeSingle());
  if (!prof || !prof.company_id) return json({ error: "Your account isn't linked to a company yet. Sign out and back in, then try again." }, 403);
  if (prof.role === "crew") return json({ error: "Only owners, managers and office staff can send email." }, 403);
  let { data: co } = await sb.from("companies").select("name").eq("id", prof.company_id).maybeSingle();
  if (!co && admin) ({ data: co } = await admin.from("companies").select("name").eq("id", prof.company_id).maybeSingle());
  const company = (co && co.name) || "Crewly";

  if (input.action !== "send") return json({ error: "Unknown action" }, 400);
  const to = String(input.to || "").trim();
  const subject = String(input.subject || "").trim().slice(0, 200);
  const text = String(input.text || "").slice(0, 10000);
  if (!EMAIL.test(to)) return json({ error: "That email address doesn't look right." }, 400);
  if (!subject || !text.trim()) return json({ error: "Add a subject and a message." }, 400);
  const btn = input.button as { label?: string; url?: string } | undefined;
  const button = btn && typeof btn.url === "string" && /^https:\/\//.test(btn.url) ? { label: String(btn.label || "Open"), url: btn.url } : undefined;
  const logo = typeof input.logo === "string" && /^https:\/\//.test(input.logo) ? input.logo : "";
  const color = typeof input.color === "string" && /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : "#2563eb";
  const test = !!input.test;

  const from = FROM_SET || `${company.replace(/[<>"]/g, "")} <onboarding@resend.dev>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: [to], subject: test ? `TEST: ${subject}` : subject,
      text: (test ? "TEST — only you got this. Your client hasn't been sent anything.\n\n" : "") + text + (button ? `\n\n${button.label}: ${button.url}` : ""),
      html: html({ company, logo, color, text, button, test }),
      reply_to: u.user.email || undefined,
    }),
  });
  const res = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = String((res && (res.message || res.error)) || `Email error ${r.status}`);
    // Resend's test sender only delivers to the Resend account's own address
    if (/only send testing emails to your own email|verify a domain/i.test(m)) {
      return json({ error: "Until your website's domain is verified in Resend, email can only go to the address you signed up to Resend with. Use that address for the test, or verify your domain.", code: "domain" }, 400);
    }
    if (/api key/i.test(m)) return json({ error: "The email key isn't working. The owner needs to check it in Settings → Setup." }, 400);
    return json({ error: m }, 400);
  }
  return json({ id: res.id || null });
});
