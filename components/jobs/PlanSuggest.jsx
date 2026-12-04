"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Repeat } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isManager } from "@/components/AppShell";
import { loadPresets, describeRepeat } from "@/lib/planPresets";

// On a finished job: "Put Jane on a plan" with the plan types for that service (if she isn't on one yet).
export default function PlanSuggest({ account, job }) {
  const [types, setTypes] = useState([]);
  useEffect(() => {
    if (!isManager(account) || job.status !== "done" || !job.customer_id || !job.service || job.plan_id) return;
    (async () => {
      const [{ list }, { data: plans, error }] = await Promise.all([
        loadPresets(account),
        supabase.from("service_plans").select("id").eq("customer_id", job.customer_id).eq("service", job.service).eq("active", true).limit(1),
      ]);
      if (error || (plans && plans.length)) return; // already on a plan (or plans not set up)
      setTypes(list.filter((p) => p.service === job.service));
    })();
  }, [account, job]);
  if (!types.length) return null;
  const first = String(job.customer_name || "this client").split(" ")[0];
  return (
    <section className="panel">
      <h2 className="card-label"><Repeat size={15} style={{ verticalAlign: -2, marginRight: 4 }} />Put {first} on a plan</h2>
      <p className="muted small">Regular visits book themselves and invoice themselves.</p>
      <div className="pl-types">
        {types.map((p) => (
          <Link key={p.id} className="pl-type-link" href={`/plans?customer=${job.customer_id}&service=${encodeURIComponent(job.service)}&preset=${encodeURIComponent(p.id)}`}>
            <b>{p.name}</b><small>{describeRepeat(p)}</small>
          </Link>
        ))}
      </div>
    </section>
  );
}
