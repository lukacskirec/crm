import AppShell from "@/components/AppShell";
import DesignStudioPage from "@/components/designs/DesignStudioPage";

export const metadata = { title: "Design Studio" };

export default function Page() {
  return (
    <AppShell>
      <DesignStudioPage />
    </AppShell>
  );
}
