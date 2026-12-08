import AppShell from "@/components/AppShell";
import Payroll from "@/components/payroll/Payroll";

export const metadata = { title: "Payroll" };

export default function Page() {
  return (
    <AppShell>
      <Payroll />
    </AppShell>
  );
}
