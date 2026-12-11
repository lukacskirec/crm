import DesignClientPage from "@/components/designs/DesignClientPage";

export const metadata = { title: "Your sprinkler layout", robots: { index: false } };

export default function Page({ params }) {
  return <DesignClientPage token={params.token} />;
}
