import { Suspense } from "react";
import Join from "@/components/Join";

export const metadata = { title: "Join your team" };

export default function JoinPage() {
  return (
    <Suspense fallback={null}>
      <Join />
    </Suspense>
  );
}
