import AppShell from "@/components/AppShell";
import JobPage from "@/components/jobs/JobPage";

export const metadata = { title: "Job" };

export default function Page({ params }) {
  return (
    <AppShell>
      <JobPage id={params.id} />
    </AppShell>
  );
}
