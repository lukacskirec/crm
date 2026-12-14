import AppShell from "@/components/AppShell";
import DoorStats from "@/components/DoorStats";

export const metadata = { title: "Door stats" };

export default function Page() {
  return (
    <AppShell>
      <DoorStats />
    </AppShell>
  );
}
