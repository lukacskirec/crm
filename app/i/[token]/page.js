import PublicInvoice from "@/components/PublicInvoice";

export const metadata = { title: "Your invoice", robots: { index: false } };

export default function Page({ params }) {
  return <PublicInvoice token={params.token} />;
}
