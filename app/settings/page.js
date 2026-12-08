import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import SettingsPage from "@/components/SettingsPage";

export const metadata = { title: "Settings" };

export default function Page() {
  return (
    <AppShell>
      <Suspense fallback={null}><SettingsPage /></Suspense>
    </AppShell>
  );
}
