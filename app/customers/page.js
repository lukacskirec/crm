import AppShell from "@/components/AppShell";
import CustomersPage from "@/components/CustomersPage";

export const metadata = { title: "Customers" };

export default function Page() {
  return (
    <AppShell>
      <CustomersPage />
    </AppShell>
  );
}
