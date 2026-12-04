import AppShell from "@/components/AppShell";
import CalendarPage from "@/components/calendar/CalendarPage";

export const metadata = { title: "Calendar" };

export default function Page() {
  return (
    <AppShell>
      <CalendarPage />
    </AppShell>
  );
}
