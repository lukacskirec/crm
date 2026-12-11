import AppShell from "@/components/AppShell";
import { FacebookCallback } from "@/components/pipeline/MetaConnect";

export const metadata = { title: "Connect Facebook" };

export default function Page() {
  return (
    <AppShell>
      <FacebookCallback />
    </AppShell>
  );
}
