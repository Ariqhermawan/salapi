import { controlKey } from "@/lib/cause-controls";
import { publicCauseV1Page } from "@/lib/server/causeCampaignV1";
import { readCauseControls } from "@/lib/server/causeControls";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Public Cause v1 discovery; contains no viewer wallet or donation data. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const before = query.get("before") ?? "0";
  if ([...query.keys()].some(key => key !== "before") || query.getAll("before").length > 1
    || !/^(?:0|[1-9]\d{0,19})$/.test(before) || BigInt(before) > 18_446_744_073_709_551_615n) {
    return Response.json({ ok: false, error: "Invalid cause cursor." }, { status: 400, headers });
  }
  const [result, controls] = await Promise.all([publicCauseV1Page(before), readCauseControls().catch(() => null)]);
  if (!result.ok || !controls) return Response.json(result.ok ? { ok: false, error: "Cause data is unavailable. Refresh and try again." } : result, { status: 503, headers });
  const { page } = result, campaigns = page.campaigns.filter(({ id }) => !controls.get(controlKey(page.contractId, id))?.hidden);
  return Response.json({ ok: true, page: { ...page, campaigns } }, { headers });
}
