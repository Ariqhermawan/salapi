import { signedCauseReportEvidence } from "@/lib/server/causeReports";
import { isModerator, moderatorFor, moderatorResponse } from "../../http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const moderator = await moderatorFor(request);
  if (!isModerator(moderator)) return moderator;
  if (new URL(request.url).search !== "") return moderatorResponse({ ok: false, error: "Invalid evidence request." }, 400);
  const { id } = await context.params;
  const result = await signedCauseReportEvidence(id);
  return moderatorResponse(result, result.ok ? 200 : result.code === "not_found" ? 404 : 503);
}
