"use client";

// Settings → Lead sources → Facebook and Instagram lead ads: "Connect Facebook" (no Zapier).
// The login goes to Facebook; the server swaps the code for Page access and subscribes the Page to new leads.
import { useEffect, useState } from "react";
import { Loader2, Check, Unplug, AlertTriangle, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";

const callback = () => `${window.location.origin}/settings/facebook`;

async function authed(path, opts = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data && data.session ? data.session.access_token : "";
  const r = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  return r.ok ? { data: body } : { error: body.error || `Something went wrong (${r.status})` };
}

export function startFacebookLogin(status) {
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { sessionStorage.setItem("fb_state", state); } catch { /* private mode */ }
  const u = new URL("https://www.facebook.com/v25.0/dialog/oauth");
  u.searchParams.set("client_id", status.appId);
  u.searchParams.set("redirect_uri", callback());
  u.searchParams.set("state", state);
  u.searchParams.set("response_type", "code");
  if (status.configId) u.searchParams.set("config_id", status.configId);
  else u.searchParams.set("scope", status.scopes.join(","));
  window.location.href = u.toString();
}

// the card in Settings → Lead sources
export default function MetaConnect() {
  const [status, setStatus] = useState(null);
  const [pages, setPages] = useState(null);
  const [err, setErr] = useState("");
  const load = async () => {
    const s = await fetch("/api/meta/status").then((r) => r.json()).catch(() => ({ ready: false, missing: [] }));
    setStatus(s);
    if (s.ready) {
      const { data, error } = await supabase.rpc("meta_pages_list");
      if (error) setErr(/meta_pages_list/.test(error.message) ? "Run database update 055 first." : error.message); else setPages(data || []);
    }
  };
  useEffect(() => { load(); }, []);
  async function disconnect(p) {
    if (!window.confirm(`Stop getting leads from ${p.name}?`)) return;
    const r = await authed("/api/meta/pages", { method: "DELETE", body: JSON.stringify({ page_id: p.page_id }) });
    if (r.error) setErr(r.error); else load();
  }
  if (!status) return <Loader2 className="spin" size={16} />;
  if (!status.ready) return (
    <div className="ls-soon"><AlertTriangle size={16} /><span><b>Connect Facebook isn&rsquo;t switched on for Crewly yet.</b> It needs Crewly&rsquo;s Meta app set up (see the setup steps in the update notes). Until then, use Zapier below.</span></div>
  );
  return (
    <div className="mc">
      {pages && pages.length > 0 && <ul className="pt-list">{pages.map((p) => (
        <li key={p.page_id}>
          <span className="grow"><b>{p.name}</b><small>{p.last_error ? `Problem: ${p.last_error}` : p.last_lead_at ? `Last lead ${new Date(p.last_lead_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Connected. Waiting for the first lead."}</small></span>
          <em className={`pt-st ${p.last_error ? "ls-rejected" : "ls-created"}`}>{p.last_error ? "Check" : "Connected"}</em>
          <button className="icon-plain" aria-label={`Disconnect ${p.name}`} onClick={() => disconnect(p)}><Unplug size={16} /></button>
        </li>
      ))}</ul>}
      <button className="primary mc-btn" onClick={() => startFacebookLogin(status)}>{pages && pages.length ? <><RefreshCw size={16} /> Add or change Pages</> : "Connect Facebook"}</button>
      <p className="muted small">Leads from your Facebook and Instagram lead ads arrive in Pipeline → New within seconds. You need to be an admin of the Facebook Page.</p>
      {err && <p className="auth-msg">{err}</p>}
    </div>
  );
}

// /settings/facebook: where Facebook sends them back after logging in
export function FacebookCallback() {
  const [step, setStep] = useState("working");
  const [pages, setPages] = useState([]);
  const [pick, setPick] = useState({});
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("error")) { setMsg(q.get("error_description") || "Facebook login was cancelled."); setStep("error"); return; }
    let saved = "";
    try { saved = sessionStorage.getItem("fb_state") || ""; } catch { /* private mode */ }
    if (!q.get("code") || !saved || q.get("state") !== saved) { setMsg("That login link has expired. Start again from Settings → Lead sources."); setStep("error"); return; }
    authed("/api/meta/connect", { method: "POST", body: JSON.stringify({ code: q.get("code"), redirect_uri: callback() }) }).then((r) => {
      window.history.replaceState(null, "", "/settings/facebook");
      if (r.error) { setMsg(r.error); setStep("error"); return; }
      if (!r.data.pages.length) { setMsg(r.data.note || "No Pages found."); setStep("error"); return; }
      setPages(r.data.pages);
      setPick(Object.fromEntries(r.data.pages.filter((p) => !p.elsewhere).map((p) => [p.id, p.connected || r.data.pages.length === 1])));
      setStep("pick");
    });
  }, []);
  async function save() {
    setStep("saving");
    const r = await authed("/api/meta/pages", { method: "POST", body: JSON.stringify({ pages: Object.keys(pick).filter((k) => pick[k]) }) });
    if (r.error) { setMsg(r.error); setStep("error"); return; }
    setResult(r.data.pages); setStep("done");
  }
  return (
    <section className="panel mc">
      <h2>Connect Facebook</h2>
      {step === "working" && <p className="muted"><Loader2 className="spin" size={16} /> Checking your Facebook Pages…</p>}
      {step === "error" && <><p className="auth-msg">{msg}</p><a className="ghost slim" href="/settings?s=leads">Back to Lead sources</a></>}
      {step === "pick" && <>
        <p className="muted small">Which Pages should send their Facebook and Instagram lead ads to Crewly?</p>
        <ul className="pt-list">{pages.map((p) => (
          <li key={p.id}><label className="toggle-row grow"><input type="checkbox" disabled={p.elsewhere} checked={!!pick[p.id]} onChange={(e) => setPick({ ...pick, [p.id]: e.target.checked })} /> <span><b>{p.name}</b>{p.elsewhere && <small> · already connected to another Crewly account</small>}{!p.canAdvertise && !p.elsewhere && <small> · you may need the Advertise role on this Page</small>}</span></label></li>
        ))}</ul>
        <button className="primary mc-btn" onClick={save} disabled={!Object.values(pick).some(Boolean)}>Connect</button>
      </>}
      {step === "saving" && <p className="muted"><Loader2 className="spin" size={16} /> Connecting…</p>}
      {step === "done" && <>
        <ul className="pt-list">{result.map((p) => <li key={p.id}><span className="grow"><b>{p.name}</b>{!p.ok && <small>{p.error}</small>}</span>{p.ok ? <em className="pt-st ls-created"><Check size={12} /> Connected</em> : <em className="pt-st ls-rejected">Didn&rsquo;t connect</em>}</li>)}</ul>
        <p className="muted small">New leads from these Pages land in Pipeline → New. Try one with Meta&rsquo;s Lead Ads Testing Tool.</p>
        <a className="primary-sm" href="/settings?s=leads">Done</a>
      </>}
    </section>
  );
}
