import { isCauseReportStatus } from "@/lib/cause-reports";
import { listCauseReportsForModerators } from "@/lib/server/causeReports";
import { isModerator, moderatorFor, moderatorResponse } from "./http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const moderator = await moderatorFor(request);
  if (!isModerator(moderator)) return moderator;
  const query = new URL(request.url).searchParams;
  if ([...query.keys()].some(key => !["status", "limit", "offset"].includes(key))
    || query.getAll("status").length > 1 || query.getAll("limit").length > 1 || query.getAll("offset").length > 1)
    return moderatorResponse({ ok: false, error: "Invalid moderation queue request." }, 400);
  const statusText = query.get("status");
  if (statusText !== null && !isCauseReportStatus(statusText))
    return moderatorResponse({ ok: false, error: "Choose a valid report status." }, 400);
  const limitText = query.get("limit"), offsetText = query.get("offset");
  const limit = limitText === null ? 50 : /^\d{1,3}$/.test(limitText) ? Number(limitText) : 0;
  const offset = offsetText === null ? 0 : /^\d{1,5}$/.test(offsetText) ? Number(offsetText) : -1;
  if (limit < 1 || limit > 100 || offset < 0 || offset > 10000)
    return moderatorResponse({ ok: false, error: "Choose a valid page size and offset." }, 400);
  const result = await listCauseReportsForModerators({ status: statusText as "received" | "under_review" | "resolved" | "no_action" | undefined, limit, offset });
  return moderatorResponse(result, result.ok ? 200 : 503);
}
