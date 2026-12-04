import PublicContract from "@/components/PublicContract";

export const metadata = { title: "Your contract", robots: { index: false } };

export default function Page({ params }) {
  return <PublicContract token={params.token} />;
}
