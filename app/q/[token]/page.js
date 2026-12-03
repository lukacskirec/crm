import PublicQuote from "@/components/PublicQuote";

export const metadata = { title: "Your quote", robots: { index: false } };

export default function Page({ params }) {
  return <PublicQuote token={params.token} />;
}
