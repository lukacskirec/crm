"use client";

// Settings → Lead sources: the paste-in form, your own form → Crewly (webhook), Google lead form ads,
// Facebook / Instagram lead ads, and the delivery log.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Copy, Check, RefreshCw, Send, ExternalLink, ChevronDown, Lock, Mail } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadLeadSettings, resetKey, saveLeadSettings, sendTestLead } from "@/lib/pipeline";
import { loadServices } from "@/lib/quoteBuilder";
import { copyText } from "@/lib/copy";

const HELP = {
  wix: ["In Wix, open your site's dashboard → Automations → + New Automation.", "Trigger: your form is submitted (pick the form).", "Action: Send a webhook (Wix may call it \"Send HTTP request\"). Paste your Crewly lead address below as the URL, method POST, and send all the form fields.", "Save, then fill in your form once to test. It should show in the log below within a few seconds."],
  wordpress: ["WPForms: Settings → Webhooks → Add webhook (needs the Webhooks add-on). Gravity Forms: Form → Settings → Webhooks (needs the Webhooks add-on). Contact Form 7: install \"CF7 to Webhook\".", "Paste your Crewly lead address as the URL, method POST, format JSON or form.", "Send all fields. Crewly finds the name, phone, email, address and message by their labels."],
  squarespace: ["Squarespace can't send form entries straight out, so use Zapier (free plan works).", "In Zapier: Trigger \"Squarespace: New Form Submission\" → Action \"Webhooks by Zapier: POST\".", "URL: your Crewly lead address. Payload type: JSON. Map name, phone, email, address and message."],
  webflow: ["In Webflow: Site settings → Apps & Integrations → Webhooks → Add webhook.", "Trigger type: Form submission. URL: your Crewly lead address.", "Publish the site, then send a test entry."],
  zapier: ["Any app Zapier or Make supports works: Trigger = the new form entry or lead, Action = Webhooks (POST).", "URL: your Crewly lead address. Payload: JSON. Map the fields (any field names are fine).", "For Facebook / Instagram lead ads, use the Facebook address in the Facebook section so leads are marked as Facebook ads."],
};
const HELP_LABEL = { wix: "Wix", wordpress: "WordPress", squarespace: "Squarespace", webflow: "Webflow", zapier: "Zapier / Make" };
const when = (d) => new Date(d).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function CopyBox({ value, label, multi }) {
  const [done, setDone] = useState(false);
  return (
    <div className="ls-copy">
      {label && <span className="ls-copy-label">{label}</span>}
      <div className="ls-copy-row">
        {multi ? <textarea readOnly rows={3} value={value} onFocus={(e) => e.target.select()} /> : <input readOnly value={value} onFocus={(e) => e.target.select()} />}
        <button className="ghost slim" onClick={async () => { if (await copyText(value)) { setDone(true); setTimeout(() => setDone(false), 1600); } }}>{done ? <Check size={15} /> : <Copy size={15} />} {done ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

export default function LeadSourceSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [services, setServices] = useState([]);
  const [help, setHelp] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => loadLeadSettings(account).then((r) => { if (r.error) setErr(r.error); else setD(r); });
  useEffect(() => { if (allowed) { load(); loadServices(account).then((l) => setServices(l || [])); } }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!allowed) return <section className="panel"><p className="muted">Only owners and managers on a signed-in account can set up lead sources.</p></section>;
  if (err) return <section className="panel"><p className="auth-msg">{err}</p></section>;
  if (!d) return <section className="panel"><Loader2 className="spin" size={18} /></section>;

  const site = typeof window !== "undefined" ? window.location.origin : "";
  const hook = `${site}/api/leads/${d.keys.key}`;
  const snippet = `<div id="crewly-form"></div>\n<script src="${site}/embed/lead-form.js" data-form="${d.keys.form_code}" async></script>`;
  const s = { reply_on: false, reply_text: "Thanks {first}! {company} got your request{for_service}. We'll be in touch soon.", thanks_text: "", show_booking: true, services: services.map((x) => x.label), ...d.s };
  const set = (p) => setD({ ...d, s: { ...d.s, ...p } });
  const picked = new Set(s.services || []);

  async function save() {
    setBusy(true); setMsg("");
    const { key, form_code, ...rest } = s;
    const er = await saveLeadSettings(account, rest);
    setBusy(false);
    setMsg(er || "Saved");
    if (!er) setTimeout(() => setMsg(""), 2500);
  }
  async function reset(which) {
    if (!window.confirm(which === "key" ? "Make a new lead address? The old one stops working, so update it everywhere you pasted it (Wix, Zapier, Google Ads…)." : "Make a new form code? The form stops working on your website until you paste the new code.")) return;
    const r = await resetKey(which);
    if (r.error) setErr(r.error); else setD({ ...d, keys: r.keys });
  }
  async function test() {
    const er = await sendTestLead();
    if (er) setMsg(er); else load();
  }

  return (
    <>
      <section className="panel rv ls">
        <h2>1. Crewly&rsquo;s form on your website</h2>
        <p className="muted small">Works on any website: Wix, Squarespace, WordPress, GoDaddy, Shopify, Webflow or hand-built. Paste this where you want the form (most builders call it an &ldquo;Embed&rdquo; or &ldquo;HTML&rdquo; block).</p>
        <CopyBox value={snippet} multi />
        <div className="rv-acts"><a className="ghost slim" href={`/f/${d.keys.form_code}`} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Preview the form</a><button className="ghost slim" onClick={() => reset("form")}><RefreshCw size={15} /> New code</button></div>
        <p className="muted small">No website? Share the form&rsquo;s own link: <b>{site}/f/{d.keys.form_code}</b></p>
        <span className="rv-label">Services in the &ldquo;What do you need?&rdquo; list</span>
        <div className="rv-chips">{services.map((x) => <button key={x.key} className={picked.has(x.label) ? "on" : ""} onClick={() => { const n = new Set(picked); n.has(x.label) ? n.delete(x.label) : n.add(x.label); set({ services: [...n] }); }}>{picked.has(x.label) && <Check size={14} />} {x.label}</button>)}</div>
        <label className="field"><span>Thank-you message after they send it</span><input value={s.thanks_text} onChange={(e) => set({ thanks_text: e.target.value })} placeholder="We got your request and we'll be in touch soon." /></label>
        <label className="toggle-row big"><input type="checkbox" checked={s.show_booking !== false} onChange={(e) => set({ show_booking: e.target.checked })} /> Show &ldquo;Or book online now&rdquo; (when online booking is on)</label>
      </section>

      <section className="panel rv ls">
        <h2>2. Your own form → Crewly</h2>
        <p className="muted small">Keep the form you have. Set it to also send each entry to this private address. Crewly finds the name, phone, email, address and message whatever the fields are called.</p>
        <CopyBox value={hook} label="Your lead address (keep it private)" />
        <div className="rv-acts"><button className="ghost slim" onClick={test}><Send size={15} /> Send a test lead</button><button className="ghost slim" onClick={() => reset("key")}><RefreshCw size={15} /> New address</button></div>
        <div className="ls-help">
          {Object.keys(HELP).map((k) => (
            <div key={k} className={`ls-acc${help === k ? " open" : ""}`}>
              <button onClick={() => setHelp(help === k ? "" : k)}><span className="grow">{HELP_LABEL[k]}</span><ChevronDown size={16} /></button>
              {help === k && <ol>{HELP[k].map((x, i) => <li key={i}>{x}</li>)}</ol>}
            </div>
          ))}
        </div>
      </section>

      <section className="panel rv ls">
        <h2>3. Google Ads lead forms</h2>
        <p className="muted small">For ads with a form built in. Leads arrive in seconds, marked &ldquo;Google ad&rdquo; with the campaign.</p>
        <ol className="rv-help">
          <li>In Google Ads, open the campaign → Assets → your lead form → Edit.</li>
          <li>Under <b>Lead delivery</b>, choose <b>Webhook integration</b>.</li>
          <li>Paste the webhook URL and key below, then tap <b>Send test data</b>. A test shows in the log below (it doesn&rsquo;t create a client).</li>
        </ol>
        <CopyBox value={hook} label="Webhook URL" />
        <CopyBox value={d.keys.key} label="Key" />
        <p className="muted small">Ads that send people to your website or booking page are tracked too: Crewly remembers the click for 30 days, so a booking or form sent later is still marked with the ad and campaign. Google ads are recognised on their own.</p>
        <p className="muted small"><b>Facebook and Instagram ads that link to your site:</b> in Ads Manager, under the ad&rsquo;s <b>URL parameters</b>, add <code>utm_source=facebook&amp;utm_medium=paid&amp;utm_campaign={"{{campaign.name}}"}</code> so they show as ads, not free posts.</p>
        <p className="muted small"><b>Your Instagram bio or story link:</b> add <code>?utm_source=instagram</code> to the end of your booking or form link, and those leads show as &ldquo;Instagram&rdquo;.</p>
      </section>

      <section className="panel rv ls">
        <h2>4. Facebook and Instagram lead ads</h2>
        <p className="muted small">For now, connect them through Zapier or Make (Zapier&rsquo;s free plan handles about 100 leads a month):</p>
        <ol className="rv-help">
          <li>In Zapier, make a Zap: Trigger <b>Facebook Lead Ads → New Lead</b> (pick your Page and form).</li>
          <li>Action <b>Webhooks by Zapier → POST</b>. URL: the Facebook address below. Payload type: JSON. Map full name, phone, email and any questions.</li>
          <li>Turn the Zap on and submit a test lead from Meta&rsquo;s Lead Ads Testing Tool.</li>
        </ol>
        <CopyBox value={`${hook}?source=facebook`} label="Facebook address" />
        <div className="ls-soon"><Lock size={16} /><span><b>Connect Facebook (one tap)</b> is coming. It needs Meta to approve Crewly&rsquo;s app first. Until then, Zapier does the same job.</span></div>
      </section>

      <section className="panel rv ls">
        <h2>5. Forward the email</h2>
        <div className="ls-soon"><Mail size={16} /><span><b>Coming soon.</b> For websites that can only email you: a private Crewly email address you forward form emails to. Until then, use option 1 or 2.</span></div>
      </section>

      <section className="panel rv ls">
        <h2>When a lead comes in</h2>
        <p className="muted small">You get an alert right away, and the lead lands in <Link href="/pipeline">Pipeline → New</Link>. If they&rsquo;re already a client, the request goes on their card instead of making a copy.</p>
        <label className="toggle-row big"><input type="checkbox" checked={!!s.reply_on} onChange={(e) => set({ reply_on: e.target.checked })} /> Reply right away: &ldquo;Thanks, we got it&rdquo;</label>
        {s.reply_on && <><label className="field"><span>Message</span><textarea rows={3} value={s.reply_text} onChange={(e) => set({ reply_text: e.target.value })} /></label>
          <p className="muted small">By text when they ticked &ldquo;Text me&rdquo; on the form and texting is connected, otherwise by email. {"{first}"} {"{company}"} {"{for_service}"} (&ldquo; for gutter cleaning&rdquo;)</p></>}
        {msg && <p className={msg === "Saved" ? "auth-msg ok" : "auth-msg"}>{msg}</p>}
        <button className="primary rv-save" onClick={save} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : null} Save</button>
      </section>

      <section className="panel rv ls">
        <h2>Last 20 leads received</h2>
        {!d.log.length ? <p className="muted small">Nothing yet. Tap &ldquo;Send a test lead&rdquo; to try it.</p> : (
          <ul className="pt-list">{d.log.map((x) => (
            <li key={x.id}>
              <span className="grow">{x.customer_id ? <Link href={`/customers/${x.customer_id}`}>{x.name || "Lead"}</Link> : x.name || "Lead"}<small>{when(x.received_at)} · {x.channel === "form" ? "Crewly form" : x.channel === "google" ? "Google lead form" : x.channel === "test" ? "Test" : "Your form / Zapier"}{x.reason ? ` · ${x.reason}` : ""}</small></span>
              <em className={`pt-st ls-${x.status}`}>{{ created: "New lead", duplicate: "Already here", rejected: "Rejected", test: "Test" }[x.status]}</em>
            </li>
          ))}</ul>
        )}
      </section>
    </>
  );
}
