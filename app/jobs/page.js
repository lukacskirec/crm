import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import JobsPage from "@/components/JobsPage";

export const metadata = { title: "Jobs" };

export default function Page() {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <JobsPage />
      </Suspense>
    </AppShell>
  );
}
