"use client";

import { DoNotServiceWarning } from "@/components/Tags";
import { quoteItemsFromDesign } from "@/lib/designs";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft, Loader2, Plus, Trash2, Send, Copy, Check, MessageSquare, Mail, ExternalLink,
  User, Phone, MapPin, Sparkles, CalendarCheck, X, PenLine, Hammer,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { SERVICES, SERVICE_BY_KEY } from "@/lib/services";
import { quoteTotals, lineTotal, money, QUOTE_STATUS } from "@/lib/quoteMath";
import { fireConfetti } from "@/lib/confetti";

const uid = () => Math.random().toString(36).slice(2, 10);

function SvcIcon({ k, size = 20 }) {
  const svc = SERVICE_BY_KEY[k];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={svc ? svc.path : "M4 6h16M4 12h16M4 18h10"} />
    </svg>
  );
}

const BLANK = {
  client_name: "", phone: "", email: "", address: "", title: "", notes: "",
  items: [], tax_rate: 0.13, deposit_percent: 0, status: "draft",
};

export default function QuoteEditor({ id }) {
  const account = useAccount();
  const router = useRouter();
  const params = useSearchParams();
  const isNew = id === "new";
  const [q, setQ] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [share, setShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [bookWhen, setBookWhen] = useState("");
  const [customers, setCustomers] = useState([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const cloud = account && account.mode === "cloud";

  const companyServices = useMemo(() => {
    const keys = account && account.company && account.company.services;
    return keys && keys.length ? SERVICES.filter((s) => keys.includes(s.key)) : SERVICES;
  }, [account]);

  useEffect(() => {
    if (!account) return;
    if (!cloud) return setMsg("Sign in to make quotes.");
    supabase.from("customers").select("*").order("name").then(({ data }) => setCustomers(data || []));
    (async () => {
      if (!isNew) {
        const { data, error } = await supabase.from("quotes").select("*").eq("id", id).maybeSingle();
        if (error || !data) return setMsg("Couldn't find that quote.");
        setQ({ ...BLANK, ...data, items: Array.isArray(data.items) ? data.items : [] });
        if (params.get("shared")) setShare(true);
        return;
      }
      const custId = params.get("customer");
      if (custId) {
        const { data: c } = await supabase.from("customers").select("*").eq("id", custId).maybeSingle();
        if (c) {
          const { data: props } = await supabase.from("properties").select("id, address").eq("customer_id", c.id).order("created_at").limit(1);
          const prop = props && props[0];
          // ?design=<id>: start the quote from a sprinkler layout's parts list
          let fromDesign = null;
          if (params.get("design")) {
            const { data: d } = await supabase.from("designs").select("*").eq("id", params.get("design")).maybeSingle();
            if (d && d.customer_id === c.id) fromDesign = d;
          }
          const site = fromDesign && fromDesign.property_id ? fromDesign.property_id : prop ? prop.id : null;
          const { data: siteRow } = fromDesign && fromDesign.property_id
            ? await supabase.from("properties").select("id, address").eq("id", fromDesign.property_id).maybeSingle()
            : { data: null };
          setQ({
            ...BLANK,
            customer_id: c.id,
            property_id: site,
            client_name: c.name || "",
            phone: c.phone || "",
            email: c.email || "",
            address: (siteRow && siteRow.address) || (prop && prop.address) || c.address || "",
            ...(fromDesign ? { title: fromDesign.name, items: quoteItemsFromDesign(fromDesign) } : {}),
          });
          if (fromDesign) setMsg("Parts list added from the design. Fill in your prices.");
          return;
        }
      }
      const pinId = params.get("pin");
      if (pinId) {
        const { data: p } = await supabase.from("pins").select("*").eq("id", pinId).maybeSingle();
        if (p) {
          const svc = SERVICE_BY_KEY[p.service];
          setQ({
            ...BLANK,
            pin_id: p.id,
            customer_id: p.customer_id || null,
            client_name: p.name || "",
            phone: p.phone || "",
            email: p.email || "",
            address: p.address || "",
            title: svc ? svc.label : "",
            notes: "",
            items: svc || p.price ? [{ id: uid(), service: p.service || "", description: svc ? svc.label : "Service", qty: 1, price: p.price ? Number(p.price) : "" }] : [],
          });
          return;
        }
      }
      setQ({ ...BLANK });
    })();
  }, [account, cloud, id, isNew, params]);

  const totals = useMemo(() => (q ? quoteTotals(q.items, q.tax_rate, q.deposit_percent) : null), [q]);
  const matches = useMemo(() => {
    const term = q ? q.client_name.trim().toLowerCase() : "";
    if (!term) return [];
    return customers
      .filter((c) => [c.name, c.phone, c.address].some((v) => (v || "").toLowerCase().includes(term)))
      .slice(0, 6);
  }, [q, customers]);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!q) return <div className="page">{msg ? <p className="auth-msg">{msg}</p> : <div className="auth"><Loader2 className="spin" /></div>}</div>;

  const locked = q.status === "accepted" || q.status === "declined";
  const canEdit = canWriteWork(account) && !locked;
  const set = (patch) => setQ((cur) => ({ ...cur, ...patch }));
  const setItem = (itemId, patch) => set({ items: q.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) });
  const addItem = (svcKey) => {
    const svc = SERVICE_BY_KEY[svcKey];
    set({ items: [...q.items, { id: uid(), service: svcKey || "", description: svc ? svc.label : "", qty: 1, price: "" }] });
  };
  const upsells = companyServices.filter((s) => !q.items.some((it) => it.service === s.key));
  const link = q.token && typeof window !== "undefined" ? `${window.location.origin}/q/${q.token}` : "";
  const first = (q.client_name || "").trim().split(" ")[0] || "there";
  const shareText = `Hi ${first}, here's your quote from ${account.company.name}: ${link}`;

  async function save(status) {
    if (!q.client_name.trim()) return setMsg("Add the client's name first.");
    if (status === "sent" && !q.items.some((it) => lineTotal(it) > 0)) return setMsg("Add at least one item with a price.");
    setBusy(true);
    setMsg("");
    // every quote is linked to a customer: use the picked one, or save a new one
    let customerId = q.customer_id || null;
    if (!customerId) {
      const same = customers.find((c) => c.name.trim().toLowerCase() === q.client_name.trim().toLowerCase() && (c.phone || "") === (q.phone || ""));
      if (same) customerId = same.id;
      else {
        const { data: nc, error: ce } = await supabase
          .from("customers")
          .insert({ company_id: account.company.id, created_by: account.user.id, name: q.client_name.trim(), phone: q.phone || "", email: q.email || "", address: q.address || "" })
          .select("id, name, phone, email, address")
          .single();
        if (!ce && nc) { customerId = nc.id; setCustomers((cur) => [...cur, nc]); }
      }
    }
    const row = {
      customer_id: customerId,
      ...(q.property_id ? { property_id: q.property_id } : {}),
      source: "manual",
      client_name: q.client_name.trim(),
      phone: q.phone || "",
      email: q.email || "",
      address: q.address || "",
      title: q.title || (q.items[0] && q.items[0].description) || "",
      notes: q.notes || "",
      items: q.items.map((it) => ({ ...it, qty: Number(it.qty) || 0, price: Number(it.price) || 0 })),
      tax_rate: Number(q.tax_rate) || 0,
      deposit_percent: Number(q.deposit_percent) || 0,
      subtotal: totals.subtotal,
      tax: totals.tax,
      total: totals.total,
      status: status || q.status,
      updated_at: new Date().toISOString(),
      ...(status === "sent" && !q.sent_at ? { sent_at: new Date().toISOString() } : {}),
    };
    let saved;
    if (isNew || !q.id) {
      const { data, error } = await supabase
        .from("quotes")
        .insert({ ...row, company_id: account.company.id, created_by: account.user.id, pin_id: q.pin_id || null })
        .select("*")
        .single();
      if (error) { setBusy(false); return setMsg(error.message); }
      saved = data;
    } else {
      const { data, error } = await supabase.from("quotes").update(row).eq("id", q.id).select("*").single();
      if (error) { setBusy(false); return setMsg(error.message); }
      saved = data;
    }
    setBusy(false);
    setQ({ ...BLANK, ...saved, items: saved.items || [] });
    if (isNew) router.replace(`/quotes/${saved.id}${status === "sent" ? "?shared=1" : ""}`);
    if (status === "sent") setShare(true);
    else setMsg("Saved");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setMsg("Press and hold the link to copy it.");
    }
  }

  async function bookJob() {
    if (!bookWhen) return;
    setBusy(true);
    try {
      let customerId = q.customer_id;
      if (!customerId) {
        const { data, error } = await supabase
          .from("customers")
          .insert({ company_id: account.company.id, created_by: account.user.id, name: q.client_name, phone: q.phone, email: q.email, address: q.address })
          .select("id").single();
        if (error) throw error;
        customerId = data.id;
        await supabase.from("quotes").update({ customer_id: customerId }).eq("id", q.id);
      }
      const [date, time] = bookWhen.split("T");
      const { error } = await supabase.from("jobs").insert({
        company_id: account.company.id, created_by: account.user.id, customer_id: customerId, quote_id: q.id,
        customer_name: q.client_name, address: q.address, scheduled_on: date, start_time: time ? time.slice(0, 5) : null,
        price: totals.total, service: (q.items[0] && q.items[0].service) || "",
        notes: q.items.map((it) => `${it.description} (${money(lineTotal(it))})`).join(", "), crew_ids: [],
      });
      if (error) throw error;
      setBookOpen(false);
      fireConfetti({ count: 120 });
      setMsg("Booked! It's on the schedule.");
      set({ customer_id: customerId });
    } catch (e) {
      setMsg(e.message || "Couldn't book the job");
    }
    setBusy(false);
  }

  // Approved quote → a job waiting to be scheduled, with the client, property and line items copied over.
  async function createJob() {
    setBusy(true);
    setMsg("");
    try {
      let customerId = q.customer_id;
      if (!customerId) {
        const { data, error } = await supabase
          .from("customers")
          .insert({ company_id: account.company.id, created_by: account.user.id, name: q.client_name, phone: q.phone, email: q.email, address: q.address })
          .select("id").single();
        if (error) throw error;
        customerId = data.id;
        await supabase.from("quotes").update({ customer_id: customerId }).eq("id", q.id);
      }
      const row = {
        company_id: account.company.id, created_by: account.user.id, customer_id: customerId, quote_id: q.id,
        property_id: q.property_id || null, customer_name: q.client_name, address: q.address, scheduled_on: null,
        status: "approved", price: totals.total, service: (q.items[0] && q.items[0].service) || "",
        items: q.items, notes: q.items.map((it) => `${it.description} (${money(lineTotal(it))})`).join(", "), crew_ids: [],
      };
      let { data: job, error } = await supabase.from("jobs").insert(row).select("id").single();
      if (error && /items|property_id|status|scheduled_on/.test(error.message || "")) {
        throw new Error("Run supabase/011_clients.sql in Supabase first, then try again.");
      }
      if (error) throw error;
      fireConfetti({ count: 120 });
      router.push(`/jobs?open=${job.id}`);
    } catch (e) {
      setMsg(e.message || "Couldn't create the job");
      setBusy(false);
    }
  }

  const st = QUOTE_STATUS[q.status] || QUOTE_STATUS.draft;

  return (
    <div className="page qedit">
      <header className="page-top">
        <button className="icon-plain" onClick={() => router.push("/quotes")} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1 className="grow">{isNew ? "New quote" : q.client_name || "Quote"}</h1>
        <span className="qpill" style={{ "--h": st.hue }}>{st.label}</span>
      </header>

      {q.status === "accepted" && (
        <section className="panel qapproved">
          <div className="qapproved-top">
            <div className="qapproved-icon"><Check size={22} /></div>
            <div>
              <b>{q.signature ? `Approved by ${q.signed_name}` : q.signed_name || "Approved"}</b>
              <span className="muted small">{q.approved_at ? new Date(q.approved_at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" }) : ""}</span>
            </div>
          </div>
          {q.signature && <img className="qsig-img" src={q.signature} alt={`Signature of ${q.signed_name}`} />}
          <div className="qjob-btns">
            <button className="sold-btn book" onClick={() => setBookOpen(true)}>
              <CalendarCheck size={18} /> Book the job
            </button>
            <button className="ghost" onClick={createJob} disabled={busy}>
              {busy ? <Loader2 size={16} className="spin" /> : <Hammer size={16} />} Create job (schedule later)
            </button>
          </div>
        </section>
      )}
      {q.status === "declined" && <p className="auth-msg">The client declined this quote.</p>}

      <section className="panel">
        <h2>Client</h2>
        {canEdit && <DoNotServiceWarning client={customers.find((c) => c.id === q.customer_id)} />}
        <div className="field-grid">
          <label className="field csearch"><span><User size={14} /> Name</span>
            <input
              value={q.client_name}
              onChange={(e) => { set({ client_name: e.target.value, customer_id: null }); setSuggestOpen(true); }}
              onFocus={() => setSuggestOpen(true)}
              onBlur={() => setTimeout(() => setSuggestOpen(false), 150)}
              disabled={!canEdit}
              placeholder="Start typing a name"
              autoComplete="off"
            />
            {q.customer_id && <small className="csaved"><Check size={12} /> Saved customer</small>}
            {canEdit && suggestOpen && !q.customer_id && matches.length > 0 && (
              <ul className="csuggest">
                {matches.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        set({ client_name: c.name, phone: c.phone || "", email: c.email || "", address: c.address || "", customer_id: c.id });
                        setSuggestOpen(false);
                      }}
                    >
                      <span className="avatar sm">{c.name.slice(0, 1).toUpperCase()}</span>
                      <span className="grow">
                        <b>{c.name}</b>
                        <span className="muted small">{[c.phone, c.address].filter(Boolean).join(" · ") || "No phone or address"}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </label>
          <label className="field"><span><Phone size={14} /> Phone</span>
            <input type="tel" value={q.phone || ""} onChange={(e) => set({ phone: e.target.value })} disabled={!canEdit} placeholder="Phone" /></label>
        </div>
        <label className="field"><span><MapPin size={14} /> Address</span>
          <input value={q.address || ""} onChange={(e) => set({ address: e.target.value })} disabled={!canEdit} placeholder="Job address" /></label>
        <label className="field"><span><Mail size={14} /> Email <em className="opt">optional</em></span>
          <input type="email" value={q.email || ""} onChange={(e) => set({ email: e.target.value })} disabled={!canEdit} placeholder="name@email.com" /></label>
      </section>

      <section className="panel">
        <h2>What&rsquo;s included</h2>
        <ul className="qitems">
          {q.items.map((it, i) => (
            <li key={it.id} style={{ animationDelay: `${i * 40}ms` }}>
              <span className="qitem-icon"><SvcIcon k={it.service} /></span>
              <input className="qdesc" value={it.description} onChange={(e) => setItem(it.id, { description: e.target.value })} disabled={!canEdit} placeholder="Description" />
              <label className="qnum"><span>Qty</span>
                <input type="number" inputMode="decimal" min="0" value={it.qty} onChange={(e) => setItem(it.id, { qty: e.target.value })} disabled={!canEdit} /></label>
              <label className="qnum"><span>Price</span>
                <input type="number" inputMode="decimal" min="0" step="1" value={it.price} onChange={(e) => setItem(it.id, { price: e.target.value })} disabled={!canEdit} placeholder="0" /></label>
              <b className="qline">{money(lineTotal(it))}</b>
              {canEdit && <button className="icon-plain qdel" onClick={() => set({ items: q.items.filter((x) => x.id !== it.id) })} aria-label="Remove line"><Trash2 size={17} /></button>}
            </li>
          ))}
        </ul>
        {canEdit && (
          <>
            <button className="qadd" onClick={() => addItem("")}><Plus size={17} /> Add a line</button>
            {upsells.length > 0 && (
              <div className="qupsell">
                <p><Sparkles size={15} /> {q.items.length ? "Upsell while you're there" : "Pick a service"}</p>
                <div className="svc-chips">
                  {upsells.map((sv) => (
                    <button key={sv.key} className="svc-chip" onClick={() => addItem(sv.key)}>
                      <SvcIcon k={sv.key} size={18} /> + {sv.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="panel qtotals">
        <div className="qrow"><span>Subtotal</span><b>{money(totals.subtotal)}</b></div>
        <div className="qrow">
          <span>
            HST{" "}
            {canEdit && (
              <button className={`qtoggle ${Number(q.tax_rate) > 0 ? "on" : ""}`} onClick={() => set({ tax_rate: Number(q.tax_rate) > 0 ? 0 : 0.13 })} role="switch" aria-checked={Number(q.tax_rate) > 0}>
                <span />
              </button>
            )}
            <small className="muted"> {Number(q.tax_rate) > 0 ? `${Math.round(q.tax_rate * 100)}%` : "off"}</small>
          </span>
          <b>{money(totals.tax)}</b>
        </div>
        <div className="qrow qgrand"><span>Total</span><b>{money(totals.total)}</b></div>
        <div className="qrow">
          <span>Deposit on approval</span>
          <div className="qseg">
            {[0, 25, 50].map((p) => (
              <button key={p} className={Number(q.deposit_percent) === p ? "on" : ""} onClick={() => canEdit && set({ deposit_percent: p })} disabled={!canEdit}>
                {p ? `${p}%` : "None"}
              </button>
            ))}
          </div>
        </div>
        {totals.deposit > 0 && <div className="qrow"><span className="muted">Deposit due</span><b>{money(totals.deposit)}</b></div>}
        <label className="field"><span>Note to the client <em className="opt">optional</em></span>
          <textarea rows={3} value={q.notes || ""} onChange={(e) => set({ notes: e.target.value })} disabled={!canEdit} placeholder="e.g. Includes inside and outside of all windows, screens wiped." /></label>
      </section>

      {msg && <p className={`auth-msg ${/saved|booked/i.test(msg) ? "ok" : ""}`}>{msg}</p>}

      {canWriteWork(account) && (
        <div className="qbar">
          {!locked && (
            <button className="ghost" onClick={() => save()} disabled={busy}>Save</button>
          )}
          {q.status === "draft" && (
            <button className="abtn" onClick={() => save("sent")} disabled={busy}>
              {busy ? <Loader2 size={20} className="spin" /> : <><Send size={18} /> Send to client</>}
            </button>
          )}
          {q.status === "sent" && (
            <button className="abtn" onClick={() => setShare(true)}><Send size={18} /> Share link again</button>
          )}
        </div>
      )}

      {share && link && (
        <div className="dash-overlay" onClick={() => setShare(false)}>
          <div className="dash-sheet glass qshare" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Send quote">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setShare(false)} aria-label="Close"><X size={22} /></button>
            <div className="qshare-icon"><Send size={26} /></div>
            <h2>Send it to {first}</h2>
            <p className="muted">They can open it on their phone, sign with their finger and approve. You&rsquo;ll see it here the second they do.</p>
            <div className="invite-link"><code>{link}</code></div>
            <div className="qshare-btns">
              <button onClick={copy}>{copied ? <Check size={20} /> : <Copy size={20} />}<span>{copied ? "Copied" : "Copy link"}</span></button>
              <a href={`sms:${q.phone || ""}?&body=${encodeURIComponent(shareText)}`}><MessageSquare size={20} /><span>Text</span></a>
              <a href={`mailto:${q.email || ""}?subject=${encodeURIComponent(`Your quote from ${account.company.name}`)}&body=${encodeURIComponent(shareText)}`}><Mail size={20} /><span>Email</span></a>
              <a href={link} target="_blank" rel="noreferrer"><ExternalLink size={20} /><span>Preview</span></a>
            </div>
            {q.phone && <p className="muted small">Texting goes to {q.phone}.</p>}
          </div>
        </div>
      )}

      {bookOpen && (
        <div className="dash-overlay" onClick={() => setBookOpen(false)}>
          <div className="dash-sheet glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Book the job">
            <div className="grab" />
            <button className="icon-plain sheet-x" onClick={() => setBookOpen(false)} aria-label="Close"><X size={22} /></button>
            <h2>Book the job</h2>
            <p className="muted">Puts it on the schedule and saves {first} to your customers.</p>
            <label className="field"><span><CalendarCheck size={14} /> When</span>
              <input type="datetime-local" value={bookWhen} onChange={(e) => setBookWhen(e.target.value)} /></label>
            <button className="abtn" onClick={bookJob} disabled={!bookWhen || busy}>
              {busy ? <Loader2 size={20} className="spin" /> : <><PenLine size={18} /> Book it</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
