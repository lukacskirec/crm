import AppShell from "@/components/AppShell";
import TodayPage from "@/components/TodayPage";

export const metadata = { title: "Today" };

export default function Page() {
  return (
    <AppShell>
      <TodayPage />
    </AppShell>
  );
}
