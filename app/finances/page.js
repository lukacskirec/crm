import AppShell from "@/components/AppShell";
import FinancesPage from "@/components/FinancesPage";

export const metadata = { title: "Finances" };

export default function Page() {
  return (
    <AppShell>
      <FinancesPage />
    </AppShell>
  );
}
