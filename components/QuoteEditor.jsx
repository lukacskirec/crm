"use client";

import { DoNotServiceWarning } from "@/components/Tags";
import { quoteItemsFromDesign } from "@/lib/designs";
import { studioOf } from "@/lib/studios";
// the price book service a design's lines are priced from
const bookFor = (book, d) => { const sv = book && book.services; if (!sv) return null; const k = studioOf(d); return (k === "sprinkler" ? sv.irrigation : k === "christmas" ? sv.holiday_lighting : sv.landscaping) || null; };
import { loadCatalog } from "@/lib/equipment";
import { useEffect, useMemo, useState } from "react";
import EmailButton from "@/components/EmailButton";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft, Loader2, Plus, Trash2, Send, Copy, Check, MessageSquare, Mail, ExternalLink,
  User, Phone, MapPin, Sparkles, CalendarCheck, X, PenLine, Hammer, Save, Wand2, LayoutTemplate,
} from "lucide-react";
import StepHead from "@/components/quote/StepHead";
import SignedCard from "@/components/quote/SignedCard";
import ChangeRequests from "@/components/quote/ChangeRequests";
import { cleanSchedule } from "@/lib/paymentSchedule";
import { STARTER_UPSELLS } from "@/lib/upsells";
import { COST_TYPES, costSummary, grossProfit, applyMarkup, cloneLines } from "@/lib/quoteCosts";
import { canSeePrices } from "@/lib/clients";
import { isManager } from "@/components/AppShell";
import { setQuoteFollowup } from "@/lib/followups";
import { supabase } from "@/lib/supabase";
import { loadPricing } from "@/lib/pricing";
import { localList } from "@/lib/localdb";
import { useAccount, canWriteWork } from "@/components/AppShell";
import { SERVICES, SERVICE_BY_KEY } from "@/lib/services";
import { offeredServices } from "@/lib/plans";
import { quoteTotalsFull, lineTotal, money, moneyIn, QUOTE_STATUS } from "@/lib/quoteMath";
import ClientPicker from "@/components/quote/ClientPicker";
import QuoteDetails from "@/components/quote/QuoteDetails";
import LineItems, { blankLine, linksOf } from "@/components/quote/LineItems";
import QuoteLayouts from "@/components/quote/QuoteLayouts";
import ClientView from "@/components/quote/ClientView";
import TextTools from "@/components/quote/TextTools";
import QuoteContract from "@/components/quote/QuoteContract";
import { DEFAULT_SHOW } from "@/components/PublicQuote";
import {
  loadQuoteSettings, saveQuoteSettings, loadServices, loadSalespeople, loadQuoteMemory, readColumns, addDays, QUOTE_DEFAULTS,
} from "@/lib/quoteBuilder";
import { fireConfetti } from "@/lib/confetti";
import { setupMsg, setupNote } from "@/lib/dbUpdates";
import { copyText } from "@/lib/copy";
import { billTo, greetName, billedTo, needs070, without070 } from "@/lib/billing";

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
  client_name: "", attn: "", contact_name: "", bill_as: "", phone: "", email: "", address: "", title: "", notes: "",
  items: [], tax_rate: 0.13, deposit_percent: 0, status: "draft",
  service: "", description: "", salesperson_id: null, salesperson_name: "", valid_until: "", currency: "CAD",
  discount_type: "amount", discount_value: 0, deposit_type: "percent", deposit_amount: 0, start_date: "", approve_within_days: null,
  costs: {}, markup: null, payment_schedule: [],
};

