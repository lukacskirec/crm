import AppShell from "@/components/AppShell";
import ExpensesPage from "@/components/expenses/ExpensesPage";

export const metadata = { title: "Expenses" };

export default function Page() {
  return (
    <AppShell>
      <ExpensesPage />
    </AppShell>
  );
}
