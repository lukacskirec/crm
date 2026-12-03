import AppShell from "@/components/AppShell";
import DesignEditor from "@/components/DesignEditor";

export const metadata = { title: "Design" };

export default function Page({ params }) {
  return (
    <AppShell>
      <DesignEditor id={params.id} />
    </AppShell>
  );
}
