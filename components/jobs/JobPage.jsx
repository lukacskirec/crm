"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, MapPin, CalendarDays, Users, Camera, FileText, User, ExternalLink, CloudOff } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, isManager } from "@/components/AppShell";
import { SegTabs } from "@/components/HubTabs";
import { StatusPill } from "@/components/ListTools";
import { JOB_STATUS_BY_KEY, canSeePrices } from "@/lib/clients";
import { moneyIn } from "@/lib/quoteMath";
import JobProfit from "@/components/jobs/JobProfit";
import AddExpense from "@/components/expenses/AddExpense";
import JobPhotos from "@/components/jobs/JobPhotos";
import JobChecklist from "@/components/jobs/JobChecklist";
import ReviewAsk from "@/components/jobs/ReviewAsk";
import PlanSuggest from "@/components/jobs/PlanSuggest";
import JobConfirm from "@/components/jobs/JobConfirm";
import { loadServices } from "@/lib/quoteBuilder";
import JobFieldLog from "@/components/jobs/JobFieldLog";
import { withFallback, must, listOutbox, applyPending, OUTBOX_EVENT } from "@/lib/offline";
import { useOffline, syncedLabel } from "@/components/offline/OfflineManager";

// One job: details for everyone, and a Profitability tab for owners and managers.
export default function JobPage({ id }) {
  const account = useAccount();
  const cloud = account && account.mode === "cloud";
  const manager = isManager(account);
  const [job, setJob] = useState(null);
  const [team, setTeam] = useState([]);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState("details");
  const [receipt, setReceipt] = useState(false);
  const [services, setServices] = useState([]);
  const [savedAt, setSavedAt] = useState(null); // showing the copy saved on this phone (no signal)
  const offline = useOffline();

  // with no signal the job comes from the copy saved on this phone, with changes still waiting shown as done
  async function loadJob() {
    try {
      const r = await withFallback(account,
        async () => ({ job: must(await supabase.from("jobs").select("*").eq("id", id).maybeSingle()), team: must(await supabase.from("profiles").select("id, full_name").eq("company_id", account.company.id)) || [] }),
        (pack) => ({ job: pack.jobs.find((j) => j.id === id) || null, team: pack.team }));
      setSavedAt(r.offline ? r.savedAt || 0 : null);
      const d = r.data || {};
      setTeam(d.team || []);
      if (!d.job) { setMsg(r.offline ? "This job isn't saved on this phone. It opens as soon as you're back in signal." : "Couldn't find that job."); return; }
      const [withPending] = applyPending([d.job], await listOutbox());
      setJob(withPending);
    } catch (e) { setMsg(e.message || "Couldn't load this job."); }
  }
  useEffect(() => {
    if (!account) return;
    if (!cloud) { setMsg("Sign in to see job details."); return; }
    loadJob();
    if (typeof window !== "undefined" && window.location.hash === "#profit") setTab("profit");
    loadServices(account).then(setServices).catch(() => {});
    const again = () => loadJob();
    window.addEventListener(OUTBOX_EVENT, again);
    return () => window.removeEventListener(OUTBOX_EVENT, again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, cloud, id]);

  if (!account || (!job && !msg)) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!job) return <div className="page"><p className="auth-msg">{msg}</p><Link href="/jobs" className="link">Back to jobs</Link></div>;
  const st = JOB_STATUS_BY_KEY[job.status] || JOB_STATUS_BY_KEY.scheduled;
  const crew = (job.crew_ids || []).map((u) => (team.find((t) => t.id === u) || {}).full_name || "Teammate");
  const tabs = [{ key: "details", label: "Details" }, ...(manager && !offline ? [{ key: "profit", label: "Profitability" }] : [])];
  const onJob = manager || (account.profile && ["owner", "manager", "rep"].includes(account.profile.role)) || (job.crew_ids || []).includes(account.user.id);

  return (
    <div className="page">
      <div className="page-top back-row"><Link href="/jobs" className="back-link"><ArrowLeft size={17} /> Jobs</Link></div>
      <header className="chead">
        <div className="grow chead-text">
          <h1>{job.customer_name || "Job"}</h1>
          {job.service && <p className="muted" style={{ margin: 0 }}>{job.service}</p>}
          <StatusPill label={st.label} hue={st.hue} />
          {savedAt !== null && <p className="ct-saved"><CloudOff size={13} /> {syncedLabel(savedAt)}{job.pending ? " · changes waiting to sync" : ""}</p>}
          {!offline && <JobConfirm account={account} job={job} serviceLabel={(services.find((x) => x.key === job.service) || {}).label || job.service}
            onChange={(patch) => setJob((j) => ({ ...j, ...patch }))} />}
        </div>
        {!offline && <div className="chead-btns"><button className="ghost-sm" onClick={() => setReceipt(true)}><Camera size={16} /> Receipt</button></div>}
      </header>

      <SegTabs tabs={tabs} value={tab} onChange={setTab} label="Job sections" />

      {tab === "details" && (
        <section className="panel">
          {job.address && <div className="crow-info"><MapPin size={17} /><span className="k">Address</span><a className="v" href={`https://maps.google.com/?q=${encodeURIComponent(job.address)}`} target="_blank" rel="noreferrer">{job.address}</a></div>}
          <div className="crow-info"><CalendarDays size={17} /><span className="k">Date</span><span className="v">{job.scheduled_on ? new Date(`${job.scheduled_on}T12:00:00`).toLocaleDateString("en-CA", { dateStyle: "full" }) : "Not scheduled"}{job.start_time ? ` · ${job.start_time.slice(0, 5)}` : ""}</span></div>
          {crew.length > 0 && <div className="crow-info"><Users size={17} /><span className="k">Crew</span><span className="v">{crew.join(", ")}</span></div>}
          {job.customer_id && <div className="crow-info"><User size={17} /><span className="k">Client</span><Link className="v" href={`/customers/${job.customer_id}`}>{job.customer_name || "Open client"}</Link></div>}
          {canSeePrices(account) && job.price != null && <div className="crow-info"><FileText size={17} /><span className="k">Price</span><span className="v">{moneyIn(job.price, "CAD")}</span></div>}
          {Array.isArray(job.items) && job.items.length > 0 && (
            <ul className="jp-list" style={{ marginTop: 8 }}>
              {job.items.filter((it) => !it.optional).map((it, i) => <li key={it.id || i}><span className="grow">{it.description}{Number(it.qty) !== 1 ? ` × ${it.qty}` : ""}</span></li>)}
            </ul>
          )}
          {job.notes && <p className="muted small" style={{ whiteSpace: "pre-wrap" }}>{job.notes}</p>}
          {!offline && <div className="row-actions"><Link className="ghost-sm" href={`/jobs?open=${job.id}`}><ExternalLink size={15} /> Reschedule or change status</Link></div>}
        </section>
      )}
      {tab === "details" && !offline && <ReviewAsk account={account} job={job} />}
      {tab === "details" && !offline && <PlanSuggest account={account} job={job} />}
      {tab === "details" && <JobChecklist account={account} job={job} />}
      {tab === "details" && <JobPhotos account={account} job={job} services={services} />}
      {tab === "details" && <JobFieldLog account={account} job={job} canAdd={onJob} />}

      {tab === "profit" && manager && <JobProfit account={account} jobId={job.id} />}
      {receipt && <AddExpense account={account} presetJobId={job.id} onClose={() => setReceipt(false)} onSaved={() => setReceipt(false)} />}
    </div>
  );
}
