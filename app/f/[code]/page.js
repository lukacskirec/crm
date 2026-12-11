import LeadFormPage from "@/components/pipeline/LeadFormPage";

export const metadata = { title: "Request a quote", robots: { index: false } };

export default function Page({ params, searchParams }) {
  return <LeadFormPage code={params.code} embed={searchParams && searchParams.embed === "1"} />;
}
