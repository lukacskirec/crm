"use client";

import { useEffect, useState } from "react";
import { Loader2, Check, FileSignature, Printer, ShieldCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import SignatureInput from "@/components/SignatureInput";
import { fireConfetti } from "@/lib/confetti";

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-CA", { dateStyle: "long", timeStyle: "short" }) : "");

// The client's contract: read it, sign it (draw or type), then save a PDF copy.
export default function PublicContract({ token }) {
  const [k, setK] = useState(undefined);
  const [name, setName] = useState("");
  const [sig, setSig] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = () => supabase.rpc("get_public_contract", { p_token: token }).then(({ data, error }) => {
    setK(error ? null : data);
    if (data && !name) setName(data.client_name || "");
  });
  useEffect(() => { if (supabase) load(); else setK(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [token]);

  async function sign() {
    setBusy(true);
    setErr("");
    const { error } = await supabase.rpc("sign_contract", { p_token: token, p_name: name, p_signature: sig });
    setBusy(false);
    if (error) return setErr(error.message);
    await load();
    setTimeout(() => fireConfetti({ count: 160 }), 150);
  }

  if (k === undefined) return <div className="pq"><Loader2 className="spin pq-center" /></div>;
  if (!k) {
    return (
      <div className="pq"><div className="pq-card pq-missing"><FileSignature size={34} /><h1>Contract not found</h1><p>This link may be old. Ask the business to send it again.</p></div></div>
    );
  }
  const signed = k.status === "signed";

  return (
    <div className="pq">
      <div className="pq-card pc qb-print-area">
        <header className="pq-head">
          <div className="pq-logo">{(k.company || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div>
          <div><b>{k.company}</b><span>{k.title || "Service agreement"}</span></div>
        </header>
        {!signed && <h1 className="pq-title">Please review and sign</h1>}
        {signed && <div className="pq-done"><div className="pq-check"><Check size={30} /></div><h2>Signed. Thank you!</h2><p>Save a copy for your records with the button below.</p></div>}

        <div className="pc-body">{k.body}</div>

        <div className="pc-sigs">
          <div className="pc-sig">
            <span className="pc-sig-label">{k.company}</span>
            {k.owner_signature && <img src={k.owner_signature} alt={`Signature of ${k.owner_name}`} />}
            <b>{k.owner_name}</b>
            <small>{k.owner_title}{k.owner_signed_at ? ` · ${when(k.owner_signed_at)}` : ""}</small>
          </div>
          <div className="pc-sig">
            <span className="pc-sig-label">Client</span>
            {signed ? (
              <>
                <img src={k.client_signature} alt={`Signature of ${k.client_name}`} />
                <b>{k.client_name}</b>
                <small>Signed {when(k.client_signed_at)}</small>
              </>
            ) : <small className="pc-wait">Waiting for your signature</small>}
          </div>
        </div>

        {!signed ? (
          <div className="pq-approve">
            <h2>Sign</h2>
            <label className="pq-field"><span>Your full name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Full name" /></label>
            <SignatureInput name={name} onChange={setSig} />
            <label className="pc-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I&rsquo;ve read this agreement and agree to its terms.</label>
            {err && <p className="pq-err">{err}</p>}
            <button className="pq-btn" disabled={busy || !name.trim() || !sig || !agree} onClick={sign}>
              {busy ? <Loader2 size={20} className="spin" /> : <><FileSignature size={20} /> Sign agreement</>}
            </button>
            <p className="pq-legal"><ShieldCheck size={14} /> Your name, signature, the date and time and your device are recorded with this agreement.</p>
          </div>
        ) : (
          <button className="pq-btn pc-print" onClick={() => window.print()}><Printer size={20} /> Save a PDF copy</button>
        )}
      </div>
      <p className="pq-foot">Sent with Crewly</p>
    </div>
  );
}
