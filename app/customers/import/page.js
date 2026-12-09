import AppShell from "@/components/AppShell";
import ImportClients from "@/components/ImportClients";

export const metadata = { title: "Import clients" };

export default function Page() {
  return (
    <AppShell>
      <ImportClients />
    </AppShell>
  );
}
