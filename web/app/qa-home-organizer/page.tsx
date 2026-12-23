import { notFound } from "next/navigation";
import PreviewHome from "@/components/cause-v5/PreviewHome";

/** Test-only: an organizer's Home from sample data in the app's real frame (`?causes=1` to 5 or `loading`, and
 *  `?donate=loading|unavailable|none|long`). No test account owns a Cause v5. It is intentionally unavailable in production. */
export default async function OrganizerHomeQaPage({ searchParams }: { searchParams: Promise<{ causes?: string; donate?: string }> }) {
  if (process.env.NODE_ENV !== "development" && process.env.SALAPI_E2E_HARNESS !== "1") notFound();
  const { causes = "3", donate } = await searchParams;
  return <PreviewHome organizer={causes} donate={donate} />;
}
