import AppShell from "@/components/AppShell";
import PipelineBoard from "@/components/pipeline/PipelineBoard";

export const metadata = { title: "Pipeline" };

export default function Page() {
  return (
    <AppShell>
      <PipelineBoard />
    </AppShell>
  );
}
