import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyClient } from "./VerifyClient";

export const metadata: Metadata = { title: "Verify email", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <VerifyClient />
    </Suspense>
  );
}
