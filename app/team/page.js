import AppShell from "@/components/AppShell";
import Team from "@/components/Team";

export const metadata = { title: "Team" };

export default function TeamPage() {
  return (
    <AppShell>
      <Team />
    </AppShell>
  );
}
