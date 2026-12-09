import AppShell from "@/components/AppShell";
import AdminPage from "@/components/AdminPage";

export const metadata = { title: "Admin", robots: { index: false } };

export default function Page() {
  return (
    <AppShell>
      <AdminPage />
    </AppShell>
  );
}
