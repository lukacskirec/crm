import AppShell from "@/components/AppShell";
import CustomersPage from "@/components/CustomersPage";

export const metadata = { title: "Clients" };

export default function Page() {
  return (
    <AppShell>
      <CustomersPage />
    </AppShell>
  );
}
