import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import InvoiceEditor from "@/components/InvoiceEditor";

export const metadata = { title: "Invoice" };

export default function Page({ params }) {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <InvoiceEditor id={params.id} />
      </Suspense>
    </AppShell>
  );
}
