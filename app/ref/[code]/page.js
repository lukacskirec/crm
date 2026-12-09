import RefPage from "@/components/referrals/RefPage";

export const metadata = { title: "You've been referred", robots: { index: false } };

export default function Page({ params }) {
  return <RefPage code={params.code} />;
}
