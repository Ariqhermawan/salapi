import { causeReportIdentity, readCauseReportsForReporter, submitCauseReport } from "@/lib/server/causeReports";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";
import { reportResponse, reportSubmissionResponse, sameOriginRequest } from "./http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 5 * 1024 * 1024 + 64 * 1024;

export async function GET(request: Request) {
  if (new URL(request.url).search !== "") return reportResponse({ ok: false, code: "invalid_input", error: "Invalid report request." }, 400);
  const identity = await causeReportIdentity();
  if (!identity.ok) return reportResponse(identity);
  return reportResponse(await readCauseReportsForReporter(identity.reporterId));
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const contentType = request.headers.get("content-type") ?? "";
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (!sameOriginRequest(request) || url.search !== "" || !/^multipart\/form-data\s*;/i.test(contentType) || contentLength > MAX_BODY_BYTES)
    return reportResponse({ ok: false, code: "invalid_input", error: "Check the report details and try again." }, contentLength > MAX_BODY_BYTES ? 413 : 400);

  const identity = await causeReportIdentity();
  if (!identity.ok) return reportResponse(identity);

  let body: Uint8Array | null;
  try { body = await readRequestBodyUpTo(request, MAX_BODY_BYTES); }
  catch { return reportResponse({ ok: false, code: "invalid_input", error: "The report upload could not be read." }, 400); }
  if (body === null) return reportResponse({ ok: false, code: "invalid_input", error: "The selected photos are too large." }, 413);

  let form: FormData;
  try { form = await new Response(Uint8Array.from(body).buffer as ArrayBuffer, { headers: { "Content-Type": contentType } }).formData(); }
  catch { return reportResponse({ ok: false, code: "invalid_input", error: "Check the report details and try again." }, 400); }
  const result = await submitCauseReport(identity.reporterId, form);
  return reportSubmissionResponse(result);
}
