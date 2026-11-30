import { readAccountWallet } from "@/lib/server/accountWallet";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";
import { createSumsubSession, type SumsubApplicantType } from "@/lib/server/sumsub";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
const applicantType = (value: unknown): value is SumsubApplicantType => value === "individual" || value === "company";

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 4096)
    return Response.json({ ok: false, error: "Invalid request." }, { status: 413, headers });
  let body: unknown;
  try {
    const rawBody = await readRequestBodyUpTo(request, 4096);
    if (rawBody === null) return Response.json({ ok: false, error: "Invalid request." }, { status: 413, headers });
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody));
  } catch { return Response.json({ ok: false, error: "Invalid request." }, { status: 400, headers }); }
  if (body === null || typeof body !== "object" || !applicantType((body as { applicantType?: unknown }).applicantType))
    return Response.json({ ok: false, error: "Choose an individual or company verification." }, { status: 400, headers });

  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified") return Response.json({ ok: false, error: "Sign in with a verified account to continue." }, { status: 401, headers });
  const wallet = await readAccountWallet();
  if (!wallet.ok || wallet.ownerId !== identity.ownerId)
    return Response.json({ ok: false, error: "Your canonical wallet could not be verified." }, { status: 409, headers });

  const result = await createSumsubSession({ ownerId: identity.ownerId, walletAddress: wallet.address, applicantType: (body as { applicantType: SumsubApplicantType }).applicantType });
  return Response.json(result, { status: result.ok ? 200 : result.error.includes("not configured") ? 503 : 409, headers });
}
