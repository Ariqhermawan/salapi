import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseOrganizer } from "@/lib/server/causeOrganizer";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes),
// so a burst of visitors does not each wait on the same Testnet reads. Only verified (ok) pages are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

export async function GET(request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (isLocalPreview || !StrKey.isValidEd25519PublicKey(wallet)) return new Response(null, { status: 404, headers });
  const query = new URL(request.url).searchParams;
  if (query.size > 1 || (query.size === 1 && query.get("scope") !== "profile")) return new Response(null, { status: 400, headers });
  const { handle, rating, profile, photoUrl = null } = await publicCauseOrganizer(wallet);
  return Response.json(query.size ? { handle, rating, profile, photoUrl } : { handle, rating, photoUrl }, { headers: profile !== null || !query.size ? edge : headers });
}
