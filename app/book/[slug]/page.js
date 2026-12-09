import BookingPage from "@/components/BookingPage";

export const metadata = { title: "Book online", robots: { index: false } };

export default function Page({ params }) {
  return <BookingPage slug={params.slug} />;
}
