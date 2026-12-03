import AppShell from "@/components/AppShell";
import LiveMapPage from "@/components/LiveMapPage";

export const metadata = { title: "Live map" };

export default function Page() {
  return (
    <AppShell>
      <LiveMapPage />
    </AppShell>
  );
}
