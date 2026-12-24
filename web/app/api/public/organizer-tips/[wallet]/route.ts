import { readOrganizerTipsPage } from "@/lib/server/organizerTips";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/**
 * An organizer's public tip history (organizer_tips): newest first, one page of 20 (`?before=<cursor>` for older),
 * with the totals. An Anonymous tip carries its amount and date only (and the cause, for one given with a donation): no
 * name, photo, wallet or transaction hash.
 * Until the table exists this answers 503 "unavailable" and the profile hides the history.
 */
export async function GET(request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  const query = new URL(request.url).searchParams;
  if ([...query.keys()].some(key => key !== "before") || query.getAll("before").length > 1)
    return Response.json({ ok: false, code: "invalid" }, { status: 400, headers });
  const page = await readOrganizerTipsPage(wallet, query.get("before"));
  if (!page.ok) return Response.json(page, { status: page.code === "invalid" ? 400 : 503, headers });
  return Response.json(page, { headers });
}
