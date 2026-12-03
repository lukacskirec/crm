import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import QuoteEditor from "@/components/QuoteEditor";

export const metadata = { title: "Quote" };

export default function Page({ params }) {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <QuoteEditor id={params.id} />
      </Suspense>
    </AppShell>
  );
}
