import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetClient } from "./ResetClient";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ResetClient />
    </Suspense>
  );
}