// older quotes: give every line the new fields
const normLine = (it) => ({ unit: "each", details: "", photos: [], link: "", optional: false, ...it, links: linksOf(it), id: it.id || uid() });
// added by 022_quote_costs_templates.sql (left out of the save if that SQL hasn't been run yet)
const COST_COLS = ["costs", "markup"];
const SCHED_COLS = ["payment_schedule"]; // 029
const LAYOUT_COLS = ["design_photos"]; // 060: sprinkler layout pictures
// new fields added by 017_quote_builder.sql (left out of the save if that SQL hasn't been run yet)
const NEW_QUOTE_COLS = ["service", "description", "salesperson_id", "salesperson_name", "valid_until", "currency", "discount_type",
  "discount_value", "discount", "deposit_type", "deposit_amount", "deposit", "balance", "start_date", "approve_within_days", "columns",
  "show", "gallery_service", "gallery_photos", "terms", "template_id"];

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
  const [settings, setSettings] = useState(QUOTE_DEFAULTS);
  const [services, setServices] = useState([]);
  const [salespeople, setSalespeople] = useState([]);
  const [memory, setMemory] = useState({ items: [], descriptions: {}, salespeople: [] });
  const [review, setReview] = useState(false);
  const [starters, setStarters] = useState([]);
  const [tplName, setTplName] = useState(null); // "Save as template" name sheet
  const cloud = account && account.mode === "cloud";

  const companyServices = useMemo(() => offeredServices(account), [account]);

  useEffect(() => {
    if (!account) return;
    if (!cloud) {
      // no database (preview): show the builder so it can be tried, but nothing saves
      (async () => {
        setServices(await loadServices(account));
        setSalespeople([{ id: null, name: "Me", team: true }]);
        setCustomers(localList("customers"));
        setQ({ ...BLANK, salesperson_name: "Me", valid_until: addDays(QUOTE_DEFAULTS.validDays), approve_within_days: QUOTE_DEFAULTS.approveDays, columns: readColumns() });
        setMsg("Preview only: sign in to save and send quotes.");
      })();
      return;
    }
    supabase.from("customers").select("*").order("name").then(({ data }) => setCustomers(data || []));
    loadStarters();
    (async () => {
      const [st, svcs, mem] = await Promise.all([loadQuoteSettings(account), loadServices(account), loadQuoteMemory(account)]);
      setSettings(st);
      setServices(svcs);
      setMemory(mem);
      setSalespeople(await loadSalespeople(account, st, mem.salespeople));
      // a new quote starts from the company's quote settings
      const me = account.user ? { salesperson_id: account.user.id, salesperson_name: (account.profile && account.profile.full_name) || "" } : {};
      const fresh = {
        ...BLANK, ...me, tax_rate: Number(st.hst) || 0, deposit_percent: Number(st.depositPercent) || 0,
        currency: st.currency || "CAD", valid_until: addDays(st.validDays), approve_within_days: Number(st.approveDays) || null,
        columns: readColumns(), show: { ...DEFAULT_SHOW }, terms: (st.terms || {})._all || "",
      };
      if (!isNew) {
        const { data, error } = await supabase.from("quotes").select("*").eq("id", id).maybeSingle();
        if (error || !data) return setMsg("Couldn't find that quote.");
        let items = (Array.isArray(data.items) ? data.items : []).map(normLine);
        let extra = {};
        // ?addDesign=<id>: "Add to quote" from Design Studio with the parts: append them (Save to keep)
        if (params.get("addDesign")) {
          const { data: d } = await supabase.from("designs").select("*").eq("id", params.get("addDesign")).maybeSingle();
          if (d && (!data.customer_id || d.customer_id === data.customer_id)) {
            const book = await loadPricing(account).catch(() => null);
            const lines = quoteItemsFromDesign(d, bookFor(book, d), (await loadCatalog(account)).cat).map(normLine);
            items = [...items, ...lines];
            extra = { _designId: d.id };
            setMsg(`Added ${lines.length} line${lines.length === 1 ? "" : "s"} from “${d.name}” and its layout picture. Check the prices, then Save.`);
          }
        }
        setQ({ ...BLANK, ...data, items, ...extra });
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
          // the design's parts get price book prices where a name matches (irrigation service)
          const book = fromDesign ? await loadPricing(account).catch(() => null) : null;
          const irrigation = fromDesign ? bookFor(book, fromDesign) : null;
          const { data: siteRow } = fromDesign && fromDesign.property_id
            ? await supabase.from("properties").select("id, address").eq("id", fromDesign.property_id).maybeSingle()
            : { data: null };
          setQ({
            ...fresh,
            customer_id: c.id,
            property_id: site,
            ...billTo(c),
            phone: c.phone || "",
            email: c.email || "",
            address: (siteRow && siteRow.address) || (prop && prop.address) || c.address || "",
            ...(fromDesign ? { title: fromDesign.name, service: "irrigation", items: params.get("nolines") ? [] : quoteItemsFromDesign(fromDesign, irrigation, (await loadCatalog(account)).cat).map(normLine), _designId: fromDesign.id } : {}),
            // "Add to quote" → New quote: the layout picture it uploaded
            ...(fromDesign && params.get("dphoto") ? { design_photos: [{ path: params.get("dphoto"), caption: params.get("dcaption") || `Sprinkler layout – ${fromDesign.name}`, design_id: fromDesign.id }] } : {}),
          });
          if (fromDesign) setMsg(params.get("nolines") ? "The layout picture is on this quote. Add your lines, then Save." : irrigation ? "Parts list added from the design, with your price book prices where they match. Fill in the rest." : "Parts list added from the design. Fill in your prices.");
          return;
        }
      }
      const pinId = params.get("pin");
      if (pinId) {
        const { data: p } = await supabase.from("pins").select("*").eq("id", pinId).maybeSingle();
        if (p) {
          const svc = SERVICE_BY_KEY[p.service];
          setQ({
            ...fresh,
            pin_id: p.id,
            service: p.service || "",
            customer_id: p.customer_id || null,
            client_name: p.name || "",
            phone: p.phone || "",
            email: p.email || "",
            address: p.address || "",
            title: svc ? svc.label : "",
            notes: "",
            items: svc || p.price ? [{ ...blankLine(p.service || ""), description: svc ? svc.label : "Service", price: p.price ? Number(p.price) : "" }] : [],
          });
          return;
        }
      }
      setQ({ ...fresh });
    })();
  }, [account, cloud, id, isNew, params]);

  async function loadStarters() {
    if (!supabase) return;
    const { data } = await supabase.from("quote_starters").select("*").order("name");
    setStarters((data || []).map((t) => ({ ...t, canDelete: account && (t.created_by === account.user.id || isManager(account)) })));
  }

  // with the Qty column switched off, every line counts once
  const priced = useMemo(() => {
    if (!q) return null;
    const qtyOn = !q.columns || q.columns.qty !== false;
    return { ...q, items: (q.items || []).map((it) => (qtyOn ? it : { ...it, qty: 1 })) };
  }, [q]);
  const totals = useMemo(() => (priced ? quoteTotalsFull(priced, priced.chosen_optional || []) : null), [priced]);

  if (!account) return <div className="auth"><Loader2 className="spin" /></div>;
  if (!q) return <div className="page">{msg ? <p className="auth-msg">{msg}</p> : <div className="auth"><Loader2 className="spin" /></div>}</div>;

  const locked = q.status === "accepted" || q.status === "declined";
  const canEdit = canWriteWork(account) && !locked;
  const set = (patch) => setQ((cur) => ({ ...cur, ...patch }));
  const cur = q.currency || "CAD";
  const fm = (n) => moneyIn(n, cur);
  const link = q.token && typeof window !== "undefined" ? `${window.location.origin}/q/${q.token}` : "";
  const first = greetName(q);
  const shareText = `Hi ${first}, here's your quote from ${(account.company && account.company.name) || "us"}: ${link}`;

  async function save(status) {
    if (!q.client_name.trim()) return setMsg("Add the client's name first.");
    if (status === "sent" && !priced.items.some((it) => !it.optional && lineTotal(it) > 0)) return setMsg("Add at least one item with a price.");
    setBusy(true);
    setMsg("");
    // every quote is linked to a customer: use the picked one, or save a new one
    let customerId = q.customer_id || null;
    let newClient = null;
    if (!customerId) {
      const same = customers.find((c) => c.name.trim().toLowerCase() === q.client_name.trim().toLowerCase() && (c.phone || "") === (q.phone || ""));
      if (same) customerId = same.id;
      else {
        const base = { company_id: account.company.id, created_by: account.user.id, name: q.client_name.trim(), phone: q.phone || "", email: q.email || "", address: q.address || "" };
        const co = q._nc ? (q._nc.company || "").trim() : "";
        const extra = q._nc ? { company: co, lead_source: q._nc.lead_source || "", bill_to_company: !!co && !!q._nc.bill_to_company, attn_contact: !!co && !!q._nc.bill_to_company && !!q._nc.attn_contact } : {};
        let { data: nc, error: ce } = await supabase.from("customers").insert({ ...base, ...extra }).select("*").single();
        if (ce && needs070(ce.message)) ({ data: nc, error: ce } = await supabase.from("customers").insert({ ...base, ...without070(extra) }).select("*").single());
        if (ce && /company|lead_source|column/.test(ce.message || "")) ({ data: nc, error: ce } = await supabase.from("customers").insert(base).select("*").single());
        if (!ce && nc) { customerId = nc.id; setCustomers((all) => [...all, nc]); newClient = { ...base, ...extra, ...nc }; }
      }
    }
    // who it's billed to: a new client billed as their company; or sending (again) a quote that follows the client's setting
    const linked = newClient || customers.find((c) => c.id === customerId) || null;
    let bill = { client_name: q.client_name.trim(), attn: q.attn || "", contact_name: q.contact_name || "", bill_as: q.bill_as || "" };
    if (newClient && newClient.bill_to_company) bill = billTo(newClient, "");
    else if (linked && status === "sent" && !q.bill_as && q.status !== "accepted") bill = billTo(linked, "");
    const cleanItems = priced.items.map(({ _linkOpen, ...it }) => {
      const links = linksOf(it).map((x) => x.trim()).filter(Boolean);
      return { ...it, links, link: links[0] || "", qty: Number(it.qty) || 0, price: Number(it.price) || 0 };
    });
    const ids = new Set(cleanItems.map((it) => it.id));
    const cleanCosts = Object.fromEntries(Object.entries(q.costs || {}).filter(([k]) => ids.has(k)).map(([k, v]) =>
      [k, Object.fromEntries(COST_TYPES.map((t) => [t.key, Math.max(0, Number((v || {})[t.key]) || 0)]).filter(([, n]) => n > 0))]).filter(([, v]) => Object.keys(v).length));
    const row = {
      customer_id: customerId,
      ...(q.property_id ? { property_id: q.property_id } : {}),
      source: "manual",
      client_name: bill.client_name || q.client_name.trim(),
      ...(bill.attn || bill.bill_as || (bill.contact_name && bill.contact_name !== bill.client_name) || q.attn || q.bill_as ? { attn: bill.attn, contact_name: bill.contact_name, bill_as: bill.bill_as } : {}),
      phone: q.phone || "",
      email: q.email || "",
      address: q.address || "",
      title: q.title || (cleanItems[0] && cleanItems[0].description) || "",
      notes: q.notes || "",
      items: cleanItems,
      tax_rate: Number(q.tax_rate) || 0,
      deposit_percent: Number(q.deposit_percent) || 0,
      subtotal: totals.subtotal,
      tax: totals.tax,
      total: totals.total,
      status: status || q.status,
      updated_at: new Date().toISOString(),
      ...(status === "sent" && !q.sent_at ? { sent_at: new Date().toISOString() } : {}),
      service: q.service || "",
      description: q.description || "",
      salesperson_id: q.salesperson_id || null,
      salesperson_name: q.salesperson_name || "",
      valid_until: q.valid_until || null,
      currency: q.currency || "CAD",
      discount_type: q.discount_type || "amount",
      discount_value: Number(q.discount_value) || 0,
      discount: totals.discount,
      deposit_type: q.deposit_type || "percent",
      deposit_amount: Number(q.deposit_amount) || 0,
      deposit: totals.deposit,
      balance: totals.balance,
      start_date: q.start_date || null,
      approve_within_days: q.approve_within_days || null,
      columns: q.columns || { details: true, qty: true, unit: true },
      show: q.show || DEFAULT_SHOW,
      gallery_service: q.gallery_service || "",
      gallery_photos: q.gallery_photos || null,
      terms: q.terms || "",
      template_id: q.template_id || null,
      costs: cleanCosts,
      payment_schedule: cleanSchedule(q.payment_schedule),
      design_photos: Array.isArray(q.design_photos) ? q.design_photos : [],
      markup: q.markup === "" || q.markup == null ? null : Number(q.markup),
    };
    const needsCostSql = (e) => e && /column|schema cache/.test(e.message || "") && COST_COLS.some((c) => (e.message || "").includes(`'${c}'`) || (e.message || "").includes(`"${c}"`) || (e.message || "").includes(` ${c} `));
    const needsSchedSql = (e) => e && /column|schema cache/.test(e.message || "") && (e.message || "").includes("payment_schedule");
    if (!row.payment_schedule.length) delete row.payment_schedule;
    if (!row.design_photos.length && !(q.id && Array.isArray(q.design_photos))) delete row.design_photos;
    const needsLayoutSql = (e) => e && /column|schema cache/.test(e.message || "") && (e.message || "").includes("design_photos");
    const noCosts = Object.fromEntries(Object.entries(row).filter(([k]) => !COST_COLS.includes(k) && !SCHED_COLS.includes(k)));
    const oldRow = Object.fromEntries(Object.entries(noCosts).filter(([k]) => !NEW_QUOTE_COLS.includes(k)));
    const needsSql = (e) => e && /column|schema cache/.test(e.message || "") && NEW_QUOTE_COLS.some((c) => (e.message || "").includes(c));
    let saved;
    let note = "";
    if (isNew || !q.id) {
      const ins = (r) => supabase.from("quotes").insert({ ...r, company_id: account.company.id, created_by: account.user.id, pin_id: q.pin_id || null }).select("*").single();
      let { data, error } = await ins(row);
      if (error && needs070(error.message)) { ({ data, error } = await ins(without070(row))); note = setupNote("070"); }
      if (needsLayoutSql(error)) { const { design_photos: _d, ...r } = row; ({ data, error } = await ins(r)); note = setupNote("060"); }
      if (needsSchedSql(error)) { const { payment_schedule: _p, ...r } = row; ({ data, error } = await ins(r)); note = setupNote("029"); }
      if (needsCostSql(error)) { ({ data, error } = await ins(noCosts)); note = setupNote("022"); }
      if (needsSql(error)) { ({ data, error } = await ins(oldRow)); note = setupNote("017"); }
      if (error) { setBusy(false); return setMsg(error.message); }
      saved = data;
      // made from a design: link them, so the client's layout page can show this quote (058)
      if (q._designId) supabase.from("designs").update({ quote_id: saved.id }).eq("id", q._designId).then(() => {}, () => {});
    } else {
      const upd = (r) => supabase.from("quotes").update(r).eq("id", q.id).select("*").single();
      let { data, error } = await upd(row);
      if (error && needs070(error.message)) { ({ data, error } = await upd(without070(row))); note = setupNote("070"); }
      if (needsLayoutSql(error)) { const { design_photos: _d, ...r } = row; ({ data, error } = await upd(r)); note = setupNote("060"); }
      if (needsSchedSql(error)) { const { payment_schedule: _p, ...r } = row; ({ data, error } = await upd(r)); note = setupNote("029"); }
      if (needsCostSql(error)) { ({ data, error } = await upd(noCosts)); note = setupNote("022"); }
      if (needsSql(error)) { ({ data, error } = await upd(oldRow)); note = setupNote("017"); }
      if (error) { setBusy(false); return setMsg(error.message); }
      saved = data;
      if (q._designId) supabase.from("designs").update({ quote_id: saved.id }).eq("id", q._designId).then(() => {}, () => {});
    }
    // a salesperson typed in by hand is remembered for next time (owners/managers save it to settings)
    if (q._newSalesperson && !(settings.salespeople || []).includes(q._newSalesperson)) {
      const list = [...(settings.salespeople || []), q._newSalesperson];
      if (!(await saveQuoteSettings(account, { salespeople: list }))) setSettings((s) => ({ ...s, salespeople: list }));
    }
    setBusy(false);
    setQ({ ...BLANK, ...q, ...saved, costs: saved.costs || q.costs || {}, _newClient: false, _nc: null, _newSalesperson: null, items: (saved.items || []).map(normLine) });
    if (note) setMsg("Saved" + note);
    if (isNew) router.replace(`/quotes/${saved.id}${status === "sent" ? "?shared=1" : ""}`);
    if (status === "sent") setShare(true);
    else if (!note) setMsg("Saved");
    return saved;
  }

  // the Save buttons: save, then back to the quote list
  async function saveAndLeave() {
    const saved = await save();
    if (saved) router.push("/quotes?saved=1");
  }

  async function saveScheduleFor(service, rows) {
    const schedules = { ...(settings.schedules || {}), [service]: cleanSchedule(rows).map(({ id, ...r }) => r) };
    const er = await saveQuoteSettings(account, { schedules });
    if (er) return setMsg(/permission|denied|policy/i.test(er) ? "Only owners and managers can save schedules for a service." : er);
    setSettings((st) => ({ ...st, schedules }));
    setMsg("Saved. New quotes for this service start with this payment schedule.");
  }

  // ---------- templates ----------
  function applyStarter(t) {
    const d = t.data || {};
    const { items: lines, costs: lc } = cloneLines((d.items || []).map(normLine), d.costs || {}, uid);
    setQ((cur) => ({
      ...cur,
      items: [...(cur.items || []), ...lines],
      costs: { ...(cur.costs || {}), ...lc },
      service: cur.service || t.service || "",
      title: cur.title || d.title || "",
      description: cur.description || d.description || "",
      notes: cur.notes || d.notes || "",
      terms: d.terms && !(cur.terms || "").trim() ? d.terms : cur.terms,
      markup: cur.markup ?? d.markup ?? null,
      payment_schedule: (cur.payment_schedule || []).length ? cur.payment_schedule : (d.payment_schedule || []),
    }));
    setMsg(`Added “${t.name}”: ${lines.length} item${lines.length === 1 ? "" : "s"}.`);
  }
  async function deleteStarter(t) {
    if (!window.confirm(`Delete the template “${t.name}”? Quotes already made from it stay as they are.`)) return;
    const { error } = await supabase.from("quote_starters").delete().eq("id", t.id);
    if (error) return setMsg(error.message);
    setStarters((all) => all.filter((x) => x.id !== t.id));
  }
  async function saveStarter() {
    const name = (tplName || "").trim();
    if (!name) return;
    const items = (q.items || []).map(({ _linkOpen, ...it }) => ({ ...it, links: linksOf(it).filter((x) => x.trim()) }));
    const data = { title: q.title || "", description: q.description || "", notes: q.notes || "", terms: q.terms || "", items, costs: q.costs || {}, markup: q.markup ?? null, payment_schedule: cleanSchedule(q.payment_schedule) };
    const { data: row, error } = await supabase.from("quote_starters").insert({ company_id: account.company.id, created_by: account.user.id, name, service: q.service || "", data }).select("*").single();
    if (error) return setMsg(/quote_starters|schema cache|does not exist/.test(error.message || "") ? setupMsg("022") : error.message);
    setStarters((all) => [...all, { ...row, canDelete: true }].sort((a, b) => a.name.localeCompare(b.name)));
    setTplName(null);
    setMsg(`Saved as template “${name}”.`);
  }

  const showCosts = canSeePrices(account);
  const cs = costSummary(priced, priced.chosen_optional || []);
  const gp = grossProfit(totals, cs.total);
  const discMode = Number(q.discount_value) > 0 || q._discOn ? (q.discount_type === "percent" ? "percent" : "amount") : "none";

  // lines that go on the job: everything except optional add-ons the client didn't pick
  const jobLines = priced.items.filter((it) => !it.optional || (q.chosen_optional || []).includes(it.id));

  async function copy() {
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else setMsg("Couldn't copy here. Press and hold the link to copy it.");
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
        notes: jobLines.map((it) => `${it.description} (${fm(lineTotal(it))})`).join(", "), crew_ids: [],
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
        items: jobLines, notes: jobLines.map((it) => `${it.description} (${fm(lineTotal(it))})`).join(", "), crew_ids: [],
      };
      let { data: job, error } = await supabase.from("jobs").insert(row).select("id").single();
      if (error && /items|property_id|status|scheduled_on/.test(error.message || "")) {
        throw new Error(setupMsg("011"));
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
      <header className="page-top qb-top">
        <button className="icon-plain" onClick={() => router.push("/quotes")} aria-label="Back"><ArrowLeft size={22} /></button>
        <div className="grow qb-top-title">
          <h1>{isNew ? "Create Quote" : q.client_name || "Quote"}</h1>
          <span className="muted small">{isNew ? "New quote" : <span className="qpill" style={{ "--h": st.hue }}>{st.label}</span>}</span>
        </div>
        {canWriteWork(account) && cloud && !locked && (
          <button className="primary-sm qb-top-save" onClick={saveAndLeave} disabled={busy} aria-label="Save quote">{busy ? <Loader2 size={16} className="spin" /> : <Save size={16} />}<span className="qb-save-full"> Save Quote</span><span className="qb-save-short"> Save</span></button>
        )}
      </header>

      {!isNew && cloud && <ChangeRequests q={q} canHandle={canWriteWork(account)} onAllDone={() => set({ changes_requested_at: null })} />}
      {!isNew && cloud && (
        <SignedCard q={q} canChange={canWriteWork(account)} onRef={(ref_code, signed_at) => set({ ref_code, signed_at })}
          onReopened={async () => {
            const { data } = await supabase.from("quotes").select("*").eq("id", q.id).maybeSingle();
            if (data) setQ({ ...BLANK, ...data, items: (Array.isArray(data.items) ? data.items : []).map(normLine) });
            setMsg("Back to a draft. Make your changes, then send it again for a new signature.");
          }} />
      )}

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
          <QuoteContract account={account} quote={q} />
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

      <ClientPicker q={q} set={set} customers={customers} canEdit={canEdit} />

      <QuoteDetails q={q} set={set} canEdit={canEdit} account={account} services={services} setServices={setServices}
        salespeople={salespeople} setSalespeople={setSalespeople} memory={memory} TextTools={TextTools}
        totals={totals} savedSchedules={settings.schedules || {}} onSaveSchedule={saveScheduleFor} />

      <LineItems q={q} set={set} canEdit={canEdit} account={account} memory={memory} services={services} TextTools={TextTools}
        starters={starters} onApplyStarter={applyStarter} onDeleteStarter={deleteStarter} canSeeCosts={showCosts}
        upsellRules={Array.isArray(settings.upsells) ? settings.upsells : STARTER_UPSELLS} />
      <QuoteLayouts q={q} set={set} account={account} canEdit={canEdit && cloud} onLines={async (d) => {
        const book = await loadPricing(account).catch(() => null);
        const lines = quoteItemsFromDesign(d, bookFor(book, d), (await loadCatalog(account)).cat).map(normLine);
        setQ((cur) => ({ ...cur, items: [...(cur.items || []), ...lines] }));
        setMsg(`Added the layout picture and ${lines.length} line${lines.length === 1 ? "" : "s"} from “${d.name}”. Check the prices, then Save.`);
      }} />

      <section className="panel qtotals qb-totals">
        <StepHead n={4} title="Totals, Taxes & Deposit" sub="Discounts, HST and the deposit you collect." />
        <div className="qrow"><span>Subtotal</span><b>{fm(totals.subtotal)}</b></div>
        {totals.optional > 0 && <div className="qrow muted small"><span>Optional add-ons (not in total)</span><span>{fm(totals.optional)}</span></div>}
        <div className="qrow">
          <span className="qb-inline">Discount
            {canEdit && (
              <span className="qb-amt">
                <select className="qb-select sm" value={discMode} aria-label="Discount type"
                  onChange={(e) => (e.target.value === "none" ? set({ discount_value: 0, _discOn: false }) : set({ discount_type: e.target.value, _discOn: true }))}>
                  <option value="none">None</option>
                  <option value="amount">$ amount</option>
                  <option value="percent">% percent</option>
                </select>
                {discMode !== "none" && (
                  <input type="number" inputMode="decimal" min="0" step="0.01" value={q.discount_value || ""} placeholder="0" autoFocus={!!q._discOn && !Number(q.discount_value)}
                    onChange={(e) => set({ discount_value: e.target.value })} aria-label={discMode === "percent" ? "Discount percent" : "Discount amount"} />
                )}
              </span>
            )}
          </span>
          <b>{totals.discount > 0 ? `−${fm(totals.discount)}` : fm(0)}</b>
        </div>
        <div className="qrow">
          <span className="qb-inline">HST rate
            {canEdit ? (
              <span className="qb-amt">
                <input type="number" inputMode="decimal" min="0" max="100" step="0.5" value={Math.round((Number(q.tax_rate) || 0) * 1000) / 10}
                  onChange={(e) => set({ tax_rate: (Number(e.target.value) || 0) / 100 })} aria-label="HST rate" />
                <span className="muted">%</span>
              </span>
            ) : <small className="muted"> {Math.round((Number(q.tax_rate) || 0) * 1000) / 10}%</small>}
          </span>
          <b>{fm(totals.tax)}</b>
        </div>
        <div className="qrow qgrand"><span>Total</span><b>{fm(totals.total)}</b></div>
        <div className="qrow">
          <span className="qb-inline">Deposit
            {canEdit && (
              <span className="qb-amt">
                <select className="qb-select sm" value={q.deposit_type === "amount" ? "amount" : "percent"} onChange={(e) => set({ deposit_type: e.target.value })} aria-label="Deposit type">
                  <option value="percent">% percent</option>
                  <option value="amount">$ amount</option>
                </select>
                <input type="number" inputMode="decimal" min="0" step="0.01"
                  value={q.deposit_type === "amount" ? q.deposit_amount || "" : q.deposit_percent || ""} placeholder="0"
                  onChange={(e) => set(q.deposit_type === "amount" ? { deposit_amount: e.target.value } : { deposit_percent: e.target.value })} aria-label="Deposit" />
              </span>
            )}
          </span>
          <b>{fm(totals.deposit)}</b>
        </div>
        <div className="qrow"><span>Balance after deposit</span><b>{fm(totals.balance)}</b></div>

        <label className="field qb-start">
          <span>Next available start date{q.approve_within_days ? ` if approved within ${q.approve_within_days} days` : ""}</span>
          <input type="date" value={q.start_date || ""} onChange={(e) => set({ start_date: e.target.value })} disabled={!canEdit} />
        </label>

        {showCosts && (
          <div className="qb-internal">
            <div className="qb-internal-head">
              <b>Internal pricing <small>(hidden from customer)</small></b>
              {canEdit && (
                <span className="qb-markup">
                  <label><span>Markup %</span>
                    <input type="number" inputMode="decimal" min="0" step="1" value={q.markup ?? ""} placeholder="0" onChange={(e) => set({ markup: e.target.value })} aria-label="Markup percent" /></label>
                  <button type="button" className="qb-mini qb-apply" disabled={!cs.hasCosts && !Object.keys(q.costs || {}).length}
                    title={Object.keys(q.costs || {}).length ? "Set each line's price from its internal costs" : "Add internal costs to your lines first"}
                    onClick={() => { set({ items: applyMarkup(q.items || [], q.costs || {}, q.markup) }); setMsg(`Prices set from costs + ${Number(q.markup) || 0}% markup.`); }}>
                    <Wand2 size={15} /> Apply
                  </button>
                </span>
              )}
            </div>
            <div className="qb-internal-grid">
              {COST_TYPES.map((t) => <div key={t.key}><span>{t.label}</span><b>{fm(cs.by[t.key])}</b></div>)}
              <div><span>Total cost</span><b>{fm(cs.total)}</b></div>
              <div><span>Gross profit</span><b className={gp.gross >= 0 ? "good" : "warn"}>{fm(gp.gross)}</b></div>
            </div>
            <div className="qrow qb-margin"><span>Profit margin</span><b className={gp.gross >= 0 ? "good" : "warn"}>{gp.margin.toFixed(1)}%</b></div>
            {!cs.hasCosts && <small className="muted">Open &ldquo;Internal costs&rdquo; on a line to enter what it costs you. Before HST{totals.discount ? ", after the discount" : ""}.</small>}
          </div>
        )}
      </section>

      <ClientView q={q} set={set} canEdit={canEdit && cloud} account={account} services={services} settings={settings} totals={totals}
        onSave={save} onSaveLeave={saveAndLeave} busy={busy} review={review} setReview={setReview} TextTools={TextTools}
        onSaveTemplate={canWriteWork(account) && cloud && (q.items || []).length ? () => setTplName(q.title || "") : null} />

      {tplName !== null && (
        <div className="dash-overlay" onClick={() => setTplName(null)}>
          <form className="dash-sheet glass" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); saveStarter(); }} role="dialog" aria-label="Save as template">
            <div className="grab" />
            <button type="button" className="icon-plain sheet-x" onClick={() => setTplName(null)} aria-label="Close"><X size={22} /></button>
            <h2><LayoutTemplate size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Save as template</h2>
            <p className="muted small">Saves the service, title, description, notes, terms, {(q.items || []).length} line item{(q.items || []).length === 1 ? "" : "s"} and their internal costs. The client&rsquo;s details aren&rsquo;t saved.</p>
            <label className="field"><span>Template name</span><input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="e.g. Standard 400 sq ft patio" autoFocus maxLength={80} /></label>
            <button className="abtn" disabled={!tplName.trim()}><Check size={18} /> Save template</button>
          </form>
        </div>
      )}

      {msg && <p className={`auth-msg ${/saved|booked/i.test(msg) ? "ok" : ""}`}>{msg}</p>}

      {canWriteWork(account) && cloud && (
        <div className="qbar">
          {!locked && (
            <button className="ghost" onClick={saveAndLeave} disabled={busy}>Save</button>
          )}
          {q.status === "draft" && (
            <button className="abtn" onClick={() => setReview(true)} disabled={busy}>
              {busy ? <Loader2 size={20} className="spin" /> : <><Send size={18} /> Review &amp; send</>}
            </button>
          )}
          {q.status === "sent" && (
            <button className="abtn" onClick={() => setShare(true)}><Send size={18} /> Share again</button>
          )}
          {q.status === "sent" && q.id && q.no_followup !== undefined && (
            <label className="toggle-row fu-toggle"><input type="checkbox" checked={!q.no_followup}
              onChange={async (e) => { const off = !e.target.checked; const er = await setQuoteFollowup(q.id, off); if (er) setMsg(er); else setQ((x) => ({ ...x, no_followup: off })); }} /> Automatic follow-ups for this quote</label>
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
              <EmailButton account={account} to={q.email || ""} sentLabel="Emailed"
                subject={`${billedTo(q) ? `Quote for ${q.client_name}` : "Your quote"} from ${(account.company && account.company.name) || "us"}${q.title ? ` – ${q.title}` : ""}`}
                text={`Hi ${first},\n\nHere's your quote from ${(account.company && account.company.name) || "us"}. Tap the button below to view it and approve it online.`}
                button={{ label: "View your quote", url: link }}>
                <Mail size={20} /><span>Email</span>
              </EmailButton>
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
