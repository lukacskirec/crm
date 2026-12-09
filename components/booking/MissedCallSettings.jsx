"use client";

import { useEffect, useState } from "react";
import { Loader2, PhoneMissed, Copy, Check, Trash2, Send, AlertCircle, CheckCircle2 } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadBookingSettings, saveSettingsKey, loadBlocklist, addBlocked, removeBlocked, missedStatus, runMissedTest, voiceUrl } from "@/lib/booking";
import { copyText } from "@/lib/copy";
import { prettyPhone } from "@/lib/inbox";

const DEFAULTS = {
  on: false, owner: "", first: "Hi, it's {owner} from {company}, sorry I missed your call! What can we help you with?",
  greeting: "Thanks for calling {company}. We're on a job right now. We'll text you in a moment.", voicemail: true,
  ask_service: true, ask_timing: true, quiet_start: "07:00", quiet_end: "21:00", alert_phone: "", area: "",
};

// Settings → Missed calls: text people back when nobody can answer, and let the AI texter book them a quote.
export default function MissedCallSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [m, setM] = useState(null);
  const [bookingOn, setBookingOn] = useState(false);
  const [block, setBlock] = useState([]);
  const [nb, setNb] = useState({ phone: "", label: "" });
  const [status, setStatus] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState("");
  useEffect(() => {
    if (!allowed) return;
    loadBookingSettings(account).then((r) => {
      if (r.error) { setMsg(r.error); return; }
      const first = (account.profile && account.profile.full_name ? account.profile.full_name.split(" ")[0] : "");
      setM({ ...DEFAULTS, owner: first, ...(r.missed || {}) });
      setBookingOn(!!(r.booking.on && r.booking.slug));
    });
    loadBlocklist().then(setBlock);
    missedStatus().then(setStatus);
  }, [allowed, account]);
  if (!allowed) return null;
  if (!m) return <section className="panel">{msg ? <p className="auth-msg">{msg}</p> : <Loader2 className="spin" size={18} />}</section>;

  const preview = (t) => t.replace(/\{owner\}/g, m.owner || "the team").replace(/\{company\}/g, account.company.name);
  async function save() {
    setBusy(true);
    const er = await saveSettingsKey(account, "missed", m);
    setBusy(false);
    setMsg(er || "Saved.");
  }
  async function block1() {
    const er = await addBlocked(account, nb.phone, nb.label);
    if (er) { setMsg(er); return; }
    setNb({ phone: "", label: "" });
    setBlock(await loadBlocklist());
  }
  async function test() {
    setTestMsg("Sending…");
    const r = await runMissedTest(testPhone);
    if (r.error) { setTestMsg(r.error); return; }
    const x = r.result || {};
    setTestMsg(x.skipped ? `No text sent: ${x.skipped}.` : x.texted ? `Sent! Reply to it from that phone to try the conversation${x.ai ? "" : " (the AI isn't connected yet, so replies won't get an answer)"}.` : "Twilio didn't accept the text. Check the number and your Twilio account.");
  }
  const ok = (v) => (v ? <CheckCircle2 size={15} className="ms-ok" /> : <AlertCircle size={15} className="ms-no" />);

  return (
    <>
      <section className="panel ms">
        <h2><PhoneMissed size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Missed-call text-back</h2>
        <p className="muted small">When you can&rsquo;t pick up, the caller gets a text from your business number within seconds. A texting assistant finds out what they need and sends them your booking link. It steps back the moment anyone on your team texts in the conversation.</p>
        <label className="toggle-row big"><input type="checkbox" checked={!!m.on} onChange={(e) => setM({ ...m, on: e.target.checked })} /> Text people back when I miss their call</label>
        <ul className="ms-status">
          <li>{ok(status && status.deployed)} Missed-call function {status && status.deployed ? "deployed" : "not deployed yet"}</li>
          <li>{ok(status && status.twilio)} Texting (Twilio) {status && status.twilio ? "connected" : "not connected"}</li>
          <li>{ok(status && status.ai)} AI texter {status && status.ai ? "connected" : "not connected (without it, only the first text goes out)"}</li>
          <li>{ok(bookingOn)} Booking page {bookingOn ? "on" : "off (turn it on in Settings → Online booking, or it'll offer a call instead)"}</li>
        </ul>
      </section>

      <section className="panel ms">
        <h2>The texts</h2>
        <label className="field"><span>Your first name (signs the texts)</span><input value={m.owner} onChange={(e) => setM({ ...m, owner: e.target.value })} placeholder="Brock" /></label>
        <label className="field"><span>First text</span><textarea rows={3} value={m.first} onChange={(e) => setM({ ...m, first: e.target.value })} /></label>
        <p className="ms-bubble">{preview(m.first)}<small>Reply STOP to opt out (added to the first text)</small></p>
        <label className="toggle-row big"><input type="checkbox" checked={m.ask_service !== false} onChange={(e) => setM({ ...m, ask_service: e.target.checked })} /> Ask what they need</label>
        <label className="toggle-row big"><input type="checkbox" checked={m.ask_timing !== false} onChange={(e) => setM({ ...m, ask_timing: e.target.checked })} /> Ask how soon they need it</label>
        <label className="field"><span>Area you serve (so it can politely say no to far-away jobs)</span><input value={m.area} onChange={(e) => setM({ ...m, area: e.target.value })} placeholder="Newmarket, Aurora, East Gwillimbury" /></label>
        <label className="field"><span>Text me urgent ones (flooding, leaks) at</span><input inputMode="tel" value={m.alert_phone} onChange={(e) => setM({ ...m, alert_phone: e.target.value })} placeholder="Your cell" /></label>
        <p className="muted small">It never makes up prices or times, never asks for payment, and if someone asks whether it&rsquo;s a bot it says it&rsquo;s your texting assistant and that you&rsquo;ll follow up. After 6 texts it hands the conversation to you.</p>
      </section>

      <section className="panel ms">
        <h2>When it texts</h2>
        <div className="form-2">
          <label className="field"><span>Texts from</span><input type="time" value={m.quiet_start} onChange={(e) => setM({ ...m, quiet_start: e.target.value })} /></label>
          <label className="field"><span>Until</span><input type="time" value={m.quiet_end} onChange={(e) => setM({ ...m, quiet_end: e.target.value })} /></label>
        </div>
        <p className="muted small">A call outside these hours gets its text when they start. Each number is texted back once a day at most.</p>
        <label className="field"><span>Greeting callers hear</span><textarea rows={2} value={m.greeting} onChange={(e) => setM({ ...m, greeting: e.target.value })} /></label>
        <label className="toggle-row big"><input type="checkbox" checked={m.voicemail !== false} onChange={(e) => setM({ ...m, voicemail: e.target.checked })} /> Let them leave a voicemail (shows in the Inbox)</label>
      </section>

      <section className="panel ms">
        <h2>Never auto-text these numbers</h2>
        <p className="muted small">Your crew, suppliers, family.</p>
        <ul className="jp-list">
          {block.map((x) => <li key={x.phone10}><span className="grow">{prettyPhone(x.phone10)}{x.label ? <small className="muted"> · {x.label}</small> : null}</span>
            <button className="icon-plain" onClick={async () => { await removeBlocked(x.phone10); setBlock(await loadBlocklist()); }} aria-label="Remove"><Trash2 size={16} /></button></li>)}
        </ul>
        <div className="ms-add">
          <input inputMode="tel" value={nb.phone} onChange={(e) => setNb({ ...nb, phone: e.target.value })} placeholder="Phone number" aria-label="Phone number" />
          <input value={nb.label} onChange={(e) => setNb({ ...nb, label: e.target.value })} placeholder="Who (optional)" aria-label="Who" />
          <button className="primary-sm" onClick={block1}>Add</button>
        </div>
      </section>

      {msg && <p className="auth-msg">{msg}</p>}
      <button className="abtn" disabled={busy} onClick={save}>{busy ? <Loader2 className="spin" size={18} /> : <Check size={18} />} Save</button>

      <section className="panel ms">
        <h2>Send me a test</h2>
        <p className="muted small">Runs the whole thing as if you missed a call from this number: the first text, then the assistant answers your replies.</p>
        <div className="ms-add"><input inputMode="tel" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="Your cell" aria-label="Your cell" />
          <button className="primary-sm" onClick={test} disabled={!testPhone.trim()}><Send size={15} /> Send test</button></div>
        {testMsg && <p className="muted small">{testMsg}</p>}
      </section>

      <section className="panel ms">
        <h2>Setting it up</h2>
        <ol className="ib-steps">
          <li>Use your Twilio number (the one from texting), or buy one with <b>Voice</b> and <b>SMS</b>.</li>
          <li>In Twilio, open the number → <b>Voice configuration</b> → &ldquo;A call comes in&rdquo; → Webhook, HTTP POST:
            <span className="ib-hook"><code>{voiceUrl()}</code><button className="ghost-sm" onClick={async () => { if (await copyText(voiceUrl())) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}</button></span></li>
          <li>Make sure your Twilio number is saved in Inbox → Connect texting (so calls find your company).</li>
          <li>Tell your phone carrier to forward calls you don&rsquo;t answer (and when busy) to your Twilio number. Most Canadian carriers use <code>*004*1XXXXXXXXXX#</code> (no answer, busy or off) or <code>*61*1XXXXXXXXXX#</code> (no answer). Codes differ by carrier and plan, so check with yours.</li>
          <li>Secrets in <b>Supabase → Edge Functions → Secrets</b> (you paste them; never into Crewly): the Twilio ones, <code>ANTHROPIC_API_KEY</code> for the AI texter, <code>SITE_URL</code> = your Crewly address, and <code>QUEUE_SECRET</code>.</li>
          <li>Lucas deploys <code>voice-missed</code> and <code>sms-webhook</code> with <code>--no-verify-jwt</code>, and adds the every-5-minutes job that sends texts waiting for quiet hours to end.</li>
        </ol>
      </section>
    </>
  );
}
