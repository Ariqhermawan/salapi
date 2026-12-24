import { notFound } from "next/navigation";
import PreviewYourCauses from "@/components/PreviewYourCauses";

/** Test-only: the profile's tabs with an organizer's sample causes in the app's real frame (`?causes=` as in
 *  lib/owned-causes-preview.ts, or `older`). No test account owns a cause. It is intentionally unavailable in production. */
export default async function YourCausesQaPage({ searchParams }: { searchParams: Promise<{ causes?: string }> }) {
  if (process.env.NODE_ENV !== "development" && process.env.SALAPI_E2E_HARNESS !== "1") notFound();
  const { causes = "act" } = await searchParams;
  return <PreviewYourCauses causes={causes} />;
}
