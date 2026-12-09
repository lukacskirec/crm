import BookingPage from "@/components/booking/BookingPage";

export const metadata = { title: "Book online", robots: { index: false } };

export default function Page({ params, searchParams }) {
  return <BookingPage slug={params.slug} token={(searchParams && searchParams.t) || ""} />;
}
