"use client";

import { useEffect, useState } from "react";
import { Loader2, FileSignature, ShieldAlert, PenLine, Check } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadServices } from "@/lib/quoteBuilder";
import { loadContractTemplates, loadOwnerSignature, saveOwnerSignature } from "@/lib/contracts";
import ContractWizard from "@/components/ContractWizard";
import SignatureInput from "@/components/SignatureInput";

// Owners and managers: contract wording per service, and the owner's saved signature.
export default function ContractSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const isOwner = account && account.profile && account.profile.role === "owner";
  const [services, setServices] = useState([]);
  const [templates, setTemplates] = useState(null);
  const [sig, setSig] = useState(undefined);
  const [wizard, setWizard] = useState(null);
  const [resign, setResign] = useState(false);
  const [signName, setSignName] = useState("");
  const [signImg, setSignImg] = useState("");
  const [msg, setMsg] = useState("");

  const refresh = async () => {
    setTemplates(await loadContractTemplates());
    const s = await loadOwnerSignature(account);
    setSig(s);
    setSignName((s && s.signer_name) || (account.profile && account.profile.full_name) || "");
  };
  useEffect(() => {
    if (!allowed) return;
    loadServices(account).then(setServices);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);
  if (!allowed) return null;

  const rows = [{ key: "", label: "All services (used when a service has none of its own)" }, ...services];
  const find = (k) => (templates || []).find((t) => t.service === k);

  async function saveSig() {
    const e = await saveOwnerSignature(account, signName, (sig && sig.signer_title) || "Owner", signImg);
    if (e) return setMsg(e);
    setResign(false);
    setMsg("Signature saved.");
    refresh();
  }

  return (
    <section className="panel">
      <h2><FileSignature size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Contracts</h2>
      <p className="muted small">When a client approves a quote, a contract with your saved signature is made for them to sign online.</p>
      <p className="cw-lawyer"><ShieldAlert size={15} /> Have a lawyer review your contract wording once before clients sign. Crewly isn&rsquo;t a law firm.</p>

      {templates === null ? <Loader2 className="spin" size={18} /> : (
        <ul className="tag-rows">
          {rows.map((r) => {
            const t = find(r.key);
            return (
              <li key={r.key || "all"}>
                <span>{r.label}{t && <span className="tpl-default" style={{ color: "#4ade80" }}><Check size={11} /> Set up</span>}</span>
                <button className="ghost-sm" onClick={() => setWizard({ service: r.key, label: r.key ? r.label : "", existing: t })}>{t ? "Edit" : "Set up"}</button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="field"><span>Owner&rsquo;s signature</span>
        {sig === undefined ? <Loader2 className="spin" size={18} /> : sig && !resign ? (
          <div className="cs-sig">
            <img src={sig.signature} alt={`Signature of ${sig.signer_name}`} />
            <div className="grow"><b>{sig.signer_name}</b><span className="muted small">{sig.signer_title} · signed {new Date(sig.signed_at).toLocaleDateString("en-CA", { dateStyle: "medium" })}</span></div>
            {isOwner && <button className="ghost-sm" onClick={() => setResign(true)}><PenLine size={15} /> Sign again</button>}
          </div>
        ) : isOwner ? (
          <>
            <input className="cs-name" value={signName} onChange={(e) => setSignName(e.target.value)} placeholder="Your full name" />
            <SignatureInput name={signName} onChange={setSignImg} />
            <div className="row-actions">
              {resign && <button className="ghost-sm" onClick={() => setResign(false)}>Cancel</button>}
              <button className="primary-sm" onClick={saveSig} disabled={!signName.trim() || !signImg}>Save signature</button>
            </div>
          </>
        ) : <small className="muted">The owner signs here once. Until then, contracts aren&rsquo;t made.</small>}
      </div>
      {msg && <p className="muted small">{msg}</p>}

      {wizard && (
        <ContractWizard account={account} service={wizard.service} serviceLabel={wizard.label} existing={wizard.existing}
          onClose={() => setWizard(null)} onSaved={() => { setWizard(null); refresh(); setMsg("Contract saved."); }} />
      )}
    </section>
  );
}
