import RemindPage from "@/components/RemindPage";

export const metadata = { title: "Your reminders", robots: { index: false } };

export default function Page({ params }) {
  return <RemindPage code={params.code} />;
}
