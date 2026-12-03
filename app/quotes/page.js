import AppShell from "@/components/AppShell";
import QuotesPage from "@/components/QuotesPage";

export const metadata = { title: "Quotes" };

export default function Page() {
  return (
    <AppShell>
      <QuotesPage />
    </AppShell>
  );
}
