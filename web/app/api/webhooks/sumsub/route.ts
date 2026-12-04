import { processSumsubWebhook } from "@/lib/server/sumsub";
import { readApprovedSumsubPassForExternalUserId } from "@/lib/server/sumsub";
import { attestCauseV2KycPass } from "@/lib/server/causeCampaignV2";
import { causeDeployment } from "@/lib/server/causeDeployments";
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
  if (result.kind === "applied" || result.kind === "unchanged") {
    try {
      const event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as Record<string, unknown>;
      const review = event.reviewResult && typeof event.reviewResult === "object" && !Array.isArray(event.reviewResult)
        ? event.reviewResult as Record<string, unknown> : null;
      if (event.type === "applicantReviewed" && event.reviewStatus === "completed" && review?.reviewAnswer === "GREEN") {
        const pass = await readApprovedSumsubPassForExternalUserId(event.externalUserId);
        if (pass) {
          const attested = await attestCauseV2KycPass(pass, causeDeployment("v2"));
          if (!attested.ok && attested.configured) return Response.json({ ok: false }, { status: 503, headers });
        }
      }
    } catch {
      // Sumsub retries a valid approval when its durable Testnet KYC mark is
      // temporarily unavailable; the event status itself is already stored.
      return Response.json({ ok: false }, { status: 503, headers });
    }
  }
  return Response.json({ ok: true }, { status: 200, headers });
}
