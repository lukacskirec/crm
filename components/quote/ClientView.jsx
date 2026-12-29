"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, Printer, Send, X, Check, Mail, MessageSquare, ExternalLink, Loader2, AlertTriangle, FlaskConical, ScrollText, Save, LayoutTemplate, Sparkles, ChevronDown } from "lucide-react";
import StepHead from "@/components/quote/StepHead";
import { mediaUrl } from "@/lib/quoteBuilder";
import { SHOW_OPTIONS, loadGallery, loadTemplates } from "@/lib/quotePresentation";
import { emailStatus, sendEmail, EMAIL_REASON } from "@/lib/email";
import EmailButton from "@/components/EmailButton";
import { QuoteView, DEFAULT_SHOW } from "@/components/PublicQuote";
import { moneyIn } from "@/lib/quoteMath";
import { isManager } from "@/components/AppShell";
import { loadContractTemplates, loadOwnerSignature, hasTemplateFor } from "@/lib/contracts";
import ContractWizard from "@/components/ContractWizard";
import SuggestText from "@/components/SuggestText";
import { QUOTE_TERMS } from "@/lib/suggestions";
import { greetName, billedTo } from "@/lib/billing";

// "What the client sees": show/hide, past-projects gallery, terms, template, preview, PDF, test send, review & send.
export default function ClientView({ q, set, canEdit, account, services, settings, totals, onSave, onSaveLeave, busy, TextTools, review, setReview, onSaveTemplate }) {
  const [cvOpen, setCvOpen] = useState(false); // "What the customer sees" starts folded
  const show = { ...DEFAULT_SHOW, ...(q.show || {}) };
  const [gallery, setGallery] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [sheet, setSheet] = useState(null); // preview | test | review | print
  const [testTo, setTestTo] = useState((account && account.user && account.user.email) || "");
  const [link, setLink] = useState("");
  const Tools = TextTools || (() => null);
  const company = (account.company && account.company.name) || "Your company";
  const cloudOk = account && account.mode === "cloud";
  const galleryService = q.gallery_service || q.service || "";

  const [contracts, setContracts] = useState(null);
  const [ownerSig, setOwnerSig] = useState(null);
  const [wizard, setWizard] = useState(false);
  const refreshContracts = () => { loadContractTemplates().then(setContracts); loadOwnerSignature(account).then(setOwnerSig); };
  useEffect(() => { loadTemplates().then(setTemplates); refreshContracts(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => { if (show.gallery && galleryService) loadGallery(galleryService).then(setGallery); else setGallery([]); }, [show.gallery, galleryService]);

  const toggleShow = (k) => set({ show: { ...show, [k]: !show[k] } });
  const picked = (path) => !q.gallery_photos || q.gallery_photos.includes(path);
  const togglePhoto = (path) => {
    const all = gallery.map((g) => g.path);
    const cur = q.gallery_photos || all;
    set({ gallery_photos: cur.includes(path) ? cur.filter((x) => x !== path) : [...cur, path] });
  };
  const defaultTerms = (settings.terms || {})[q.service] || (settings.terms || {})._all || "";
  const template = templates.find((t) => t.id === q.template_id) || templates.find((t) => t.is_default) || null;

  // what the preview / PDF shows: the quote as it stands right now
  const viewData = {
    ...q, company, status: "sent", preview: true, template,
    items: (q.items || []).map((it) => (q.columns && q.columns.qty === false ? { ...it, qty: 1 } : it)),
    gallery: show.gallery ? gallery.filter((g) => picked(g.path)) : [],
  };

  async function openTest() {
    const saved = await onSave();
    if (!saved || !saved.token) return;
    setLink(`${window.location.origin}/q/${saved.token}?test=1`);
    setSheet("test");
  }
  // While the preview is open, take the rest of the app out of the page so the phone lays the preview out at
  // exactly the screen width (a wider editor behind it was stretching the page and pushing prices off the edge).
  const previewing = sheet === "preview" || sheet === "print";
  useEffect(() => {
    if (!previewing) return;
    const y = window.scrollY;
    document.documentElement.classList.add("qb-previewing");
    return () => { document.documentElement.classList.remove("qb-previewing"); window.scrollTo(0, y); };
  }, [previewing]);
  function printPdf() {
    setSheet("print");
    setTimeout(() => window.print(), 350);
  }

  const shown = SHOW_OPTIONS.filter((o) => show[o.key]).map((o) => o.label);
  const checks = [
    { ok: !!q.client_name.trim(), label: q.client_name.trim() ? `For ${q.client_name}` : "Add who the quote is for" },
    { ok: !!(q.phone || q.email), label: q.phone || q.email ? `Send to ${[q.phone, q.email].filter(Boolean).join(" / ")}` : "No phone or email: you can still copy the link" , warn: true },
    { ok: (q.items || []).some((it) => !it.optional && Number(it.price) > 0), label: `${(q.items || []).length} line item${(q.items || []).length === 1 ? "" : "s"}, total ${moneyIn(totals.total, q.currency)}` },
    { ok: !!q.valid_until, label: q.valid_until ? `Valid until ${new Date(`${q.valid_until}T12:00:00`).toLocaleDateString("en-CA", { dateStyle: "medium" })}` : "No expiry date", warn: true },
    { ok: true, label: `Client sees: ${shown.join(", ") || "only the total"}` },
  ];
  const svcLabel = (services.find((s) => s.key === q.service) || {}).label || "";
  const ownTemplate = (contracts || []).find((t) => t.service === (q.service || ""));
  if (contracts && cloudOk) {
    const has = hasTemplateFor(contracts, q.service);
    const ready = has && !!ownerSig;
    checks.push({
      ok: ready, warn: true,
      label: ready ? "Contract ready: they'll sign it after approving"
        : !has ? `No contract set up${svcLabel ? ` for ${svcLabel}` : ""}: they won't get one to sign` : "Contract wording is ready, but the owner hasn't signed yet",
      action: !ready && isManager(account) ? { label: has ? "Sign now" : "Set up (2 min)", run: () => setWizard(true) } : null,
    });
  }

  return (
    <section className="panel qb-view">
      <StepHead n={5} title="Review & Send" sub="Check the details, then save or preview." />
      <div className="qb-summary">
        <div className="qrow"><span>Customer</span><b>{q.client_name.trim() || "Not selected"}{q.attn ? <em className="attn-line">Attn: {q.attn}</em> : null}</b></div>
        <div className="qrow"><span>Service</span><b>{svcLabel || "Not chosen"}</b></div>
        <div className="qrow"><span>Valid until</span><b>{q.valid_until ? new Date(`${q.valid_until}T12:00:00`).toLocaleDateString("en-CA", { dateStyle: "medium" }) : "No expiry"}</b></div>
        <div className="qb-totalbox"><span>Quote total</span><b>{moneyIn(totals.total, q.currency)}</b>
          {totals.deposit > 0 && <small>{moneyIn(totals.deposit, q.currency)} deposit · {moneyIn(totals.balance, q.currency)} balance</small>}</div>
      </div>
      <div className={`qb-cv${cvOpen ? " open" : ""}`}>
        <button type="button" className="qb-cv-head" onClick={() => setCvOpen(!cvOpen)} aria-expanded={cvOpen}>
          <Eye size={16} /><b className="grow">What the customer sees</b>
          <small className="muted">{SHOW_OPTIONS.filter((o) => show[o.key]).length} of {SHOW_OPTIONS.length} shown</small>
          <ChevronDown size={17} className="qb-chev" />
        </button>
        {cvOpen && (
          <div className="qb-cv-body">
          <div className="qb-show">
            {SHOW_OPTIONS.map((o) => (
              <label key={o.key} className="qb-switch">
                <input type="checkbox" checked={!!show[o.key]} onChange={() => toggleShow(o.key)} disabled={!canEdit} />
                <span>{o.label}{o.hint && !show[o.key] && <small className="muted"> ({o.hint})</small>}</span>
              </label>
            ))}
          </div>

          {show.gallery && (
            <div className="field"><span>Gallery</span>
              <select className="qb-select" value={galleryService} onChange={(e) => set({ gallery_service: e.target.value, gallery_photos: null })} disabled={!canEdit}>
                <option value="">Choose a service gallery</option>
                {services.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              {canEdit && q.service && (
                <div className="row-actions" style={{ justifyContent: "flex-start" }}>
                  <button type="button" className="qb-mini" onClick={async () => {
                    const g = await loadGallery(q.service);
                    set({ gallery_service: q.service, gallery_photos: g.length ? g.slice(0, 6).map((x) => x.path) : null });
                  }}><Sparkles size={14} /> Suggest for {svcLabel || "this service"}</button>
                </div>
              )}
              {galleryService && gallery.length === 0 && <small className="muted">No photos in this gallery yet. Add some in Settings → Past project galleries.</small>}
              {gallery.length > 0 && canEdit && <small className="muted">Tap photos to choose which ones the customer sees.</small>}
              {gallery.length > 0 && (
                <div className="gal-grid sm">
                  {gallery.map((g) => (
                    <button type="button" key={g.id} className={`gal-cell${picked(g.path) ? " on" : " off"}`} onClick={() => canEdit && togglePhoto(g.path)} aria-pressed={picked(g.path)}>
                      <img src={mediaUrl(g.path)} alt="" loading="lazy" />{picked(g.path) && <span className="gal-tick"><Check size={13} /></span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        )}
      </div>

      {show.terms && (
        <div className="field">
          <span className="qb-label-row"><span><ScrollText size={14} /> Terms and conditions</span>
            {canEdit && defaultTerms && defaultTerms !== q.terms && <button type="button" className="qb-mini" onClick={() => set({ terms: defaultTerms })}>Use default terms</button>}
          </span>
          <SuggestText multiline rows={4} value={q.terms || ""} onChange={(e) => set({ terms: e.target.value })} disabled={!canEdit} spellCheck suggestion={defaultTerms || QUOTE_TERMS} />
          {canEdit && <Tools value={q.terms || ""} onChange={(v) => set({ terms: v })} />}
        </div>
      )}

      {templates.length > 0 && (
        <label className="field"><span>Template</span>
          <select className="qb-select" value={q.template_id || ""} onChange={(e) => set({ template_id: e.target.value || null })} disabled={!canEdit}>
            <option value="">Default{templates.find((t) => t.is_default) ? ` (${templates.find((t) => t.is_default).name})` : ""}</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}

      {canEdit && (
        <button type="button" className="abtn qb-save-big" onClick={() => (onSaveLeave ? onSaveLeave() : onSave())} disabled={busy}>
          {busy ? <Loader2 size={20} className="spin" /> : <><Save size={19} /> Save Quote</>}
        </button>
      )}
      <div className="qb-view-btns">
        <button type="button" className="ghost-sm" onClick={() => setSheet("preview")}><Eye size={16} /> Preview</button>
        {onSaveTemplate && <button type="button" className="ghost-sm" onClick={onSaveTemplate}><LayoutTemplate size={16} /> Save as template</button>}
        <button type="button" className="ghost-sm" onClick={printPdf}><Printer size={16} /> PDF</button>
        {canEdit && <button type="button" className="ghost-sm" onClick={openTest} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : <FlaskConical size={16} />} Send test to me</button>}
      </div>

      {(sheet === "preview" || sheet === "print") && typeof document !== "undefined" && createPortal(
        // rendered straight into <body> so nothing in the editor can squeeze or clip it (screen and PDF)
        <div className="qb-preview-wrap" onClick={() => setSheet(null)}>
          <div className="qb-preview-bar" onClick={(e) => e.stopPropagation()}>
            <b>Preview</b><span className="grow" />
            <button className="ghost-sm" onClick={() => window.print()}><Printer size={15} /> PDF</button>
            <button className="icon-plain" onClick={() => setSheet(null)} aria-label="Close preview"><X size={22} /></button>
          </div>
          <div className="pq qb-print-area" onClick={(e) => e.stopPropagation()}>
            <QuoteView q={viewData} />
          </div>
        </div>,
        document.body
      )}

      {sheet === "test" && (
        <div className="dash-overlay" onClick={() => setSheet(null)}>
          <div className="dash-sheet glass qshare" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Send test to me">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setSheet(null)} aria-label="Close"><X size={22} /></button>
            <div className="qshare-icon"><FlaskConical size={26} /></div>
            <h2>Send a test to yourself</h2>
            <p className="muted">This link shows the quote exactly as your client will see it, marked as a preview. It can&rsquo;t be approved until you send it for real.</p>
            <div className="invite-link"><code>{link}</code></div>
            <label className="field qshare-to"><span>Send the test to</span>
              <input type="email" inputMode="email" autoComplete="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Your email" /></label>
            <div className="qshare-btns">
              <EmailButton account={account} to={testTo.trim()} test sentLabel="Emailed"
                subject={`${billedTo(q) ? `Quote for ${q.client_name}` : "Your quote"} from ${company}${q.title ? ` – ${q.title}` : ""}`}
                text={`Hi ${greetName(q)},\n\nHere's your quote from ${company}. Tap the button below to view it and approve it online.`}
                button={{ label: "View your quote", url: link }} logo={template && template.logo_path ? mediaUrl(template.logo_path) : ""} color={(template && template.color) || ""}>
                <Mail size={20} /><span>Email me</span>
              </EmailButton>
              <a href={`sms:?&body=${encodeURIComponent(`Test quote: ${link}`)}`}><MessageSquare size={20} /><span>Text me</span></a>
              <a href={link} target="_blank" rel="noreferrer"><ExternalLink size={20} /><span>Open</span></a>
            </div>
          </div>
        </div>
      )}

      {wizard && (
        <ContractWizard account={account} service={ownTemplate || !hasTemplateFor(contracts || [], q.service) ? q.service || "" : ""}
          serviceLabel={ownTemplate || !hasTemplateFor(contracts || [], q.service) ? svcLabel : ""}
          existing={ownTemplate || (contracts || []).find((t) => t.service === "")}
          onClose={() => setWizard(false)} onSaved={() => { setWizard(false); refreshContracts(); }} />
      )}
      {review && (
        <ReviewSheet checks={checks} onClose={() => setReview(false)} onPreview={() => { setReview(false); setSheet("preview"); }}
          onSend={async () => { setReview(false); await onSave("sent"); }} busy={busy} account={account} q={q} template={template}
          prepareTest={async () => { const saved = await onSave(); return saved && saved.token ? `${window.location.origin}/q/${saved.token}?test=1` : null; }} />
      )}
    </section>
  );
}

function ReviewSheet({ checks, onClose, onPreview, onSend, busy, account, q, prepareTest, template }) {
  const blocking = checks.some((c) => !c.ok && !c.warn);
  const me = (account && account.user) || {};
  const [test, setTest] = useState({ open: false, phone: (account && account.profile && account.profile.phone) || "", email: me.email || "", sms: false, mail: true, link: "", busy: false, sent: [], err: "", mailErr: "" });
  const [mailOk, setMailOk] = useState(null); // { ok, reason } — can the app send email itself?
  useEffect(() => { if (test.open && !mailOk) emailStatus(account).then(setMailOk); }, [test.open, mailOk, account]);
  const company = (account && account.company && account.company.name) || "us";
  const first = greetName(q);
  // exactly what the client gets (same wording as the real send), labelled as a test
  const clientText = (link) => `Hi ${first}, here's your quote from ${company}: ${link}`;
  const testText = (link) => `TEST (only you got this): ${clientText(link)}`;
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(test.email).trim());
  const mark = (how) => setTest((t) => ({ ...t, sent: [...new Set([...t.sent, how])] }));
  // one tap: save a test link, then email it from inside the app
  async function sendTest() {
    setTest((t) => ({ ...t, busy: true, err: "", mailErr: "" }));
    const link = test.link || await prepareTest();
    if (!link) { setTest((t) => ({ ...t, busy: false, err: "Couldn't save the quote for a test. Check it and try again." })); return; }
    let mailErr = "";
    let sent = test.sent;
    if (test.mail && mailOk && mailOk.ok) {
      const r = await sendEmail({
        to: String(test.email).trim(), test: true,
        subject: `${billedTo(q) ? `Quote for ${q.client_name}` : "Your quote"} from ${company}${q.title ? ` – ${q.title}` : ""}`,
        text: `Hi ${first},\n\nHere's your quote from ${company}. Tap the button below to view it${q.status === "draft" ? ", pick any options" : ""} and approve it online.`,
        button: { label: "View your quote", url: link },
        logo: template && template.logo_path ? mediaUrl(template.logo_path) : "", color: (template && template.color) || "",
      });
      if (r.error) mailErr = r.error; else sent = [...new Set([...sent, "email"])];
    }
    setTest((t) => ({ ...t, busy: false, link, mailErr, sent }));
  }
  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Review and send">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <h2>Review &amp; send</h2>

        <div className={`rs-test${test.open ? " open" : ""}`}>
          {!test.open ? (
            <button type="button" className="rs-test-head" onClick={() => setTest({ ...test, open: true })}>
              <FlaskConical size={17} /><span className="grow"><b>Send a test to me</b><small>See exactly what your client gets, before they do</small></span>
            </button>
          ) : (
            <>
              <div className="rs-test-top"><FlaskConical size={17} /><b className="grow">Send a test to me</b><button type="button" className="icon-plain" onClick={() => setTest({ ...test, open: false })} aria-label="Close test"><X size={16} /></button></div>
              <label className="rs-test-opt"><input type="checkbox" checked={test.mail} onChange={(e) => setTest({ ...test, mail: e.target.checked })} /> Email to
                <input type="email" inputMode="email" autoComplete="email" value={test.email} onChange={(e) => setTest({ ...test, email: e.target.value, sent: test.sent.filter((x) => x !== "email") })} placeholder="Your email" aria-label="Your email" /></label>
              <label className="rs-test-opt"><input type="checkbox" checked={test.sms} onChange={(e) => setTest({ ...test, sms: e.target.checked })} /> Text to
                <input type="tel" inputMode="tel" value={test.phone} onChange={(e) => setTest({ ...test, phone: e.target.value })} placeholder="Your mobile" aria-label="Your mobile" /></label>

              {test.mail && mailOk && !mailOk.ok && (
                <p className="rs-test-warn"><AlertTriangle size={14} /> <span>{EMAIL_REASON[mailOk.reason] || EMAIL_REASON.offline} {isManager(account)
                  ? <a className="link" href="/settings#email">Connect email</a> : "Ask your manager to connect email."} Until then, use Open in Mail below.</span></p>
              )}

              <button type="button" className="primary-sm rs-test-send" disabled={test.busy || (!test.sms && !test.mail) || (test.mail && !validEmail) || (test.mail && !mailOk)} onClick={sendTest}>
                {test.busy ? <Loader2 size={15} className="spin" /> : <><Send size={15} /> {test.mail && mailOk && mailOk.ok ? (test.sent.includes("email") ? "Send the test email again" : "Send test email") : "Make test"}</>}
              </button>
              {test.mail && !validEmail && test.email && <small className="field-hint">That email address doesn&rsquo;t look right.</small>}
              {test.sent.includes("email") && <p className="rs-test-done"><Check size={15} /> Test emailed to {String(test.email).trim()}. Check your inbox (and junk folder). When it looks right, send it to the client below.</p>}
              {test.mailErr && <p className="auth-msg">{test.mailErr}</p>}

              {test.link && (
                <div className="qshare-btns rs-test-btns">
                  {test.sms && <a href={`sms:${String(test.phone).replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(testText(test.link))}`} onClick={() => mark("text")}><MessageSquare size={20} /><span>Text it to me</span></a>}
                  {test.mail && !(mailOk && mailOk.ok) && <a href={`mailto:${test.email}?subject=${encodeURIComponent(`TEST: Your quote from ${company}`)}&body=${encodeURIComponent(testText(test.link))}`} onClick={() => mark("email-app")}><Mail size={20} /><span>Open in Mail</span></a>}
                  <a href={test.link} target="_blank" rel="noreferrer" onClick={() => mark("opened")}><ExternalLink size={20} /><span>Open it</span></a>
                </div>
              )}
              <small className="muted">Saves the quote, but doesn&rsquo;t mark it Sent or change anything the client sees. The test link shows &ldquo;Test copy&rdquo;, can&rsquo;t be approved, and doesn&rsquo;t count as the client opening it.{test.sms ? " Texts open your phone\u2019s Messages until texting is connected." : ""}</small>
              {test.err && <p className="auth-msg">{test.err}</p>}
            </>
          )}
        </div>

        <ul className="qb-checks">
          {checks.map((c) => (
            <li key={c.label} className={c.ok ? "ok" : c.warn ? "warn" : "bad"}>
              {c.ok ? <Check size={16} /> : <AlertTriangle size={16} />}<span>{c.label}</span>
              {c.action && <button type="button" className="ghost-sm qb-check-btn" onClick={c.action.run}>{c.action.label}</button>}
            </li>
          ))}
        </ul>
        <div className="row-actions">
          <button className="ghost-sm" onClick={onPreview}><Eye size={16} /> Preview</button>
          <button className="primary-sm" onClick={onSend} disabled={busy || blocking}>{busy ? <Loader2 size={16} className="spin" /> : <><Send size={16} /> Send to client</>}</button>
        </div>
      </div>
    </div>
  );
}
