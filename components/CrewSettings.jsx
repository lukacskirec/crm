"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Check, Eye } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager, useShell } from "@/components/AppShell";
import { CREW_DEFAULTS, CREW_SWITCHES, loadCrewPerms, saveCrewPerms } from "@/lib/crew";

// Settings → Crew permissions: what crew can see and do, and "Preview as crew".
export default function CrewSettings({ account }) {
  const router = useRouter();
  const { setCrewPreview } = useShell();
  const allowed = account && account.mode === "cloud" && isManager(account);
  const [p, setP] = useState(null);
  const [crew, setCrew] = useState([]);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [lockAll, setLockAll] = useState(null); // null = database update 037 not run
  useEffect(() => {
    if (!allowed) return;
    loadCrewPerms(account).then(setP);
    supabase.from("company_settings").select("security").eq("company_id", account.company.id).maybeSingle()
      .then(({ data, error }) => setLockAll(error ? null : !!(data && data.security && data.security.require_lock)));
    supabase.from("profiles").select("id, full_name, role").eq("company_id", account.company.id).eq("role", "crew").order("full_name")
      .then(({ data }) => { setCrew(data || []); if (data && data[0]) setPick(data[0].id); });
  }, [allowed, account]);
  if (!allowed) return null;
  if (!p) return <section className="panel"><Loader2 className="spin" /></section>;

  async function save() {
    setBusy(true); setMsg("");
    let err = await saveCrewPerms(account, p);
    if (!err && lockAll !== null) {
      const r = await supabase.from("company_settings").upsert({ company_id: account.company.id, security: { require_lock: lockAll } }, { onConflict: "company_id" });
      if (r.error) err = r.error.message;
    }
    setBusy(false);
    setMsg(err || "Saved.");
  }
  function preview() {
    const who = crew.find((x) => x.id === pick);
    if (!who) return;
    setCrewPreview({ id: who.id, name: who.full_name || "Crew member" });
    router.push("/today");
  }

  return (
    <>
      <section className="panel">
        <p className="muted small">Crew sign in to a simple Today screen with the jobs they&rsquo;re on. They never see prices, quotes, invoices or finances. The database doesn&rsquo;t send them.</p>
        {CREW_SWITCHES.map((s) => (
          <label key={s.key} className="toggle-row">
            <input type="checkbox" checked={p[s.key] ?? CREW_DEFAULTS[s.key]} onChange={(e) => setP({ ...p, [s.key]: e.target.checked })} />
            <span><b>{s.label}</b><small className="muted"> {s.hint}</small></span>
          </label>
        ))}
        {lockAll !== null && (
          <label className="toggle-row">
            <input type="checkbox" checked={lockAll} onChange={(e) => setLockAll(e.target.checked)} />
            <span><b>Require the app lock for everyone</b><small className="muted"> Everyone on the team (crew and reps too) unlocks with Face ID or their password when they open the app. They can&rsquo;t turn it off.</small></span>
          </label>
        )}
        {msg && <p className={`auth-msg${msg === "Saved." ? " ok" : ""}`}>{msg}</p>}
        <div className="row-actions"><button className="primary-sm" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Save</button></div>
      </section>
      <section className="panel">
        <h3 className="plan-sub" style={{ marginTop: 0 }}>Preview as crew</h3>
        <p className="muted small">See exactly what a crew member sees, on this device. A bar at the top lets you exit.</p>
        {crew.length === 0 ? <p className="muted small">No crew on your team yet. Invite them from Team &amp; invites and pick the Crew role.</p> : (
          <div className="btn-row">
            <select className="qb-select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Crew member">
              {crew.map((c) => <option key={c.id} value={c.id}>{c.full_name || "Crew member"}</option>)}
            </select>
            <button className="primary-sm" onClick={preview}><Eye size={15} /> Preview</button>
          </div>
        )}
      </section>
    </>
  );
}
