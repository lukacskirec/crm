import AppShell from "@/components/AppShell";
import FlyersPage from "@/components/FlyersPage";

export const metadata = { title: "QR codes & flyers" };

export default function Page() {
  return (
    <AppShell>
      <FlyersPage />
    </AppShell>
  );
}
