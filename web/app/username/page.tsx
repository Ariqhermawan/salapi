import { Suspense } from "react";
import UsernameOnboarding from "@/components/UsernameOnboarding";

export const metadata = { title: "Choose a username · Salapi" };

// The screen reads ?next with useSearchParams(), which needs a Suspense boundary in Next 16.
export default function UsernamePage() {
  return <Suspense fallback={null}><UsernameOnboarding /></Suspense>;
}
