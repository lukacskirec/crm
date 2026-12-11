"use client";

import { useState } from "react";
import { PlayCircle, Sparkles, RotateCcw, Check, HelpCircle, CreditCard, Users, PencilRuler, Megaphone } from "lucide-react";
import { useTour } from "@/components/tour/Tour";
import { TOURS, mainTourId, newToursFor, topicToursFor } from "@/lib/tours";

const TOPIC_ICONS = { paid: CreditCard, crews: Users, designs: PencilRuler, grow: Megaphone };

// Settings → Help & tour: take the tour again, replay "What's new", or reset.
export default function TourHelp() {
  const { start, state, reset, role, stepsFor } = useTour();
  const [msg, setMsg] = useState("");
  const main = mainTourId(role);
  const steps = stepsFor ? stepsFor(main).length : 0;
  const done = state && state.finished && state.finished[main];
  return (
    <>
      <section className="panel tour-help-set">
        <h2 className="card-label">Guided tour</h2>
        <p className="muted small">A walk around Crewly: where everything is and what it does. {role === "crew" ? "About a minute." : "About 2 minutes."} Skip any time.</p>
        <button className="primary slim" onClick={() => start(main)} disabled={!steps}><PlayCircle size={17} /> {done ? "Take the tour again" : "Take the full tour"}</button>
        {done && <p className="muted small"><Check size={13} /> You finished it on {new Date(done).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}.</p>}
        <p className="muted small"><HelpCircle size={13} /> Tap <b>?</b> at the top of any page for a quick tour of just that page.</p>
      </section>
      {(() => {
        const topics = topicToursFor(role).map((t) => ({ t, n: stepsFor ? stepsFor(t.id).length : 0 })).filter((x) => x.n > 0);
        if (!topics.length) return null;
        return (
          <section className="panel">
            <h2 className="card-label">Learn one area</h2>
            <p className="muted small">Short tours of one part of Crewly at a time.</p>
            <ul className="tour-new-list">
              {topics.map(({ t, n }) => {
                const Icon = TOPIC_ICONS[t.icon] || Sparkles;
                return (
                  <li key={t.id}>
                    <Icon size={16} />
                    <span className="grow"><b>{t.label}</b><small>{n} {n === 1 ? "step" : "steps"}</small></span>
                    <button className="ghost-sm" onClick={() => start(t.id)}><PlayCircle size={15} /> Show me</button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })()}
      <section className="panel">
        <h2 className="card-label">What&rsquo;s new</h2>
        <ul className="tour-new-list">
          {newToursFor(role).map((t) => (
            <li key={t.id}>
              <Sparkles size={16} />
              <span className="grow"><b>{t.label}</b><small>{t.secs} sec</small></span>
              <button className="ghost-sm" onClick={() => start(t.id)}><PlayCircle size={15} /> Show me</button>
            </li>
          ))}
        </ul>
      </section>
      {(role === "owner" || role === "manager") && <section className="panel">
        <h2 className="card-label">Start over</h2>
        <p className="muted small">Shows the welcome tour offer, the Dashboard tour card and the What&rsquo;s new tips again, as if you were new.</p>
        <button className="ghost-sm" onClick={() => { reset(); setMsg("Tours reset."); }}><RotateCcw size={15} /> Reset tours</button>
        {msg && <p className="auth-msg ok">{msg}</p>}
      </section>}
    </>
  );
}
export { TOURS };
