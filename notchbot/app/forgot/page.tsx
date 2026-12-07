import type { Metadata } from "next";
import { ForgotClient } from "./ForgotClient";

export const metadata: Metadata = { title: "Forgot password", description: "Reset your NotchAI password." };

export default function Page() {
  return <ForgotClient />;
}
