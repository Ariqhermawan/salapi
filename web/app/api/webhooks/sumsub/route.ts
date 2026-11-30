import { processSumsubWebhook } from "@/lib/server/sumsub";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const BODY_LIMIT = 64 * 1024;

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > BODY_LIMIT) return Response.json({ ok: false }, { status: 413, headers });
  let rawBody: Uint8Array | null;
  try { rawBody = await readRequestBodyUpTo(request, BODY_LIMIT); }
  catch { return Response.json({ ok: false }, { status: 400, headers }); }
  if (rawBody === null) return Response.json({ ok: false }, { status: 413, headers });
  const result = await processSumsubWebhook(rawBody, request.headers);
  if (result.kind === "disabled") return Response.json({ ok: false }, { status: 503, headers });
  if (result.kind === "invalid") return Response.json({ ok: false }, { status: 401, headers });
  if (result.kind === "unavailable") return Response.json({ ok: false }, { status: 503, headers });
  return Response.json({ ok: true }, { status: 200, headers });
}
