"use client";

import { useEffect, useState } from "react";
import { X, Loader2, Sparkles, FileText, ArrowLeft, Check, ShieldAlert } from "lucide-react";
import { CONTRACT_QUESTIONS, starterContract, saveContractTemplate, loadOwnerSignature, saveOwnerSignature } from "@/lib/contracts";
import { aiReady, aiCall } from "@/lib/ai";
import SignatureInput from "@/components/SignatureInput";

const PLACEHOLDERS = "{{client_name}} {{job_address}} {{scope}} {{price_table}} {{total}} {{deposit}} {{balance}} {{start_date}} {{company}} {{date}}";

// Set up the contract for a service: answer a few questions → AI (or a simple version) writes it →
// edit → save. Then the owner signs once if they haven't yet.
export default function ContractWizard({ account, service, serviceLabel, existing, onClose, onSaved }) {
  const [step, setStep] = useState(existing && existing.body ? "edit" : "questions");
  const [answers, setAnswers] = useState((existing && existing.answers) || {});
  const [body, setBody] = useState((existing && existing.body) || "");
  const [ai, setAi] = useState(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sig, setSig] = useState(null);
  const [signName, setSignName] = useState((account.profile && account.profile.full_name) || "");
  const [signTitle, setSignTitle] = useState("Owner");
  const [signImg, setSignImg] = useState("");
  const isOwner = account.profile && account.profile.role === "owner";

  useEffect(() => { aiReady(account).then(setAi); loadOwnerSignature(account).then(setSig); }, [account]);

  async function draftWithAI() {
    setBusy("ai");
    setErr("");
    const res = await aiCall({ action: "contract", service: serviceLabel || "all services", company: (account.company && account.company.name) || "", answers });
    setBusy("");
    if (res.error) return setErr(res.error);
    setBody(res.text);
    setStep("edit");
  }
  function draftSimple() {
    setBody(starterContract(answers, serviceLabel));
    setStep("edit");
  }
  async function save() {
    setBusy("save");
    setErr("");
    const e = await saveContractTemplate(account, service, answers, body);
    setBusy("");
    if (e) return setErr(e);
    if (!sig && isOwner) setStep("sign");
    else onSaved();
  }
  async function saveSig() {
    setBusy("sig");
    const e = await saveOwnerSignature(account, signName, signTitle, signImg);
    setBusy("");
    if (e) return setErr(e);
    onSaved();
  }

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass cw" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Contract setup">
        <div className="grab" />
        <button type="button" className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>

        {step === "questions" && (
          <>
            <h2>Contract for {serviceLabel || "all services"}</h2>
            <p className="muted small">Answer what applies (skip the rest). Crewly turns your answers into a contract your clients sign after approving a quote. You only do this once.</p>
            {CONTRACT_QUESTIONS.map((qn) => (
              <label key={qn.key} className="field"><span>{qn.label}</span>
                <textarea rows={2} spellCheck value={answers[qn.key] || ""} placeholder={qn.placeholder}
                  onChange={(e) => setAnswers({ ...answers, [qn.key]: e.target.value })} />
              </label>
            ))}
            {err && <p className="auth-msg">{err}</p>}
            <div className="cw-btns">
              <button className="primary-sm" onClick={draftWithAI} disabled={!ai || busy === "ai"} title={ai ? "" : "AI isn't set up yet"}>
                {busy === "ai" ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />} Write it with AI
              </button>
              <button className="ghost-sm" onClick={draftSimple}><FileText size={16} /> Simple version</button>
            </div>
            {ai === false && <p className="muted small">AI isn&rsquo;t set up yet, so use the simple version and edit it. (AI setup: docs/AI_SETUP.md.)</p>}
          </>
        )}

        {step === "edit" && (
          <>
            <h2>Review your contract</h2>
            <p className="muted small">Edit anything. The parts in double curly brackets are filled in from each quote: <code className="cw-ph">{PLACEHOLDERS}</code></p>
            <textarea className="cw-body" rows={16} spellCheck value={body} onChange={(e) => setBody(e.target.value)} />
            <p className="cw-lawyer"><ShieldAlert size={15} /> Have a lawyer read your final wording once before clients start signing. Crewly isn&rsquo;t a law firm.</p>
            {err && <p className="auth-msg">{err}</p>}
            <div className="cw-btns">
              <button className="ghost-sm" onClick={() => setStep("questions")}><ArrowLeft size={16} /> Questions</button>
              <button className="primary-sm" onClick={save} disabled={busy === "save" || !body.trim()}>{busy === "save" ? <Loader2 size={16} className="spin" /> : <><Check size={16} /> Save contract</>}</button>
            </div>
          </>
        )}

        {step === "sign" && (
          <>
            <h2>Sign once</h2>
            <p className="muted small">Your signature is saved and added to every contract, so you never have to sign again. Clients sign their copy online.</p>
            <div className="form-2">
              <label className="field"><span>Your name</span><input value={signName} onChange={(e) => setSignName(e.target.value)} /></label>
              <label className="field"><span>Title</span><input value={signTitle} onChange={(e) => setSignTitle(e.target.value)} /></label>
            </div>
            <SignatureInput name={signName} onChange={setSignImg} />
            {err && <p className="auth-msg">{err}</p>}
            <div className="cw-btns">
              <button className="ghost-sm" onClick={onSaved}>Later</button>
              <button className="primary-sm" onClick={saveSig} disabled={busy === "sig" || !signName.trim() || !signImg}>{busy === "sig" ? <Loader2 size={16} className="spin" /> : <><Check size={16} /> Save signature</>}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
