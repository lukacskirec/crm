import AppShell from "@/components/AppShell";
import TeamChat from "@/components/chat/TeamChat";

export const metadata = { title: "Team chat" };

export default function Page() {
  return (
    <AppShell>
      <TeamChat />
    </AppShell>
  );
}
