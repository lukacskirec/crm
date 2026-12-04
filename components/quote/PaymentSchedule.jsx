"use client";

import { useEffect } from "react";
import { Plus, X, CalendarClock, Save, Wand2, AlertTriangle, Check } from "lucide-react";
import { moneyIn } from "@/lib/quoteMath";
import { scheduleAmounts, newRow, EXAMPLE_SCHEDULE } from "@/lib/paymentSchedule";

const KINDS = [["deposit", "Deposit"], ["percent", "% of balance"], ["amount", "$ amount"]];

// "When you pay what": shown to the client under the totals. Save one per service and it fills in next time.
export default function PaymentSchedule({ q, set, canEdit, totals, services, saved = {}, onSaveForService }) {
  const rows = Array.isArray(q.payment_schedule) ? q.payment_schedule : [];
  const cur = q.currency || "CAD";
  const svc = (services.find((s) => s.key === q.service) || {}).label || "";
  const mine = q.service && saved[q.service];

  // a new quote for a service with a saved schedule starts with it
  useEffect(() => {
    if (canEdit && !rows.length && mine && mine.length && !q.id) set({ payment_schedule: mine.map((r) => ({ ...r, id: newRow().id })) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.service]);

  const setRows = (next) => set({ payment_schedule: next });
  const upd = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const calc = scheduleAmounts(rows, totals);
  const hasDeposit = rows.some((r) => r.kind === "deposit");

  return (
    <div className="field ps">
      <span className="qb-label-row"><span className="ps-title"><CalendarClock size={14} /> Payment schedule</span><em className="opt">shown to the client</em></span>
      {rows.length === 0 ? (
        canEdit && (
          <div className="ps-empty">
            {mine && <button type="button" className="qb-mini" onClick={() => setRows(mine.map((r) => ({ ...r, id: newRow().id })))}><Wand2 size={13} /> Use saved schedule for {svc}</button>}
            <button type="button" className="qb-mini" onClick={() => setRows(EXAMPLE_SCHEDULE.map((r) => ({ ...r, id: newRow().id })))}><Plus size={13} /> Deposit + 35 / 35 / 30</button>
            <button type="button" className="qb-mini" onClick={() => setRows([newRow()])}><Plus size={13} /> Start blank</button>
          </div>
        )
      ) : (
        <>
          <ul className="ps-rows">
            {calc.rows.map((r, i) => (
              <li key={r.id || i}>
                <div className="ps-top">
                  <input className="ps-label" value={r.label} onChange={(e) => upd(i, { label: e.target.value })} placeholder={r.kind === "deposit" ? "Deposit" : `Payment ${i + (hasDeposit ? 0 : 1)}`} disabled={!canEdit} aria-label="Payment name" />
                  <select className="qb-select sm" value={r.kind} onChange={(e) => upd(i, { kind: e.target.value })} disabled={!canEdit} aria-label="How it's worked out">
                    {KINDS.map(([k, l]) => <option key={k} value={k} disabled={k === "deposit" && hasDeposit && r.kind !== "deposit"}>{l}</option>)}
                  </select>
                  {r.kind !== "deposit" && (
                    <span className="ps-val">{r.kind === "amount" && "$"}<input type="number" inputMode="decimal" min="0" step={r.kind === "percent" ? "1" : "0.01"} value={r.value ?? ""} onChange={(e) => upd(i, { value: e.target.value })} disabled={!canEdit} aria-label={r.kind === "percent" ? "Percent" : "Amount"} />{r.kind === "percent" && "%"}</span>
                  )}
                  <b className="ps-amt">{moneyIn(r.amount, cur)}</b>
                  {canEdit && <button type="button" className="icon-plain" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove payment"><X size={15} /></button>}
                </div>
                <textarea className="ps-due" rows={2} value={r.due} onChange={(e) => upd(i, { due: e.target.value })} placeholder="When it's due, e.g. Due upon completion" disabled={!canEdit} aria-label="When it's due" />
                {r.kind === "deposit" && !calc.deposit && <small className="muted">Set the deposit in step 4 (Totals).</small>}
              </li>
            ))}
          </ul>
          <div className={`ps-check${calc.ok ? " ok" : ""}`}>
            {calc.ok ? <><Check size={14} /> Adds up to the {moneyIn(totals.total, cur)} total</>
              : <><AlertTriangle size={14} /> {calc.remaining > 0 ? `${moneyIn(calc.remaining, cur)} not scheduled yet` : `${moneyIn(-calc.remaining, cur)} more than the total`}{calc.pctSum ? ` · percentages add to ${calc.pctSum}%` : ""}</>}
          </div>
          {calc.deposit > 0 && rows.some((r) => r.kind === "percent") && <small className="muted">Percentages are of the {moneyIn(calc.base, cur)} balance after the deposit.</small>}
          {canEdit && (
            <div className="row-actions" style={{ justifyContent: "flex-start" }}>
              <button type="button" className="qb-mini" onClick={() => setRows([...rows, newRow()])}><Plus size={13} /> Add payment</button>
              {q.service && onSaveForService && <button type="button" className="qb-mini" onClick={() => onSaveForService(q.service, rows)}><Save size={13} /> Save for {svc || "this service"}</button>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
