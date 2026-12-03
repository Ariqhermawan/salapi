import { redirect } from "next/navigation";

/** Salapi has no onboarding (source DESIGN.md, "There is no onboarding"): the old three-slide welcome opens Home. */
export default function OnboardingPage() {
  redirect("/app");
}
