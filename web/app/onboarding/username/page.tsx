import { redirect } from "next/navigation";
import { usernameNextPath } from "@/lib/username-onboarding";

/** The old address of the username screen. It opens `/username`, keeping a safe in-app `next`. */
export default async function OnboardingUsernameAliasPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const safeNext = usernameNextPath(Array.isArray(next) ? next[0] : next);
  redirect(safeNext ? `/username?next=${encodeURIComponent(safeNext)}` : "/username");
}
