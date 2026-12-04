import AppShell from "@/components/AppShell";
import PlansPage from "@/components/PlansPage";

export const metadata = { title: "Maintenance plans" };

export default function Page() {
  return (
    <AppShell>
      <PlansPage />
    </AppShell>
  );
}
