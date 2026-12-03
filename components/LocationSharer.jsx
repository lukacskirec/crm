"use client";

import { useEffect, useState } from "react";
import { supabase, hasSupabase, getAccount } from "@/lib/supabase";
import { startLocationEngine, subscribeLocation, getLocationState } from "@/lib/crewLocation";

// Mounted once for the whole app (in app/layout.js) so sharing keeps going on every
// page, including the door-to-door map. Shows a pill whenever location is being shared.
export default function LocationSharer() {
  const [loc, setLoc] = useState(getLocationState());

  useEffect(() => subscribeLocation(setLoc), []);

  useEffect(() => {
    if (!hasSupabase) return;
    let stop = () => {};
    let currentUser = null;

    async function start() {
      const acc = await getAccount();
      const uid = acc.user ? acc.user.id : null;
      if (uid === currentUser) return;
      stop();
      currentUser = uid;
      stop = startLocationEngine(acc);
    }

    start();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(start, 0);
    });
    return () => {
      stop();
      sub.subscription.unsubscribe();
    };
  }, []);

  if (loc.status !== "sharing" && loc.status !== "starting") return null;
  return (
    <div className="loc-pill" role="status" aria-live="polite">
      <span className="loc-dot" /> 📍 Sharing location
    </div>
  );
}
