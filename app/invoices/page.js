import AppShell from "@/components/AppShell";
import InvoicesPage from "@/components/InvoicesPage";

export const metadata = { title: "Invoices" };

export default function Page() {
  return (
    <AppShell>
      <InvoicesPage />
    </AppShell>
  );
}
