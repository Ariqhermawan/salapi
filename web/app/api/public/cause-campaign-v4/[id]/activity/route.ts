import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";
import { causeHeld } from "@/lib/server/causeControls";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { publicCauseV2Activity } from "@/lib/server/causeV2Activity";

export const dynamic = "force-dynamic";

const noSniff = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * One K14 USDC cause (route prefix v4)'s on-chain record and its Activity (confirmed donations, Anonymous unless the donor chose to show, and
 * the organizer's updates): the same public data its page renders, for the web Activity's cause panel. One edge copy
 * serves everyone for 10 s; `at` (ms, useLiveGiftAt) only names the gift that asked, so that read gets a fresh copy.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const at = query.getAll("at");
  if (![...query.keys()].every(name => name === "at") || at.length > 1 || !at.every(value => /^\d{1,13}$/.test(value)))
    return Response.json({ ok: false, error: "Invalid cause activity request." }, { status: 400, headers: noSniff });
  const deployment = causeDeployment("v4");
  if (!deployment) return Response.json({ ok: false, error: "This cause namespace is not available." }, { status: 404, headers: noSniff });
  const detail = await publicCauseV2Detail(id, { allowUnlisted: true, deployment });
  if (!detail.ok) return Response.json(detail, { status: 503, headers: noSniff });
  const [activity, held] = await Promise.all([publicCauseV2Activity(detail.contractId, detail.campaign), causeHeld(detail.contractId, id).catch(() => false)]);
  return Response.json({ ok: true, contractId: detail.contractId, campaign: detail.campaign, activity, ...(held ? { held } : {}) },
    { status: 200, headers: { ...noSniff, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" } });
}
