import type { Metadata } from "next";
import { CheckoutClient } from "./CheckoutClient";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false, nocache: true } };

export default function Page() {
  return <CheckoutClient />;
}
