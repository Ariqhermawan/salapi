import { processDiditKycWebhook } from "@/lib/server/diditKyc";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const BODY_LIMIT = 256 * 1024;

/**
 * Didit `status.updated` webhook. 5xx makes Didit retry (twice); 401 for a bad signature is final. No chain write here:
 * the payout path attests the KYC pass itself (`selectCauseV2PayoutKycMode`), exactly as it does for Sumsub on v3.
 */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > BODY_LIMIT) return Response.json({ ok: false }, { status: 413, headers });
  let rawBody: Uint8Array | null;
  try { rawBody = await readRequestBodyUpTo(request, BODY_LIMIT); }
  catch { return Response.json({ ok: false }, { status: 400, headers }); }
  if (rawBody === null) return Response.json({ ok: false }, { status: 413, headers });
  const result = await processDiditKycWebhook(rawBody, request.headers);
  if (result === "disabled" || result === "unavailable") return Response.json({ ok: false }, { status: 503, headers });
  if (result === "invalid") return Response.json({ ok: false }, { status: 401, headers });
  return Response.json({ ok: true }, { status: 200, headers });
}
