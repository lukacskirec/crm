import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import QuickBooksReturn from "@/components/QuickBooksReturn";

export const metadata = { title: "Connecting QuickBooks" };

// Intuit sends people back here after they approve Crewly (this exact address is the app's redirect URI)
export default function Page() {
  return (
    <AppShell>
      <Suspense fallback={null}><QuickBooksReturn /></Suspense>
    </AppShell>
  );
}
