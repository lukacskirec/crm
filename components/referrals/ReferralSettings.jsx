"use client";

// Settings → Referrals: the reward, when to ask, and who referred whom.
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2, Send, Ban } from "lucide-react";
import { isManager } from "@/components/AppShell";
import { loadReferralSettings, saveReferralSettings, loadActivity, loadStats, voidReferral, blast, money, STATUS, REFERRAL_DEFAULTS } from "@/lib/referrals";
import { fill } from "@/lib/followups";

const cash = (n) => `$${Number(n || 0).toLocaleString("en-CA", { maximumFractionDigits: 0 })}`;
const when = (d) => (d ? new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric" }) : "");

export default function ReferralSettings({ account }) {
  const allowed = account && account.mode === "cloud" && isManager(account);
  const params = useSearchParams();
  const [tab, setTab] = useState(params && params.get("tab") === "activity" ? "activity" : "setup");
  if (!allowed) return <section className="panel"><p className="muted">Only owners and managers on a signed-in account can set up referrals.</p></section>;
  return (
    <>
      <div className="seg rv-tabs">
        <button className={tab === "setup" ? "on" : ""} onClick={() => setTab("setup")}>Set up</button>
        <button className={tab === "activity" ? "on" : ""} onClick={() => setTab("activity")}>Activity</button>
      </div>
      {tab === "setup" ? <Setup account={account} /> : <Activity />}
    </>
  );
}

function Setup({ account }) {
  const [s, setS] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState(null);
  const [blasting, setBlasting] = useState(false);
  useEffect(() => { loadReferralSettings(account).then((r) => (r.error ? setMsg(r.error) : setS(r.s))); }, [account]);
  if (!s) return <section className="panel">{msg ? <p className="auth-msg">{msg}</p> : <Loader2 className="spin" size={18} />}</section>;
  const set = (p) => setS({ ...s, ...p });
  const num = (k) => (e) => set({ [k]: e.target.value === "" ? "" : Number(e.target.value) });
  const reward = money(s.reward_type, s.reward);
  const friend = s.friend_on ? money(s.friend_type, s.friend_reward) : "";
  const vars = { first: "Mary", friend: "Tom", company: account.company.name || "your company", reward, friend_reward: friend,
    offer: friend ? "you both save" : `get ${reward} off`, link: `${typeof window !== "undefined" ? window.location.origin : ""}/my/…` };

  async function save() {
    if (!(Number(s.reward) > 0)) { setMsg("Enter a reward."); return; }
    if (s.reward_type === "percent" && Number(s.reward) > 100) { setMsg("A percent reward can't be more than 100%."); return; }
    setBusy(true); setMsg("");
    const er = await saveReferralSettings(account, { ...s, reward: Number(s.reward) || 0, friend_reward: Number(s.friend_reward) || 0, cap: Number(s.cap) || 0, min_job: Number(s.min_job) || 0, ask_days: Number(s.ask_days) || 3 });
    setBusy(false);
    setMsg(er || "Saved");
    if (!er) setTimeout(() => setMsg(""), 2500);
  }
  async function preview() {
    setBlasting(true); setMsg("");
    const r = await blast(false);
    setBlasting(false);
    if (r.error) setMsg(r.error); else setCounts(r.counts);
  }
  async function sendAll() {
    if (!window.confirm(`Send the referral message to ${counts.sms + counts.email} clients now? This can't be undone.`)) return;
    setBlasting(true);
    const r = await blast(true);
    setBlasting(false);
    if (r.error) setMsg(r.error); else { setMsg(`Sending to ${r.counts.sms + r.counts.email} clients.`); setCounts(null); }
  }

  return (
    <>
      <section className="panel rv">
        <h2>Referral program</h2>
        <label className="toggle-row big"><input type="checkbox" checked={!!s.on} onChange={(e) => set({ on: e.target.checked })} /> Reward clients who send us new clients</label>
        <span className="rv-label">The person who referred gets</span>
        <div className="rf-amt">
          <div className="seg rf-type"><button className={s.reward_type === "fixed" ? "on" : ""} onClick={() => set({ reward_type: "fixed" })}>$ off</button><button className={s.reward_type === "percent" ? "on" : ""} onClick={() => set({ reward_type: "percent" })}>% off</button></div>
          <input inputMode="decimal" value={s.reward} onChange={num("reward")} aria-label="Reward amount" />
          <span className="muted small">off their next invoice</span>
        </div>
        {s.reward_type === "fixed" && <label className="field"><span>Most one client can earn in a year ($, blank for no limit)</span><input inputMode="decimal" value={s.cap || ""} onChange={num("cap")} placeholder="No limit" /></label>}
        <label className="toggle-row big"><input type="checkbox" checked={!!s.friend_on} onChange={(e) => set({ friend_on: e.target.checked })} /> The new client gets a discount too</label>
        {s.friend_on && <div className="rf-amt">
          <div className="seg rf-type"><button className={s.friend_type === "fixed" ? "on" : ""} onClick={() => set({ friend_type: "fixed" })}>$ off</button><button className={s.friend_type === "percent" ? "on" : ""} onClick={() => set({ friend_type: "percent" })}>% off</button></div>
          <input inputMode="decimal" value={s.friend_reward} onChange={num("friend_reward")} aria-label="Friend discount" />
          <span className="muted small">off their first job</span>
        </div>}
        <label className="field"><span>The reward is earned when the new client</span>
          <select value={s.earn_on} onChange={(e) => set({ earn_on: e.target.value })}><option value="paid">pays their first invoice</option><option value="done">has their first job done</option></select>
        </label>
        <label className="field"><span>Smallest first job that counts ($, optional)</span><input inputMode="decimal" value={s.min_job || ""} onChange={num("min_job")} placeholder="Any size" /></label>
        <label className="toggle-row big"><input type="checkbox" checked={!!s.stack} onChange={(e) => set({ stack: e.target.checked })} /> Use more than one credit on the same invoice</label>
        <label className="field"><span>Terms shown to clients</span><textarea rows={2} value={s.terms} onChange={(e) => set({ terms: e.target.value })} /></label>
      </section>

      <section className="panel rv">
        <h2>When to ask</h2>
        <label className="toggle-row big"><input type="checkbox" checked={s.ask_after_review !== false} onChange={(e) => set({ ask_after_review: e.target.checked })} /> Show their link right after they give 5 stars</label>
        <label className="toggle-row big"><input type="checkbox" checked={!!s.ask_text_on} onChange={(e) => set({ ask_text_on: e.target.checked })} /> Also text or email them a few days after a 5-star review</label>
        {s.ask_text_on && <>
          <label className="field"><span>Days after the review</span><select value={s.ask_days} onChange={num("ask_days")}>{[1, 2, 3, 5, 7, 14].map((d) => <option key={d} value={d}>{d} day{d === 1 ? "" : "s"}</option>)}</select></label>
          <label className="field"><span>Message</span><textarea rows={3} value={s.ask_text} onChange={(e) => set({ ask_text: e.target.value })} /></label>
          <p className="ms-bubble">{fill(s.ask_text, vars)}</p>
        </>}
        <label className="field"><span>Thank-you when their friend books</span><textarea rows={3} value={s.thanks_text} onChange={(e) => set({ thanks_text: e.target.value })} /></label>
        <p className="ms-bubble">{fill(s.thanks_text, vars)}</p>
        <p className="muted small">{"{first}"} {"{company}"} {"{reward}"} {"{friend_reward}"} {"{offer}"} ({friend ? "“you both save”" : `“get ${reward} off”`}) · {"{link}"} their own page · {"{friend}"} in the thank-you</p>
        <button className="ghost slim" onClick={() => set({ ask_text: REFERRAL_DEFAULTS.ask_text, thanks_text: REFERRAL_DEFAULTS.thanks_text, blast_text: REFERRAL_DEFAULTS.blast_text })}>Reset wording</button>
        <p className="muted small">Asking for referrals is promotional, so texts only go to clients who agreed to texts (or texted you in the last 30 days). Everyone else gets an email if you have one.</p>
      </section>

      {msg && <p className={msg === "Saved" || /^Sending/.test(msg) ? "auth-msg ok" : "auth-msg"}>{msg}</p>}
      <button className="primary rv-save" onClick={save} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : null} Save</button>

      <section className="panel rv">
        <h2>Tell all your clients</h2>
        <label className="field"><span>Message</span><textarea rows={3} value={s.blast_text} onChange={(e) => set({ blast_text: e.target.value })} /></label>
        <p className="ms-bubble">{fill(s.blast_text, vars)}</p>
        {!counts ? <button className="ghost slim" onClick={preview} disabled={blasting || !s.on}>{blasting ? <Loader2 size={15} className="spin" /> : null} See who it would go to</button> : (
          <div className="rf-blast">
            <p><b>{counts.sms}</b> by text · <b>{counts.email}</b> by email · {counts.none} can&rsquo;t be reached (no consent, no email, or texting and email aren&rsquo;t connected)</p>
            <button className="primary-sm" onClick={sendAll} disabled={blasting || counts.sms + counts.email === 0}><Send size={15} /> Send to {counts.sms + counts.email} clients</button>
            <button className="ghost slim" onClick={() => setCounts(null)}>Cancel</button>
          </div>
        )}
        <p className="muted small">Save first so the message uses your latest wording.</p>
      </section>
    </>
  );
}

