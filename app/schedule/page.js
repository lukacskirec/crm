import AppShell from "@/components/AppShell";
import SchedulePage from "@/components/SchedulePage";

export const metadata = { title: "Schedule" };

export default function Page() {
  return (
    <AppShell>
      <SchedulePage />
    </AppShell>
  );
}
