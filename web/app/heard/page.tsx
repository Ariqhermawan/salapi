import { redirect } from "next/navigation";
import { signupReturnPath } from "@/lib/referral";

/** The source's address of the question. It opens `/you/heard` and keeps where the sign-in was going. */
export default async function HeardAboutSalapiAliasPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const destination = typeof next === "string" ? signupReturnPath(next) : null;
  redirect(destination ? `/you/heard?next=${encodeURIComponent(destination)}` : "/you/heard");
}
