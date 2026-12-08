import AppShell from "@/components/AppShell";
import Timesheets from "@/components/payroll/Timesheets";

export const metadata = { title: "Timesheets" };

export default function Page() {
  return (
    <AppShell>
      <Timesheets />
    </AppShell>
  );
}
