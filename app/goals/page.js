import AppShell from "@/components/AppShell";
import MyGoals from "@/components/goals/MyGoals";

export const metadata = { title: "Goals" };

export default function Page() {
  return (
    <AppShell>
      <MyGoals />
    </AppShell>
  );
}
