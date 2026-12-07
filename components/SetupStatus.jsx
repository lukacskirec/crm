"use client";

import { useEffect, useState } from "react";
import { Loader2, CheckCircle2, AlertCircle, Sparkles, Database, RefreshCw, ExternalLink, ChevronDown, Mail } from "lucide-react";
import { emailStatus, EMAIL_REASON } from "@/lib/email";
import { isManager } from "@/components/AppShell";
import { aiStatus, AI_REASON } from "@/lib/ai";
import { checkDbUpdates } from "@/lib/dbUpdates";

const REPO = "https://github.com/lukacskirec/crm/blob/main";

// Owners and managers: is AI writing connected, and which database updates still need running.
export default function SetupStatus({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [ai, setAi] = useState(null);
  const [db, setDb] = useState(null);
  const [openAi, setOpenAi] = useState(false);
  const [mail, setMail] = useState(null);
  const [openMail, setOpenMail] = useState(false);
  const [openDb, setOpenDb] = useState(false);
  const [busy, setBusy] = useState("");
  const checkAi = async () => { setBusy("ai"); setAi(await aiStatus(account, { fresh: true })); setBusy(""); };
  const checkMail = async () => { setBusy("mail"); setMail(await emailStatus(account, { fresh: true })); setBusy(""); };
  const checkDb = async () => { setBusy("db"); setDb(await checkDbUpdates()); setBusy(""); };
  useEffect(() => {
    if (!allowed) return;
    aiStatus(account, { fresh: true }).then(setAi);
    checkDbUpdates().then((r) => { setDb(r); if (r.missing.length) setOpenDb(true); });
    emailStatus(account, { fresh: true }).then(setMail);
    if (typeof window !== "undefined" && window.location.hash === "#ai") setOpenAi(true);
    if (typeof window !== "undefined" && window.location.hash === "#email") { setOpenMail(true); setTimeout(() => { const el = document.getElementById("email"); if (el) el.scrollIntoView({ block: "center" }); }, 300); }
  }, [allowed, account]);
  if (!allowed) return null;
  const n = db ? db.missing.length : 0;

  return (
    <section className="panel ss" id="ai">
      <h2>Setup</h2>

      {/* AI writing */}
      <div className={`ss-row ${ai ? (ai.ok ? "ok" : "bad") : ""}`}>
        <Sparkles size={18} />
        <div className="grow">
          <b>AI writing</b>
          <small>{!ai ? "Checking…" : ai.ok ? "Connected. Rewrite, Fix spelling, receipt reading and contract drafting all work." : AI_REASON[ai.reason] || AI_REASON.offline}</small>
        </div>
        {ai && (ai.ok ? <CheckCircle2 size={18} className="ss-ok" /> : <button className="qb-mini" onClick={() => setOpenAi(!openAi)}>How to connect <ChevronDown size={12} /></button>)}
      </div>
      {ai && !ai.ok && openAi && (
        <ol className="ss-steps">
          {ai.reason === "not_deployed" && (
            <li>In Supabase, open <b>Edge Functions → Deploy a new function</b>, name it <code>ai-write</code>, and paste the code from <a href={`${REPO}/supabase/functions/ai-write/index.ts`} target="_blank" rel="noreferrer">supabase/functions/ai-write/index.ts <ExternalLink size={11} /></a>. (Or run <code>supabase functions deploy ai-write</code>.)</li>
          )}
          <li>Get an API key at <a href="https://console.anthropic.com" target="_blank" rel="noreferrer">console.anthropic.com <ExternalLink size={11} /></a> (API Keys → Create key).</li>
          <li>In Supabase, open <b>Edge Functions → Secrets</b>, add <code>ANTHROPIC_API_KEY</code> and paste the key.</li>
          <li>Come back here and tap <b>Check again</b>.</li>
        </ol>
      )}
      {ai && !ai.ok && <button className="ghost-sm ss-again" onClick={checkAi} disabled={busy === "ai"}>{busy === "ai" ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Check again</button>}

      {/* Email from inside the app */}
      <div className={`ss-row ${mail ? (mail.ok ? (mail.domain ? "ok" : "") : "bad") : ""}`} id="email">
        <Mail size={18} />
        <div className="grow">
          <b>Email</b>
          <small>{!mail ? "Checking…" : mail.ok
            ? (mail.domain ? "Connected. Test emails (and client emails as they're added) send from inside the app."
              : "Connected, but only to your own email: until your website's domain is verified in Resend, email can only go to the address you signed up to Resend with. Tests to yourself work.")
            : EMAIL_REASON[mail.reason] || EMAIL_REASON.offline}</small>
        </div>
        {mail && (mail.ok && mail.domain ? <CheckCircle2 size={18} className="ss-ok" /> : <button className="qb-mini" onClick={() => setOpenMail(!openMail)}>{mail.ok ? "Verify domain" : "How to connect"} <ChevronDown size={12} /></button>)}
      </div>
      {mail && !(mail.ok && mail.domain) && openMail && (
        <ol className="ss-steps">
          {mail.reason === "not_deployed" && (
            <li>In Supabase, open <b>Edge Functions → Deploy a new function</b>, name it <code>email-send</code>, and paste the code from <a href={`${REPO}/supabase/functions/email-send/index.ts`} target="_blank" rel="noreferrer">supabase/functions/email-send/index.ts <ExternalLink size={11} /></a>.</li>
          )}
          {!mail.ok && <li>Sign up free at <a href="https://resend.com" target="_blank" rel="noreferrer">resend.com <ExternalLink size={11} /></a> with the email you want tests sent to, then open <b>API Keys → Create API key</b> and copy it.</li>}
          {!mail.ok && <li>In Supabase, open <b>Edge Functions → Secrets</b>, add <code>RESEND_API_KEY</code> and paste the key.</li>}
          <li>To email clients (not just yourself): in Resend open <b>Domains → Add domain</b>, enter your website (e.g. edenslandscapedesign.com) and add the records it shows in your website&rsquo;s DNS settings (Wix: Domains → Manage DNS records).</li>
          <li>Once Resend says the domain is verified, add a Supabase secret <code>EMAIL_FROM</code> such as <code>Edens Sprinklers &lt;quotes@edenslandscapedesign.com&gt;</code>.</li>
          <li>Come back here and tap <b>Check again</b>.</li>
        </ol>
      )}
      {mail && !(mail.ok && mail.domain) && <button className="ghost-sm ss-again" onClick={checkMail} disabled={busy === "mail"}>{busy === "mail" ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Check again</button>}

      {/* Database updates */}
      <div className={`ss-row ${db ? (n ? "bad" : "ok") : ""}`} id="database">
        <Database size={18} />
        <div className="grow">
          <b>{!db ? "Database" : n ? `Your database needs ${n} update${n === 1 ? "" : "s"}` : "Database is up to date"}</b>
          <small>{!db ? "Checking…" : n ? "Until they're run, these features show \"isn't switched on yet\": " + db.missing.map((u) => u.what.toLowerCase()).join(", ") + "." : `All ${db.checked} updates are in.`}</small>
        </div>
        {db && (n ? <button className="qb-mini" onClick={() => setOpenDb(!openDb)}>{openDb ? "Hide" : "Show"} <ChevronDown size={12} /></button> : <CheckCircle2 size={18} className="ss-ok" />)}
      </div>
      {db && n > 0 && openDb && (
        <>
          <ul className="ss-list">
            {db.missing.map((u) => (
              <li key={u.code}><AlertCircle size={14} /><span className="grow"><b>{u.file}</b> <small className="muted">· {u.what}</small></span>
                <a className="qb-mini" href={`${REPO}/supabase/${u.file}`} target="_blank" rel="noreferrer">Open <ExternalLink size={11} /></a></li>
            ))}
          </ul>
          <ol className="ss-steps">
            <li>In Supabase, open <b>SQL Editor → New query</b>.</li>
            <li>Open each file above <b>in this order</b>, copy everything, paste it in and tap <b>Run</b>. Each one is safe to run more than once.</li>
            <li>Come back here and tap <b>Check again</b>.</li>
          </ol>
        </>
      )}
      {db && n > 0 && <button className="ghost-sm ss-again" onClick={checkDb} disabled={busy === "db"}>{busy === "db" ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Check again</button>}
      {db && <p className="muted small">023 (live invoice updates) can&rsquo;t be checked from the app. Run it once along with the others.</p>}
    </section>
  );
}
