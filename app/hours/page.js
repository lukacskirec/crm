import AppShell from "@/components/AppShell";
import MyHours from "@/components/payroll/MyHours";

export const metadata = { title: "My hours" };

export default function Page() {
  return (
    <AppShell>
      <MyHours />
    </AppShell>
  );
}
