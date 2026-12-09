import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import Inbox from "@/components/inbox/Inbox";

export const metadata = { title: "Inbox" };

export default function Page() {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <Inbox />
      </Suspense>
    </AppShell>
  );
}
