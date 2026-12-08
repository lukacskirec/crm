import AppShell from "@/components/AppShell";
import ManageGoals from "@/components/goals/ManageGoals";

export const metadata = { title: "Team goals" };

export default function Page() {
  return (
    <AppShell>
      <ManageGoals />
    </AppShell>
  );
}
