export const privateHeaders = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
};

export function sameOriginRequest(request: Request): boolean {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const localOrigin = process.env.NODE_ENV === "development" && url.hostname === "localhost" && url.protocol === "http:"
    && request.headers.get("host") === "127.0.0.1:" + url.port && origin === "http://127.0.0.1:" + url.port;
  return localOrigin || origin === url.origin;
}

export function reportResponse(result: { ok: true } | { ok: false; code?: string; error: string }, status?: number) {
  const statusCode = status ?? (result.ok ? 200 : result.code === "unauthenticated" ? 401
    : result.code === "invalid_input" ? 400 : result.code === "rate_limited" ? 429
      : result.code === "cause_unavailable" ? 422 : 503);
  return Response.json(result, { status: statusCode, headers: privateHeaders });
}

export function reportSubmissionResponse(result: { ok: true; reportId: string; status: string } | { ok: false; code?: string; error: string }) {
  const confirmed = result.ok && result.status === "received"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result.reportId);
  return reportResponse(confirmed ? result : result.ok
    ? { ok: false, code: "unavailable", error: "The report could not be confirmed as received." }
    : result, confirmed ? 201 : undefined);
}
