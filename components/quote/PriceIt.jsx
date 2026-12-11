"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { X, Loader2, Plus, Minus, Check, Tag, ChevronLeft, Settings2 } from "lucide-react";
import { loadPricing, serviceLabel, money, isEstimate } from "@/lib/pricing";
import { priceBookLines, fromPrice, missingChoice } from "@/lib/priceBookLines";
import { isManager } from "@/components/AppShell";

// "Price it": pick a service from this company's price book, answer the same questions the booking page asks,
// and the priced lines drop onto the quote (still editable). Same math as booking, so the prices always match.
export default function PriceIt({ account, startWith = "", currency = "CAD", onAdd, onClose }) {
  const [book, setBook] = useState(null);
  const [err, setErr] = useState("");
  const [key, setKey] = useState(startWith);
  const [answers, setAnswers] = useState({});
  const [addons, setAddons] = useState([]);
  const owner = isManager(account);
  const cur = (n) => money(n, currency);

  useEffect(() => {
    loadPricing(account).then((p) => {
      if (p.missing) { setErr("The price book needs database update 045."); setBook({}); return; }
      setBook(p.services || {});
    }).catch((e) => { setErr(e.message || "Couldn't load your price book."); setBook({}); });
  }, [account]);

  const offered = useMemo(() => Object.entries(book || {}).filter(([, s]) => s && s.on).sort((a, b) => serviceLabel(a[0], a[1]).localeCompare(serviceLabel(b[0], b[1]))), [book]);
  const svc = key && book ? book[key] : null;
  const res = svc ? priceBookLines(key, svc, answers, addons) : null;
  const est = svc && isEstimate(svc);
  const needPick = svc && missingChoice(svc, answers);
  const pick = (k) => { setKey(k); setAnswers({}); setAddons([]); };

  return (
    <div className="dash-overlay" onClick={onClose}>
      <div className="dash-sheet glass qb-sheet pit" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Price it from your price book">
        <div className="grab" />
        <button className="icon-plain sheet-x" onClick={onClose} aria-label="Close"><X size={22} /></button>
        {!book ? <Loader2 className="spin" /> : !svc ? (
          <>
            <h2>Price it</h2>
            <p className="muted small">Your price book: the same prices clients see when they book online.</p>
            {err && <p className="auth-msg">{err}</p>}
            {offered.length === 0 ? (
              <div className="pit-empty">
                <p className="muted small">No services are switched on in your price book yet.</p>
                {owner && <Link className="ghost-sm" href="/pricing"><Settings2 size={15} /> Set up prices</Link>}
              </div>
            ) : (
              <ul className="qb-lib">
                {offered.map(([k, s]) => {
                  const from = fromPrice(s);
                  return (
                    <li key={k}>
                      <button type="button" onClick={() => pick(k)}>
                        <span className="grow"><b>{serviceLabel(k, s)}</b>
                          <span className="muted small">{isEstimate(s) ? "Priced by hand (estimate)" : from ? `From ${cur(from)}` : ""}{s.description ? ` · ${s.description}` : ""}</span>
                        </span>
                        <Tag size={17} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {owner && offered.length > 0 && <Link className="pit-edit" href="/pricing"><Settings2 size={14} /> Edit prices</Link>}
          </>
        ) : (
          <>
            <button type="button" className="pit-back" onClick={() => setKey("")}><ChevronLeft size={16} /> All services</button>
            <h2>{serviceLabel(key, svc)}</h2>
            {est && <p className="muted small pit-note">An estimate service: the lines come in with your price book prices to start from. Fill in the rest by hand.</p>}
            {(svc.items || []).map((it) => (
              <div key={it.id} className="pit-q">
                <span className="pit-label">{it.label}</span>
                {it.type === "fixed" && <span className="pit-fixed">{cur(it.price)} <small>always included</small></span>}
                {it.type === "per" && (
                  <div className="pit-per">
                    <button type="button" aria-label={`Less ${it.unit || ""}`} onClick={() => setAnswers((a) => ({ ...a, [it.id]: Math.max(0, (Number(a[it.id]) || 0) - 1) }))}><Minus size={16} /></button>
                    <input inputMode="decimal" value={answers[it.id] ?? ""} placeholder="0" aria-label={it.label}
                      onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); const max = it.max ? Number(it.max) : 100000; setAnswers((a) => ({ ...a, [it.id]: v === "" ? "" : String(Math.min(Number(v), max)) })); }} />
                    <button type="button" aria-label={`More ${it.unit || ""}`} onClick={() => setAnswers((a) => ({ ...a, [it.id]: Math.min((Number(a[it.id]) || 0) + 1, it.max ? Number(it.max) : 100000) }))}><Plus size={16} /></button>
                    <span className="muted small">{it.unit || ""} × {cur(it.price)}{it.max ? ` · up to ${it.max}` : ""}</span>
                  </div>
                )}
                {it.type === "choice" && (
                  <div className="pit-choices" role="radiogroup" aria-label={it.label}>
                    {(it.options || []).map((o) => (
                      <button type="button" key={o.id} role="radio" aria-checked={answers[it.id] === o.id} className={answers[it.id] === o.id ? "on" : ""}
                        onClick={() => setAnswers((a) => ({ ...a, [it.id]: o.id }))}>
                        {o.label}<small>{Number(o.price) ? cur(o.price) : "Included"}</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {(svc.addons || []).length > 0 && (
              <div className="pit-q">
                <span className="pit-label">Add-ons</span>
                <div className="pit-addons">
                  {svc.addons.map((a) => {
                    const on = addons.includes(a.id);
                    return (
                      <button type="button" key={a.id} role="checkbox" aria-checked={on} className={on ? "on" : ""}
                        onClick={() => setAddons((l) => (on ? l.filter((x) => x !== a.id) : [...l, a.id]))}>
                        <span className="pit-box">{on && <Check size={14} />}</span>{a.label}<small>{cur(a.price)}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="pit-foot">
              {res.minApplied && <p className="pit-min">Minimum charge applied: <b>{cur(res.minimum)}</b></p>}
              <div className="pit-total"><span>{est ? "Starting lines" : "Total"}</span><b>{est ? `${res.lines.length} line${res.lines.length === 1 ? "" : "s"}` : cur(res.total)}</b></div>
              <button className="primary" disabled={!res.lines.length || needPick}
                onClick={() => onAdd(res.lines, key)}>
                <Plus size={18} /> {needPick ? "Pick an option above" : `Add ${res.lines.length} line${res.lines.length === 1 ? "" : "s"} to the quote`}
              </button>
              {owner && <Link className="pit-edit" href="/pricing"><Settings2 size={14} /> Edit prices</Link>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
