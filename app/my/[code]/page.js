import PortalPage from "@/components/referrals/PortalPage";

export const metadata = { title: "Your page", robots: { index: false } };

export default function Page({ params }) {
  return <PortalPage code={params.code} />;
}
