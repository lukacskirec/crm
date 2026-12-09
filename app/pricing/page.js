import AppShell from "@/components/AppShell";
import PricingPage from "@/components/PricingPage";

export const metadata = { title: "Pricing & booking" };

export default function Page() {
  return (
    <AppShell>
      <PricingPage />
    </AppShell>
  );
}
