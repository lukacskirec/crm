import AppShell from "@/components/AppShell";
import LightsPage from "@/components/LightsPage";

export const metadata = { title: "Holiday lights" };

export default function Page() {
  return (
    <AppShell>
      <LightsPage />
    </AppShell>
  );
}
