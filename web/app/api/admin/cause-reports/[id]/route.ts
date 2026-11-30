import { isCauseReportStatus } from "@/lib/cause-reports";
import { transitionCauseReport } from "@/lib/server/causeReports";
import { boundedJson, isModerator, moderatorFor, moderatorResponse, sameOriginRequest } from "../http";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const moderator = await moderatorFor(request);
  if (!isModerator(moderator)) return moderator;
  if (!sameOriginRequest(request) || new URL(request.url).search !== "")
    return moderatorResponse({ ok: false, error: "Invalid moderation request." }, 400);
  const { id } = await context.params;
  const body = await boundedJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return moderatorResponse({ ok: false, error: "Check the status update." }, 400);
  const input = body as Record<string, unknown>;
  if (Object.keys(input).length !== 2 || !Object.hasOwn(input, "expectedStatus") || !Object.hasOwn(input, "status")
    || !isCauseReportStatus(input.expectedStatus) || !isCauseReportStatus(input.status))
    return moderatorResponse({ ok: false, error: "Choose a valid next report status." }, 400);
  const result = await transitionCauseReport({ reportId: id, expectedStatus: input.expectedStatus, status: input.status, actorId: moderator.userId });
  const status = result.ok ? 200 : result.code === "not_found" ? 404 : result.code === "conflict" || result.code === "invalid_transition" ? 409
    : result.code === "invalid_input" ? 400 : 503;
  return moderatorResponse(result, status);
}
