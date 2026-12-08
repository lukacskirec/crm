"use client";

import { useEffect, useState } from "react";
import { Loader2, Wallet, Check, CreditCard, Landmark, FileText, Banknote, ExternalLink } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { PAY_OPTIONS, loadPaySettings, savePaySettings } from "@/lib/invoicePay";
import { setupMsg } from "@/lib/dbUpdates";

const ICON = { card: CreditCard, etransfer: Landmark, cheque: FileText, cash: Banknote };

// Settings → Getting paid: which payment options clients see on their invoice, and the details for each.
export default function PaymentSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [p, setP] = useState(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!allowed) return;
    loadPaySettings(account).then(({ pay, ready: r }) => {
      setReady(r);
      setP({ methods: ["etransfer", "card", "cheque"], etransfer_email: (account.user && account.user.email) || "", etransfer_autodeposit: true, ...pay });
    });
  }, [allowed, account]);
  if (!allowed) return null;
  if (!p) return <section className="panel" id="getting-paid"><h2><Wallet size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Getting paid</h2><Loader2 className="spin" /></section>;

  const on = (k) => (p.methods || []).includes(k);
  const toggle = (k) => setP({ ...p, methods: on(k) ? p.methods.filter((x) => x !== k) : [...(p.methods || []), k] });
  const set = (patch) => setP({ ...p, ...patch });
  const cardOk = /^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com|donate\.stripe\.com|[\w.-]+)\//.test(p.card_link || "");

  async function save() {
    setBusy(true); setMsg("");
    const err = await savePaySettings(account, p);
    setBusy(false);
    setMsg(err || "Saved. Clients see these options on their invoice.");
  }

  return (
    <section className="panel ps" id="getting-paid">
      <h2><Wallet size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Getting paid</h2>
      <p className="muted small">The payment options clients see under &ldquo;How would you like to pay?&rdquo; when they open an invoice you sent.</p>
      {!ready && <p className="auth-msg">{setupMsg("035")}</p>}

      {PAY_OPTIONS.map((o) => {
        const I = ICON[o.key];
        return (
          <div key={o.key} className={`ps-opt${on(o.key) ? " on" : ""}`}>
            <label className="ps-head">
              <span className="ps-ico"><I size={18} /></span>
              <span className="grow"><b>{o.label}</b><small className="muted">{o.sub}</small></span>
              <input type="checkbox" className="ps-switch" checked={on(o.key)} onChange={() => toggle(o.key)} aria-label={`Offer ${o.label}`} />
            </label>
            {on(o.key) && o.key === "etransfer" && (
              <div className="ps-body">
                <label className="field"><span>Send e-Transfers to</span><input type="email" inputMode="email" value={p.etransfer_email || ""} onChange={(e) => set({ etransfer_email: e.target.value })} placeholder="payments@yourcompany.ca" /></label>
                <label className="toggle-row"><input type="checkbox" checked={p.etransfer_autodeposit !== false} onChange={(e) => set({ etransfer_autodeposit: e.target.checked })} />
                  <span><b>Autodeposit is on</b><small className="muted"> No security question needed. Turn this off if your bank asks for one.</small></span></label>
                {p.etransfer_autodeposit === false && (
                  <label className="field"><span>What should clients use for the security question?</span><input value={p.etransfer_note || ""} onChange={(e) => set({ etransfer_note: e.target.value })} placeholder="Question: Company name? Answer: edens" /></label>
                )}
                {!p.etransfer_email && <p className="field-hint">Add the email or e-Transfers won&rsquo;t show.</p>}
              </div>
            )}
            {on(o.key) && o.key === "card" && (
              <div className="ps-body">
                <label className="field"><span>Your Stripe payment link</span><input type="url" inputMode="url" value={p.card_link || ""} onChange={(e) => set({ card_link: e.target.value.trim() })} placeholder="https://buy.stripe.com/…" /></label>
                {p.card_link && !cardOk && <p className="field-hint">That doesn&rsquo;t look like a link. It should start with https://</p>}
                <details className="ps-help"><summary>How to make one (5 minutes, free to set up)</summary>
                  <ol>
                    <li>Sign in at <a href="https://dashboard.stripe.com/payment-links" target="_blank" rel="noreferrer">dashboard.stripe.com <ExternalLink size={11} /></a> (or make a free Stripe account).</li>
                    <li><b>Payment links → New</b>, choose <b>Customers choose what to pay</b>, name it &ldquo;Invoice payment&rdquo;.</li>
                    <li>Turn on <b>Apple Pay / Google Pay</b>, then <b>Create link</b>, copy it and paste it here.</li>
                  </ol>
                  <p className="muted small">Clients see the amount to pay and type it on Stripe&rsquo;s page. Stripe charges its usual card fee. Record the payment here when it shows in Stripe.</p>
                </details>
                <label className="field"><span>Note under the card button <em className="opt">optional</em></span><input value={p.card_note || ""} onChange={(e) => set({ card_note: e.target.value })} placeholder="e.g. A 3% card fee applies." /></label>
                {!p.card_link && <p className="field-hint">Add your link or the card option won&rsquo;t show.</p>}
              </div>
            )}
            {on(o.key) && o.key === "cheque" && (
              <div className="ps-body">
                <label className="field"><span>Make cheques payable to</span><input value={p.cheque_to || ""} onChange={(e) => set({ cheque_to: e.target.value })} placeholder={account.company.name} /></label>
                <label className="field"><span>Where to send it <em className="opt">optional</em></span><input value={p.cheque_note || ""} onChange={(e) => set({ cheque_note: e.target.value })} placeholder="Hand it to the crew, or mail to 123 Main St, Newmarket ON" /></label>
              </div>
            )}
          </div>
        );
      })}
      {msg && <p className={`auth-msg${/^Saved/.test(msg) ? " ok" : ""}`}>{msg}</p>}
      <div className="row-actions"><button className="primary-sm" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Save</button></div>
    </section>
  );
}
