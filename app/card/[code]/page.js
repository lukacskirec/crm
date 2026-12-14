import CardPage from "@/components/CardPage";

export const metadata = { title: "Business card", robots: { index: false } };

export default function Page({ params }) {
  return <CardPage code={params.code} />;
}
