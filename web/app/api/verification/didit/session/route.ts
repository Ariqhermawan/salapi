import { readAccountWallet } from "@/lib/server/accountWallet";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { diditLanguage } from "@/lib/server/didit";
import { createDiditKycSession, diditCallbackUrl } from "@/lib/server/diditKyc";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
type ApplicantType = "individual" | "company";
const applicantType = (value: unknown): value is ApplicantType => value === "individual" || value === "company";

/**
 * The link to this account's identity check: `{ ok, url }` to redirect to. A refusal carries a stable `code` for the
 * screen to word (`not_configured`, `approved`, `too_many`, `no_credit`, `unavailable`); its `error` is never shown.
 */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 4096)
    return Response.json({ ok: false, error: "Invalid request." }, { status: 413, headers });
  let body: { applicantType?: unknown; language?: unknown; returnPath?: unknown };
  try {
    const rawBody = await readRequestBodyUpTo(request, 4096);
    if (rawBody === null) return Response.json({ ok: false, error: "Invalid request." }, { status: 413, headers });
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody));
  } catch { return Response.json({ ok: false, error: "Invalid request." }, { status: 400, headers }); }
  if (body === null || typeof body !== "object" || !applicantType(body.applicantType))
    return Response.json({ ok: false, error: "Choose an individual or company verification." }, { status: 400, headers });

  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified") return Response.json({ ok: false, error: "Sign in with a verified account to continue." }, { status: 401, headers });
  const wallet = await readAccountWallet();
  if (!wallet.ok || wallet.ownerId !== identity.ownerId)
    return Response.json({ ok: false, error: "Your canonical wallet could not be verified." }, { status: 409, headers });

  // Didit runs as a full-page redirect, not a frame: it sends the browser back to Verify identity when it ends.
  const callback = diditCallbackUrl(new URL(request.url).origin, body.returnPath, body.applicantType);
  if (!callback) return Response.json({ ok: false, error: "Invalid request." }, { status: 400, headers });
  const result = await createDiditKycSession({ ownerId: identity.ownerId, walletAddress: wallet.address, applicantType: body.applicantType },
    { language: diditLanguage(body.language), callback });
  return Response.json(result, { status: result.ok ? 200 : result.code === "not_configured" ? 503 : result.code === "too_many" ? 429 : 409, headers });
}
