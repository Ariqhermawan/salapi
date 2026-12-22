import { causeV5RouteId } from "@/lib/cause-deployment";
import { publicCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** One Cause v5 cause as donors see it (lib/cause-v5-view.ts). 404 while SALAPI_CAUSE_V5 is `off` [C8]. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (causeV5Phase() === "off") return Response.json({ ok: false, error: "This cause namespace is not available." }, { status: 404, headers });
  const route = causeV5RouteId(`v5-${(await params).id}`);
  if (!route || new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause request." }, { status: 400, headers });
  const cause = await publicCauseV5(route.id);
  return Response.json(cause ? { ok: true, cause } : { ok: false, error: "Cause v5 is not available." }, { status: cause ? 200 : 503, headers });
}
