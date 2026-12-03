import AppShell from "@/components/AppShell";
import ClientPage from "@/components/ClientPage";

export const metadata = { title: "Client" };

export default function Page({ params }) {
  return (
    <AppShell>
      <ClientPage id={params.id} />
    </AppShell>
  );
}