function Activity() {
  const [list, setList] = useState(null);
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState("");
  const load = () => {
    loadActivity().then((r) => { setList(r.list); setErr(r.error || ""); });
    loadStats().then((r) => setStats(r.stats));
  };
  useEffect(load, []);
  async function voidIt(r) {
    const note = window.prompt(`Void ${r.referrer}'s referral of ${r.friend}? Their unused credit is removed. Reason (optional):`, "");
    if (note === null) return;
    const er = await voidReferral(r.id, note);
    if (er) setErr(er); else load();
  }
  const top = {};
  (list || []).forEach((r) => { if (!["void", "already_client"].includes(r.status)) { top[r.referrer_id] = top[r.referrer_id] || { name: r.referrer, n: 0, rev: 0 }; top[r.referrer_id].n++; top[r.referrer_id].rev += r.revenue; } });
  const tops = Object.entries(top).sort((a, b) => b[1].n - a[1].n || b[1].rev - a[1].rev).slice(0, 5);

  return (
    <>
      {stats && <section className="panel rv">
        <div className="rv-counts">
          <div><b>{stats.all.referrals}</b><small>referrals</small></div>
          <div><b>{stats.all.jobs}</b><small>jobs</small></div>
          <div><b>{cash(stats.all.revenue)}</b><small>paid so far</small></div>
          <div><b>{stats.credits.pending}</b><small>rewards pending</small></div>
        </div>
        <p className="muted small rf-cr">{cash(stats.credits.available)} in credits waiting to be used · {cash(stats.credits.used)} used</p>
      </section>}
      {tops.length > 0 && <section className="panel rv">
        <h2>Top referrers</h2>
        <ul className="pt-list">{tops.map(([id, t]) => <li key={id}><Link href={`/customers/${id}`} className="pt-row"><span className="grow">{t.name}</span><small className="muted">{t.n} referral{t.n === 1 ? "" : "s"} · {cash(t.rev)}</small></Link></li>)}</ul>
      </section>}
      <section className="panel rv">
        <h2>Who referred whom</h2>
        {err && <p className="auth-msg">{err}</p>}
        {!list ? <Loader2 className="spin" size={18} /> : !list.length ? <p className="muted rv-empty">No referrals yet. They show up here when someone uses a client&rsquo;s link.</p> : (
          <ul className="rv-list">
            {list.map((r) => (
              <li key={r.id} className={r.status === "void" ? "rf-void" : ""}>
                <div className="rv-top"><span className="grow"><Link href={`/customers/${r.referrer_id}`}><b>{r.referrer}</b></Link> → {r.new_customer_id ? <Link href={`/customers/${r.new_customer_id}`}><b>{r.friend}</b></Link> : <b>{r.friend}</b>}</span><small className="muted">{when(r.created_at)}</small></div>
                <div className="rv-tags">
                  <em className={`pt-st ${r.status}`}>{STATUS[r.status] || r.status}</em>
                  {r.source === "manual" && <em className="rv-tag">Added by hand</em>}
                  {r.revenue > 0 && <em className="rv-tag ok">{cash(r.revenue)} paid</em>}
                  {r.credit && <em className="rv-tag">{money(r.credit.value_type, r.credit.value)} credit · {r.credit.status === "applied" ? "used" : r.credit.status === "void" ? "removed" : "waiting"}</em>}
                  {r.note && r.note !== STATUS[r.status] && <em className="rv-tag">{r.note}</em>}
                </div>
                {!["void", "applied", "already_client"].includes(r.status) && <div className="rv-acts"><button className="ghost slim" onClick={() => voidIt(r)}><Ban size={15} /> Void</button></div>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
