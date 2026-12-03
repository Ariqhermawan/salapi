import { publicCauseV2FeaturedDisaster } from "@/lib/server/causeCampaignV2";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes),
// so a burst of visitors does not each wait on the same Testnet reads. Only verified (ok) answers are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/** The Disaster Vault's running disaster, as a public GET: it reads beside the pool instead of queueing behind it. */
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.size > 0)
    return Response.json({ ok: false, error: "This feed takes no parameters." }, { status: 400, headers });
  const result = await publicCauseV2FeaturedDisaster();
  return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok ? edge : headers });
}
