import ReviewPage from "@/components/ReviewPage";

export const metadata = { title: "How did we do?", robots: { index: false } };

export default function Page({ params }) {
  return <ReviewPage code={params.code} />;
}
